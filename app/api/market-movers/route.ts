import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { isOwnerRequest } from "@/lib/api-auth";
import { webullConfigurado, webullGet } from "../webull/webull-get";

export const dynamic = "force-dynamic";

// Mayores caídas del día entre empresas de alta capitalización (lista fija).
// Webull primero (varios símbolos por llamada); Finnhub solo para los que Webull no traiga.

const LARGE_CAPS = [
  "AAPL", "MSFT", "NVDA", "GOOGL", "AMZN", "META", "AVGO", "TSLA", "LLY", "JPM",
  "V", "WMT", "XOM", "UNH", "MA", "ORCL", "COST", "HD", "PG", "JNJ",
  "NFLX", "BAC", "ABBV", "CRM", "CVX", "KO", "MRK", "AMD", "PEP", "TMO",
  "ADBE", "WFC", "CSCO", "MCD", "ACN", "LIN", "ABT", "IBM", "GE", "DIS",
  "INTU", "QCOM", "TXN", "CAT", "AMGN", "VZ", "PM", "ISRG", "NOW", "UBER",
  "BKNG", "AXP", "GS", "PLTR", "ARM", "SHOP", "MS", "C", "BLK", "SCHW", "SPGI",
  "RTX", "HON", "UNP", "LOW", "DE", "NEE", "PFE", "T", "CMCSA", "TMUS",
  "MU", "AMAT", "LRCX", "KLAC", "ADI", "PANW", "SNPS", "CDNS", "CRWD", "ANET",
  "SBUX", "NKE", "MDT", "GILD", "VRTX", "REGN", "BMY", "SYK", "BSX", "CVS",
  "ELV", "CI", "MO", "MDLZ", "TJX", "MMC", "PGR", "CB", "ETN", "ADP",
  "PYPL", "COP", "SLB", "EOG", "F", "GM", "MRVL", "DASH", "SNOW", "COIN",
  "MELI", "TSM", "ASML", "INTC", "ABNB", "LULU",
];
const MIN_CAP = 10e9; // si el ranking trae capitalización, solo cuentan las de más de 10 mil millones de dólares
const BATCH = 20;
const TTL_MS = 5 * 60 * 1000;
const TOP = 6;

type Row = { symbol: string; price: number | null; change: number };
let cache: { expires: number; rows: Row[]; source: string } | null = null;
let inflight: Promise<{ rows: Row[]; source: string }> | null = null;

const finnhubKey = () => process.env.FINNHUB_API_KEY || process.env.NEXT_PUBLIC_FINNHUB_KEY;

async function fromWebull(): Promise<Map<string, Row>> {
  const out = new Map<string, Row>();
  if (!webullConfigurado()) return out;
  const auth = await getWebullAccessToken();
  if (auth.status !== "NORMAL") return out;
  for (let i = 0; i < LARGE_CAPS.length; i += BATCH) {
    const symbols = LARGE_CAPS.slice(i, i + BATCH).join(",");
    try {
      const data = await webullGet(
        "/openapi/market-data/stock/snapshot",
        { symbols, category: "US_STOCK", extend_hour_required: "false", overnight_required: "false" },
        auth.token
      );
      for (const s of Array.isArray(data) ? data : []) {
        const sym = String(s?.symbol ?? "").toUpperCase();
        const ratio = parseFloat(s?.change_ratio);
        const last = parseFloat(s?.price);
        const prev = parseFloat(s?.pre_close);
        if (!sym || !Number.isFinite(ratio)) continue;
        out.set(sym, { symbol: sym, price: last > 0 ? last : prev > 0 ? prev : null, change: ratio * 100 });
      }
    } catch { /* este lote falló: lo que falte se pide a Finnhub */ }
  }
  return out;
}

// Ranking de los 200 peores del día en todo el mercado (Webull). La documentación pública no detalla los campos de la
// respuesta, así que se leen de forma tolerante; si trae capitalización se filtran las empresas grandes, si no, no aporta nada.
const pickNum = (o: any, keys: string[]): number | null => {
  for (const k of keys) {
    const v = typeof o?.[k] === "number" ? o[k] : parseFloat(o?.[k]);
    if (Number.isFinite(v)) return v;
  }
  return null;
};
function findArray(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object") {
    for (const k of ["data", "list", "items", "result", "rows"]) if (Array.isArray(data[k])) return data[k];
    for (const v of Object.values(data)) if (Array.isArray(v)) return v as any[];
  }
  return [];
}
async function fromScreener(into: Map<string, Row>): Promise<void> {
  if (!webullConfigurado()) return;
  try {
    const auth = await getWebullAccessToken();
    if (auth.status !== "NORMAL") return;
    const data = await webullGet(
      "/openapi/market-data/screener/gainers-losers",
      { category: "US_STOCK", rank_type: "D1", order: "CHANGE_RATIO", direction: "ASC" },
      auth.token
    );
    const items = findArray(data);
    const parsed = items
      .map((it: any) => ({
        symbol: String(it?.symbol ?? it?.ticker ?? "").toUpperCase(),
        raw: pickNum(it, ["change_ratio", "changeRatio", "change_rate", "pct_change"]),
        price: pickNum(it, ["price", "last", "close", "last_price"]),
        cap: pickNum(it, ["market_cap", "marketCap", "total_market_value", "market_value", "mkt_cap"]),
      }))
      .filter((x) => x.symbol && x.raw != null);
    if (!parsed.length) return;
    // En una lista de perdedores, un cambio nunca baja de -100% si es razón (-0.05); si baja de -1, ya viene en porcentaje
    const asPercent = Math.min(...parsed.map((x) => x.raw as number)) < -1;
    for (const x of parsed) {
      if (x.cap == null || x.cap < MIN_CAP) continue; // sin capitalización no se puede saber si es grande: lo cubre la lista fija
      into.set(x.symbol, { symbol: x.symbol, price: x.price, change: asPercent ? (x.raw as number) : (x.raw as number) * 100 });
    }
  } catch { /* el ranking es un extra: sin él se usa la lista fija */ }
}

async function fromFinnhub(missing: string[], into: Map<string, Row>): Promise<void> {
  const key = finnhubKey();
  if (!key || !missing.length) return;
  let idx = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (idx < missing.length) {
        const sym = missing[idx++];
        try {
          const res = await fetch(`https://finnhub.io/api/v1/quote?symbol=${sym}`, {
            headers: { "X-Finnhub-Token": key },
            cache: "no-store",
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) continue;
          const q = await res.json();
          if (typeof q?.dp === "number" && q.c > 0) into.set(sym, { symbol: sym, price: q.c, change: q.dp });
        } catch { /* se omite */ }
      }
    })
  );
}

async function compute(): Promise<{ rows: Row[]; source: string }> {
  const all = await fromWebull();
  const webullCount = all.size;
  await fromScreener(all); // suma grandes que no estén en la lista fija (solo si el ranking trae capitalización)
  const missing = LARGE_CAPS.filter((s) => !all.has(s));
  // Solo se recurre a Finnhub si Webull trajo poco; con unos pocos faltantes no vale la pena gastar llamadas
  if (missing.length && missing.length <= 25) await fromFinnhub(missing, all);
  else if (webullCount === 0) await fromFinnhub(LARGE_CAPS.slice(0, 25), all);
  const rows = Array.from(all.values()).filter((r) => r.change < 0).sort((a, b) => a.change - b.change).slice(0, TOP);
  return { rows, source: webullCount > 0 ? "Webull" : "Finnhub" };
}

export async function GET(request: NextRequest) {
  if (!(await isOwnerRequest(request))) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  try {
    if (cache && cache.expires > Date.now()) return NextResponse.json({ success: true, rows: cache.rows, source: cache.source });
    if (!inflight) {
      inflight = compute().finally(() => { inflight = null; });
    }
    const r = await inflight;
    if (r.rows.length) cache = { expires: Date.now() + TTL_MS, ...r };
    return NextResponse.json({ success: true, rows: r.rows, source: r.source });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status: 500 });
  }
}