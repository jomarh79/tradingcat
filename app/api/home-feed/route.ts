import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { isOwnerRequest } from "@/lib/api-auth";
import { webullConfigurado, webullGet } from "../webull/webull-get";

export const dynamic = "force-dynamic";

// Alimenta la página de inicio: fechas de informe (earnings) y de dividendos de los tickers abiertos (Webull primero,
// Finnhub de respaldo para earnings) y las noticias recientes (Finnhub).

const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;
const MAX_SYMBOLS = 40;
const CAL_TTL_MS = 6 * 60 * 60 * 1000; // el calendario casi no cambia
const NEWS_TTL_MS = 10 * 60 * 1000;
const NEWS_DAYS = 4;
const NEWS_PER_SYMBOL = 8;
const FETCH_TIMEOUT_MS = 10_000;
const CONCURRENCY = 3; // Webull permite ~60 por minuto

const finnhubKey = () => process.env.FINNHUB_API_KEY || process.env.NEXT_PUBLIC_FINNHUB_KEY;

const num = (v: any): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};
const day = (v: any): string | null => {
  const s = String(v ?? "").trim();
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null;
};
const isoDay = (offsetDays: number) => new Date(Date.now() + offsetDays * 86400000).toISOString().slice(0, 10);

type Entry<T> = { expires: number; data: T };
const calCache = new Map<string, Entry<CalEntry>>();
const newsCache = new Map<string, Entry<NewsItem[]>>();

type EarningsEv = { date: string; epsEst: number | null; revEst: number | null; fiscalYear: number | null; fiscalPeriod: number | null };
type DividendEv = { exDate: string; payDate: string | null; amount: number | null };
type CalEntry = { earnings: EarningsEv[]; dividends: DividendEv[] };
type NewsItem = { id: string; symbol: string; headline: string; summary: string; source: string; url: string; datetime: number };

async function finnhubGet(path: string, params: Record<string, string>, key: string): Promise<any> {
  const res = await fetch(`https://finnhub.io/api/v1${path}?${new URLSearchParams(params)}`, {
    headers: { "X-Finnhub-Token": key },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Finnhub ${path} ${res.status}`);
  return res.json();
}

// Solo se guardan eventos cercanos (de hace 3 días a 10 días adelante); el filtro fino de 5 días lo hace la página
function nearby<T extends { date: string }>(rows: T[]): T[] {
  const from = isoDay(-3), to = isoDay(10);
  return rows.filter((r) => r.date >= from && r.date <= to).sort((a, b) => (a.date < b.date ? -1 : 1));
}

async function loadCalendar(symbol: string, token: string | null): Promise<{ data: CalEntry; ok: boolean }> {
  let earnings: EarningsEv[] = [];
  let dividends: DividendEv[] = [];
  let ok = false;
  let hasFutureEarnings = false;

  if (token) {
    const [e, d] = await Promise.allSettled([
      webullGet("/market-data/fundamentals/earnings-calendars/list", { symbol, category: "US_STOCK" }, token),
      webullGet("/market-data/fundamentals/dividend-calendars/list", { symbol, category: "US_STOCK" }, token),
    ]);
    if (e.status === "fulfilled" || d.status === "fulfilled") ok = true;
    if (e.status === "fulfilled" && Array.isArray(e.value)) {
      const all = e.value
        .map((r: any) => ({
          date: day(r?.expected_publish_date),
          epsEst: num(r?.eps_est),
          revEst: num(r?.rev_est),
          fiscalYear: num(r?.fiscal_year),
          fiscalPeriod: num(r?.fiscal_period),
        }))
        .filter((r): r is EarningsEv => !!r.date);
      hasFutureEarnings = all.some((r) => r.date >= isoDay(-1));
      earnings = nearby(all);
    }
    if (d.status === "fulfilled" && Array.isArray(d.value)) {
      const all = d.value
        .map((r: any) => ({ date: day(r?.ex_div_date), payDate: day(r?.pay_date), amount: num(r?.amount) }))
        .filter((r: any): r is { date: string; payDate: string | null; amount: number | null } => !!r.date);
      dividends = nearby(all).map((r) => ({ exDate: r.date, payDate: r.payDate, amount: r.amount }));
    }
  }

  // Respaldo: si Webull no trae ninguna fecha futura de earnings, se pregunta a Finnhub
  const key = finnhubKey();
  if (!hasFutureEarnings && key) {
    try {
      const j = await finnhubGet("/calendar/earnings", { symbol, from: isoDay(-1), to: isoDay(120) }, key);
      const rows = Array.isArray(j?.earningsCalendar) ? j.earningsCalendar : [];
      const fh = rows
        .map((r: any) => ({ date: day(r?.date), epsEst: num(r?.epsEstimate), revEst: num(r?.revenueEstimate), fiscalYear: num(r?.year), fiscalPeriod: num(r?.quarter) }))
        .filter((r: any): r is EarningsEv => !!r.date);
      earnings = nearby([...earnings, ...fh]);
      ok = true;
    } catch { /* se queda con lo de Webull */ }
  }
  return { data: { earnings, dividends }, ok };
}

async function loadNews(symbol: string, key: string): Promise<NewsItem[]> {
  const j = await finnhubGet("/company-news", { symbol, from: isoDay(-NEWS_DAYS), to: isoDay(1) }, key);
  if (!Array.isArray(j)) return [];
  return j
    .filter((n: any) => n?.headline && n?.url && n?.datetime)
    .sort((a: any, b: any) => b.datetime - a.datetime)
    .slice(0, NEWS_PER_SYMBOL)
    .map((n: any) => ({
      id: String(n.id ?? n.url),
      symbol,
      headline: String(n.headline),
      summary: String(n.summary || "").slice(0, 280),
      source: String(n.source || ""),
      url: String(n.url),
      datetime: Number(n.datetime),
    }));
}

// Procesa la lista con pocas peticiones a la vez
async function pool<T>(items: string[], worker: (s: string) => Promise<T>): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (i < items.length) await worker(items[i++]).catch(() => undefined);
    })
  );
}

export async function GET(request: NextRequest) {
  if (!(await isOwnerRequest(request))) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  try {
    const raw = (request.nextUrl.searchParams.get("symbols") || "").toUpperCase().split(",").map((s) => s.trim());
    const symbols = Array.from(new Set(raw.filter((s) => SYMBOL_RE.test(s)))).slice(0, MAX_SYMBOLS);
    if (!symbols.length) return NextResponse.json({ success: true, calendar: {}, news: [], warnings: [] });

    const warnings: string[] = [];
    const calendar: Record<string, CalEntry> = {};

    // ── Calendario ──
    const pending = symbols.filter((s) => {
      const hit = calCache.get(s);
      if (hit && hit.expires > Date.now()) { calendar[s] = hit.data; return false; }
      return true;
    });
    if (pending.length) {
      let token: string | null = null;
      if (webullConfigurado()) {
        const auth = await getWebullAccessToken();
        if (auth.status === "NORMAL") token = auth.token;
        else warnings.push(`Webull no está listo (${auth.status}): fechas tomadas de Finnhub si fue posible`);
      } else {
        warnings.push("Faltan las variables de Webull");
      }
      await pool(pending, async (s) => {
        const { data, ok } = await loadCalendar(s, token);
        calendar[s] = data;
        if (ok) calCache.set(s, { expires: Date.now() + CAL_TTL_MS, data });
      });
    }

    // ── Noticias ──
    const key = finnhubKey();
    const byUrl = new Map<string, NewsItem & { symbols: string[] }>();
    if (!key) {
      warnings.push("Falta la clave de Finnhub: sin noticias");
    } else {
      await pool(symbols, async (s) => {
        let items: NewsItem[];
        const hit = newsCache.get(s);
        if (hit && hit.expires > Date.now()) items = hit.data;
        else {
          items = await loadNews(s, key);
          newsCache.set(s, { expires: Date.now() + NEWS_TTL_MS, data: items });
        }
        for (const n of items) {
          const prev = byUrl.get(n.url);
          if (prev) { if (!prev.symbols.includes(s)) prev.symbols.push(s); }
          else byUrl.set(n.url, { ...n, symbols: [s] });
        }
      });
    }
    const news = Array.from(byUrl.values()).sort((a, b) => b.datetime - a.datetime).slice(0, 60);

    return NextResponse.json({ success: true, calendar, news, warnings });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status: 500 });
  }
}