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
  "BKNG", "AXP", "GS", "PLTR", "ARM", "SHOP",
];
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