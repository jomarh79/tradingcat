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
const TR_CONCURRENCY = 6;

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
type Tr = { h: string; s: string };
const trCache = new Map<string, Tr>();
const urlCache = new Map<string, string>();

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
      // Se conserva desde que falta poco para el ex-dividendo hasta que pasa el día de pago
      const from = isoDay(-3), to = isoDay(10);
      dividends = all
        .filter((r) => r.date <= to && (r.payDate ?? r.date) >= from)
        .sort((a, b) => (a.date < b.date ? -1 : 1))
        .map((r) => ({ exDate: r.date, payDate: r.payDate, amount: r.amount }));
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

// ── Traducción al español (endpoint gratuito de Google, no oficial: si falla se deja el inglés) ──
// ── Traducción al español: Gemini (si hay GEMINI_API_KEY en Render) y, como respaldo, Google gtx (gratuito, no oficial) ──
const geminiKey = () => process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
// Mismo modelo que ya usa la Oficina (GEMINI_MODEL_ANALISTA); GEMINI_MODEL permite cambiarlo solo para las noticias
const geminiModel = () => process.env.GEMINI_MODEL || process.env.GEMINI_MODEL_ANALISTA || "gemini-3.5-flash-lite";

async function gtx(text: string): Promise<any[] | null> {
  try {
    const res = await fetch(
      `https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=es&dt=t&q=${encodeURIComponent(text)}`,
      { cache: "no-store", signal: AbortSignal.timeout(7000), headers: { "User-Agent": "Mozilla/5.0" } }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return Array.isArray(data) && Array.isArray(data[0]) ? data[0] : null;
  } catch {
    return null;
  }
}

async function translateOneGtx(text: string): Promise<string | null> {
  const seg = await gtx(text.slice(0, 500));
  if (!seg) return null;
  const out = seg.map((x: any) => (typeof x?.[0] === "string" ? x[0] : "")).join("").trim();
  return out || null;
}

async function translateWithGemini(lines: string[]): Promise<(string | null)[] | null> {
  const key = geminiKey();
  if (!key || !lines.length) return null;
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${geminiModel()}:generateContent`, {
      method: "POST",
      // La clave va en un header (no en la URL) para que no quede en logs
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({
        contents: [{
          parts: [{
            text:
              "Traduce estos titulares financieros del inglés al español natural de bolsa. " +
              "Mantén tickers, cifras y nombres propios. Responde ÚNICAMENTE con un JSON array de strings del mismo largo exacto:\n" +
              JSON.stringify(lines),
          }],
        }],
        generationConfig: { temperature: 0.1, responseMimeType: "application/json" },
      }),
    });
    if (!res.ok) return null;
    const json = await res.json();
    const raw = json?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== lines.length) return null;
    return parsed.map((item: any) => (typeof item === "string" && item.trim() ? item.trim() : null));
  } catch {
    return null;
  }
}

async function translateBatch(texts: string[]): Promise<(string | null)[]> {
  const lines = texts.map((t) => t.replace(/\s+/g, " ").trim().slice(0, 300));
  if (!lines.length) return [];

  // 1) Gemini (si hay clave): es lo más fiable
  const gem = await translateWithGemini(lines);
  if (gem && gem.some(Boolean)) return gem;

  // 2) Lote con gtx usando un separador único
  const joinedSeg = await gtx(lines.join(" ||| "));
  if (!joinedSeg) return lines.map(() => null); // el servicio no responde: no se pierde tiempo reintentando uno por uno
  const joinedOut = joinedSeg.map((x: any) => (typeof x?.[0] === "string" ? x[0] : "")).join("");
  const parts = joinedOut.split(/\s*\|\|\|\s*/);
  if (parts.length === lines.length && parts.every((p) => p.trim().length > 0)) return parts.map((p) => p.trim());

  // 3) El lote salió desordenado: uno por uno, pocos a la vez
  const out: (string | null)[] = new Array(lines.length).fill(null);
  let idx = 0;
  await Promise.all(
    Array.from({ length: Math.min(3, lines.length) }, async () => {
      while (idx < lines.length) {
        const cur = idx++;
        out[cur] = await translateOneGtx(lines[cur]);
      }
    })
  );
  return out;
}

// Finnhub entrega enlaces propios que redirigen a la nota; se resuelve el destino real para poder traducir la página
async function resolveUrl(url: string): Promise<string> {
  const hit = urlCache.get(url);
  if (hit) return hit;
  let out = url;
  try {
    if (new URL(url).hostname.endsWith("finnhub.io")) {
      const res = await fetch(url, { redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(4000) });
      const loc = res.headers.get("location");
      if (loc && /^https?:\/\//.test(loc)) out = loc;
    }
  } catch { /* se queda con el enlace original */ }
  urlCache.set(url, out);
  while (urlCache.size > 600) urlCache.delete(urlCache.keys().next().value as string);
  return out;
}

// Enlace que abre la nota ya traducida (proxy de traducción de Google)
function translatedLink(url: string): string {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/-/g, "--").replace(/\./g, "-");
    const sp = new URLSearchParams(u.search);
    sp.set("_x_tr_sl", "auto");
    sp.set("_x_tr_tl", "es");
    sp.set("_x_tr_hl", "es");
    return `https://${host}.translate.goog${u.pathname}?${sp}`;
  } catch {
    return url;
  }
}

// Procesa la lista con pocas peticiones a la vez
async function pool<T>(items: string[], worker: (s: string) => Promise<T>, concurrency = CONCURRENCY): Promise<void> {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(concurrency, items.length) }, async () => {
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
    const merged = Array.from(byUrl.values()).sort((a, b) => b.datetime - a.datetime).slice(0, 60);
    // Titulares: solo se traducen los que aún no están en caché, y solo los 36 más recientes (los que se ven en pantalla)
    const todo = merged.slice(0, 36).filter((n) => !trCache.has(n.url));
    for (let i = 0; i < todo.length; i += 12) {
      const chunk = todo.slice(i, i + 12);
      const res = await translateBatch(chunk.map((n) => n.headline));
      chunk.forEach((n, j) => {
        if (res[j]) trCache.set(n.url, { h: res[j] as string, s: "" }); // los fallos NO se guardan: se reintentan en la siguiente carga
      });
      while (trCache.size > 800) trCache.delete(trCache.keys().next().value as string);
    }
    let trOk = 0;
    const news: any[] = [];
    const slots = merged.map((_, i) => String(i));
    await pool(slots, async (k) => {
      const n = merged[Number(k)];
      const tr = trCache.get(n.url);
      if (tr) trOk++;
      const original = await resolveUrl(n.url);
      news[Number(k)] = {
        id: n.id, symbols: n.symbols, source: n.source, datetime: n.datetime,
        headline: tr ? tr.h : n.headline, headlineEn: n.headline, summary: "", translated: !!tr,
        url: original, link: tr ? translatedLink(original) : original,
      };
    }, TR_CONCURRENCY);

    const list = news.filter(Boolean);
    const total = Math.min(list.length, 36);
    if (list.length && trOk === 0) warnings.push(geminiKey() ? "No se pudieron traducir las noticias (ni Gemini ni Google respondieron); se muestran en inglés" : "No se pudieron traducir las noticias: el traductor gratuito no responde desde el servidor. Agrega GEMINI_API_KEY en Render (gratis en aistudio.google.com) para traducirlas; mientras, se muestran en inglés");
    return NextResponse.json({ success: true, calendar, news: list, warnings, translation: { ok: trOk, total } });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status: 500 });
  }
}