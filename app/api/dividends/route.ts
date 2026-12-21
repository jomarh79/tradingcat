import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { generateNonce, generateTimestamp, signWebullRequest } from "@/lib/webull-signature";

export const dynamic = "force-dynamic";

const WEBULL_APP_KEY = process.env.WEBULL_APP_KEY;
const WEBULL_APP_SECRET = process.env.WEBULL_KEY_APP_SECRET;
const WEBULL_MARKET_URL = process.env.WEBULL_MARKET_DATA_URL || "https://api.webull.com";
const WEBULL_HOST = new URL(WEBULL_MARKET_URL).host;

// Acepta AAPL, BRK.B, BF-B, etc.
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;

const DEFAULT_YEARS = 10;
const MAX_YEARS = 20; // Webull limita a 20 años (80 trimestres) en este endpoint
const FETCH_TIMEOUT_MS = 10_000;

// El historial de dividendos cambia una vez por trimestre: se reutiliza horas, no segundos
const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 80;

type Result = { status: number; body: any };
const cache = new Map<string, { expires: number; data: Result }>();
const inflight = new Map<string, Promise<Result>>();

// "yyyy-MM-dd" tal cual; cualquier otro formato se convierte. null si no es una fecha válida.
function toDayKey(raw: unknown): string | null {
  const s = String(raw ?? "").trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const ms = Date.parse(s);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString().slice(0, 10);
}

// GET firmado a Webull. ok=false con status/texto si falla; json en caso contrario.
async function webullGet(path: string, queryParams: Record<string, string>, token: string) {
  const timestamp = generateTimestamp();
  const nonce = generateNonce();

  const signature = signWebullRequest({
    path,
    host: WEBULL_HOST,
    appKey: WEBULL_APP_KEY!,
    appSecret: WEBULL_APP_SECRET!,
    timestamp,
    nonce,
    extraParams: queryParams,
  });

  const res = await fetch(`${WEBULL_MARKET_URL}${path}?${new URLSearchParams(queryParams)}`, {
    headers: {
      Accept: "application/json",
      "x-app-key": WEBULL_APP_KEY!,
      "x-access-token": token,
      "x-timestamp": timestamp,
      "x-signature-version": "1.0",
      "x-signature-algorithm": "HMAC-SHA256",
      "x-signature-nonce": nonce,
      "x-version": "v2",
      "x-signature": signature,
    },
    cache: "no-store",
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });

  if (!res.ok) {
    const text = (await res.text().catch(() => "")).slice(0, 200);
    return { ok: false as const, status: res.status, text };
  }
  return { ok: true as const, json: await res.json() };
}

type Div = { date: string; amount: number };

// Suma los pagos que caen el mismo día (regular + especial), descarta fechas/montos inválidos y filtra por años
function normalize(rows: { date: unknown; amount: unknown }[], cutoff: string): Div[] {
  const byDay = new Map<string, number>();
  for (const r of rows) {
    const date = toDayKey(r.date);
    const amount = r.amount != null ? parseFloat(String(r.amount)) : NaN;
    if (!date || !Number.isFinite(amount) || amount <= 0 || date < cutoff) continue;
    byDay.set(date, (byDay.get(date) ?? 0) + amount);
  }
  return Array.from(byDay.entries())
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([date, amount]) => ({ date, amount: parseFloat(amount.toFixed(6)) }));
}

async function load(symbol: string, years: number): Promise<Result> {
  const auth = await getWebullAccessToken();
  if (auth.status !== "NORMAL") {
    return {
      status: 401,
      body: { error: `Token Webull no está listo (status: ${auth.status})`, requires2FA: auth.requires2FA },
    };
  }

  const base = { symbol, category: "US_STOCK" };
  const [calRes, incRes] = await Promise.all([
    // 1) Calendario de dividendos: pagos reales por ADR/acción en USD, con fecha ex-dividendo.
    //    Es la fuente que sí trae empresas extranjeras (DEO, etc.) y las que pagan semestral.
    webullGet("/market-data/fundamentals/dividend-calendars/list", base, auth.token).catch(() => null),
    // 2) Respaldo: dps de los estados de resultados trimestrales (en moneda del reporte).
    webullGet(
      "/market-data/fundamentals/income-statements/get",
      { ...base, type: "QUARTERLY", count: String(Math.min(years * 4, MAX_YEARS * 4)) },
      auth.token
    ).catch(() => null),
  ]);

  const cutoff = new Date(Date.now() - years * 365 * 86400000).toISOString().slice(0, 10);

  const fromCalendar: Div[] =
    calRes && calRes.ok && Array.isArray(calRes.json)
      ? normalize(calRes.json.map((r: any) => ({ date: r?.ex_div_date, amount: r?.amount })), cutoff)
      : [];

  // Se descartan fechas futuras del calendario: la gráfica es historial, no anuncios
  const today = new Date().toISOString().slice(0, 10);
  const calendarPast = fromCalendar.filter((d) => d.date <= today);

  // dps viene en la moneda del reporte (INFY en rupias, NVO en coronas...) y el precio de la gráfica es el del ADR en USD:
  // mezclarlos daba rendimientos de 200%. Solo se usa dps si Webull dice que está en USD (o no dice moneda) y,
  // cuando hay calendario, si su orden de magnitud coincide con el de los pagos reales por ADR.
  const incomeRows: any[] = incRes && incRes.ok && Array.isArray(incRes.json) ? incRes.json : [];
  const incomeNonUsd = incomeRows.some((q: any) => {
    const c = String(q?.currency ?? q?.currency_code ?? "").trim().toUpperCase();
    return c !== "" && c !== "USD";
  });
  let fromIncome: Div[] = incomeNonUsd
    ? []
    : normalize(incomeRows.map((q: any) => ({ date: q?.end_date, amount: q?.dps })), cutoff);

  const median = (xs: number[]) => {
    const a = [...xs].sort((x, y) => x - y);
    return a.length ? a[Math.floor(a.length / 2)] : 0;
  };
  if (fromIncome.length && calendarPast.length) {
    const ratio = median(fromIncome.map((d) => d.amount)) / median(calendarPast.map((d) => d.amount));
    if (ratio > 3 || ratio < 1 / 3) fromIncome = []; // otra moneda o razón ADR distinta: no es comparable con el precio
  }

  // Si las dos fuentes fallaron (no solo vinieron vacías) se informa el error en vez de "sin dividendos"
  const calFailed = !calRes || !calRes.ok;
  const incFailed = !incRes || !incRes.ok;
  if (calFailed && incFailed) {
    const f = incRes && !incRes.ok ? incRes : calRes && !calRes.ok ? calRes : null;
    return {
      status: f && f.status === 429 ? 429 : 502,
      body: { error: f ? `Webull ${f.status}: ${f.text}` : "No se pudo consultar Webull" },
    };
  }

  // Gana la fuente con más pagos dentro del periodo: así lo que ya funcionaba (dps trimestral largo)
  // no empeora si el calendario solo trae unos pocos pagos recientes.
  const useCalendar = calendarPast.length > fromIncome.length;
  const dividends = useCalendar ? calendarPast : fromIncome;

  return { status: 200, body: { symbol, years, source: useCalendar ? "dividend-calendar" : "income-statement-dps", incomeNonUsd, dividends } };
}

// GET /api/dividends?symbol=BX&years=10
// Historial de dividendos vía Webull: calendario de dividendos (ex_div_date + amount) y, como
// respaldo, income-statements (campo "dps"). Finnhub bloquea /stock/dividend en el plan gratuito.
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = request.nextUrl;
    const symbol = (searchParams.get("symbol") || "").toUpperCase().trim();

    // Un valor no numérico (o fuera de rango) antes producía count=NaN y una lista vacía sin explicación
    const parsedYears = parseInt(searchParams.get("years") || String(DEFAULT_YEARS), 10);
    const years = Number.isFinite(parsedYears) ? Math.min(Math.max(parsedYears, 1), MAX_YEARS) : DEFAULT_YEARS;

    if (!symbol) {
      return NextResponse.json({ error: "Falta el parámetro symbol" }, { status: 400 });
    }
    if (!SYMBOL_RE.test(symbol)) {
      return NextResponse.json({ error: "Símbolo inválido" }, { status: 400 });
    }
    if (!WEBULL_APP_KEY || !WEBULL_APP_SECRET) {
      return NextResponse.json({ error: "Faltan WEBULL_APP_KEY / WEBULL_KEY_APP_SECRET" }, { status: 500 });
    }

    const key = `${symbol}|${years}`;
    let result: Result;

    const hit = cache.get(key);
    if (hit && hit.expires > Date.now()) {
      result = hit.data;
    } else {
      let pending = inflight.get(key);
      if (!pending) {
        pending = load(symbol, years)
          .then((r) => {
            // Solo se guardan respuestas buenas: un error o un token no listo no se queda pegado en caché
            if (r.status === 200 && r.body.dividends.length > 0) {
              cache.set(key, { expires: Date.now() + TTL_MS, data: r });
              while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
            }
            return r;
          })
          .finally(() => inflight.delete(key));
        inflight.set(key, pending);
      }
      result = await pending;
    }

    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message ?? String(err) }, { status: 500 });
  }
}