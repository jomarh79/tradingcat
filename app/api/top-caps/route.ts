import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { isOwnerRequest } from "@/lib/api-auth";
import { webullConfigurado, webullGet } from "../webull/webull-get";

export const dynamic = "force-dynamic";

// Las 20 empresas de mayor capitalización de la bolsa de EE. UU. con su variación del día.
// Variación: Webull (varios símbolos por llamada). Capitalización: la que traiga el snapshot de Webull; si no la trae,
// Finnhub (profile2) y se guarda 12 horas porque casi no cambia en el día.
// Si no se consigue ninguna capitalización, el tamaño sale por el orden de esta lista (aproximado) y se avisa en capSource.

const CANDIDATES = [
  "NVDA", "AAPL", "MSFT", "GOOGL", "AMZN", "META", "AVGO", "TSLA", "BRK.B", "LLY",
  "JPM", "WMT", "V", "ORCL", "XOM", "MA", "NFLX", "COST", "JNJ", "PLTR",
  "HD", "BAC", "ABBV", "PG", "TSM", "AMD", "UNH", "CVX", "KO", "CRM",
];
const TOP = 20;
const BATCH = 20;
const TTL_MS = 5 * 60 * 1000;
const CAP_TTL_MS = 12 * 60 * 60 * 1000;

type Row = { symbol: string; change: number; cap: number };
let cache: { expires: number; rows: Row[]; capSource: string } | null = null;
let inflight: Promise<{ rows: Row[]; capSource: string }> | null = null;
const capCache = new Map<string, { cap: number; expires: number }>(); // en miles de millones de dólares

const finnhubKey = () => process.env.FINNHUB_API_KEY || process.env.NEXT_PUBLIC_FINNHUB_KEY;

const pickNum = (o: any, keys: string[]): number | null => {
  for (const k of keys) {
    const v = typeof o?.[k] === "number" ? o[k] : parseFloat(o?.[k]);
    if (Number.isFinite(v) && v > 0) return v;
  }
  return null;
};

async function changesFromWebull(): Promise<Map<string, { change: number; cap: number | null }>> {
  const out = new Map<string, { change: number; cap: number | null }>();
  if (!webullConfigurado()) return out;
  const auth = await getWebullAccessToken();
  if (auth.status !== "NORMAL") return out;
  const call = (symbols: string) =>
    webullGet(
      "/openapi/market-data/stock/snapshot",
      { symbols, category: "US_STOCK", extend_hour_required: "false", overnight_required: "false" },
      auth.token
    );
  const parse = (data: any) => {
    for (const s of Array.isArray(data) ? data : []) {
      const sym = String(s?.symbol ?? "").toUpperCase();
      const ratio = parseFloat(s?.change_ratio);
      if (!sym || !Number.isFinite(ratio)) continue;
      const rawCap = pickNum(s, ["market_cap", "marketCap", "total_market_value", "market_value", "mkt_cap"]);
      out.set(sym, { change: ratio * 100, cap: rawCap != null ? rawCap / 1e9 : null });
    }
  };
  for (let i = 0; i < CANDIDATES.length; i += BATCH) {
    const group = CANDIDATES.slice(i, i + BATCH);
    try {
      parse(await call(group.join(",")));
    } catch {
      // Un símbolo no válido tumba todo el lote: se reintenta uno por uno
      for (const one of group) {
        try { parse(await call(one)); } catch { /* este símbolo no se pudo */ }
      }
    }
  }
  return out;
}

async function fillFromFinnhub(missing: string[], quotes: Map<string, { change: number; cap: number | null }>) {
  const key = finnhubKey();
  if (!key || !missing.length) return;
  let idx = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (idx < missing.length) {
        const sym = missing[idx++];
        try {
          // Variación (solo si Webull no la trajo)
          if (!quotes.has(sym)) {
            const r = await fetch(`https://finnhub.io/api/v1/quote?symbol=${encodeURIComponent(sym)}`, {
              headers: { "X-Finnhub-Token": key }, cache: "no-store", signal: AbortSignal.timeout(8000),
            });
            if (r.ok) {
              const q = await r.json();
              if (typeof q?.dp === "number" && q.c > 0) quotes.set(sym, { change: q.dp, cap: null });
            }
          }
        } catch { /* se omite */ }
      }
    })
  );
}

async function capsFromFinnhub(symbols: string[]): Promise<void> {
  const key = finnhubKey();
  const need = symbols.filter((s) => !(capCache.get(s)?.expires! > Date.now()));
  if (!key || !need.length) return;
  let idx = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      while (idx < need.length) {
        const sym = need[idx++];
        try {
          const r = await fetch(`https://finnhub.io/api/v1/stock/profile2?symbol=${encodeURIComponent(sym)}`, {
            headers: { "X-Finnhub-Token": key }, cache: "no-store", signal: AbortSignal.timeout(8000),
          });
          if (!r.ok) continue;
          const p = await r.json();
          const mm = Number(p?.marketCapitalization); // en millones de dólares
          if (Number.isFinite(mm) && mm > 0) capCache.set(sym, { cap: mm / 1000, expires: Date.now() + CAP_TTL_MS });
        } catch { /* se omite */ }
      }
    })
  );
}

async function compute(): Promise<{ rows: Row[]; capSource: string }> {
  const quotes = await changesFromWebull();
  const missingQuotes = CANDIDATES.filter((s) => !quotes.has(s));
    if (missingQuotes.length) await fillFromFinnhub(missingQuotes, quotes);

  // Capitalización: primero la de Webull; el resto, Finnhub (con caché de 12 h)
  for (const [sym, q] of quotes) if (q.cap != null) capCache.set(sym, { cap: q.cap, expires: Date.now() + CAP_TTL_MS });
  await capsFromFinnhub(CANDIDATES.filter((s) => quotes.has(s)));

  const haveCaps = CANDIDATES.filter((s) => quotes.has(s) && capCache.has(s)).length;
  const rows: Row[] = CANDIDATES.filter((s) => quotes.has(s)).map((s, i) => ({
    symbol: s,
    change: quotes.get(s)!.change,
    // sin capitalización real, el tamaño sale del orden de la lista
    cap: capCache.get(s)?.cap ?? (CANDIDATES.length - i),
  }));
  const useReal = haveCaps >= Math.min(TOP, rows.length);
  const finalRows = (useReal ? rows.filter((r) => capCache.has(r.symbol)) : rows).sort((a, b) => b.cap - a.cap).slice(0, TOP);
  return { rows: finalRows, capSource: useReal ? "real" : "aprox" };
}

export async function GET(request: NextRequest) {
  if (!(await isOwnerRequest(request))) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  try {
    if (cache && cache.expires > Date.now()) return NextResponse.json({ success: true, rows: cache.rows, capSource: cache.capSource });
    if (!inflight) inflight = compute().finally(() => { inflight = null; });
    const r = await inflight;
    if (r.rows.length) cache = { expires: Date.now() + TTL_MS, ...r };
    return NextResponse.json({ success: true, rows: r.rows, capSource: r.capSource });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status: 500 });
  }
}