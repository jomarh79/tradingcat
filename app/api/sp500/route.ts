import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { isOwnerRequest } from "@/lib/api-auth";
import { webullConfigurado, webullGet } from "../webull/webull-get";

export const dynamic = "force-dynamic";

// Cierres diarios de SPY (S&P 500) de los últimos ~5 años, desde Webull. Alimenta "Rendimiento vs S&P 500" del informe de trades cerrados.

const BAR_COUNTS = [1300, 1200];
const TTL_MS = 30 * 60 * 1000;
type Row = { date: string; close: number };
let cache: { expires: number; rows: Row[] } | null = null;
let inflight: Promise<Row[]> | null = null;

const toDay = (t: any): string | null => {
  const s = String(t ?? "");
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(/^\d+$/.test(s) ? Number(s) : s);
  return isNaN(d.getTime()) ? null : d.toISOString().slice(0, 10);
};

async function load(): Promise<Row[]> {
  const auth = await getWebullAccessToken();
  if (auth.status !== "NORMAL") throw new Error(`Webull no está listo (status: ${auth.status})`);
  let data: any = null;
  for (const count of BAR_COUNTS) {
    data = await webullGet(
      "/openapi/market-data/stock/bars",
      { symbol: "SPY", category: "US_STOCK", timespan: "D", count: String(count), real_time_required: "false" },
      auth.token
    );
    if (Array.isArray(data) && data.length > 0) break;
  }
  if (!Array.isArray(data)) return [];
  const byDay = new Map<string, number>();
  for (const b of data) {
    const date = toDay(b?.time);
    const close = parseFloat(b?.close);
    if (date && close > 0) byDay.set(date, close); // si un día viene repetido, se queda el último
  }
  return Array.from(byDay.entries()).map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
}

export async function GET(request: NextRequest) {
  if (!(await isOwnerRequest(request))) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  try {
    if (!webullConfigurado()) return NextResponse.json({ success: false, error: "Faltan las variables de Webull" }, { status: 500 });
    if (cache && cache.expires > Date.now()) return NextResponse.json({ success: true, rows: cache.rows });
    if (!inflight) inflight = load().finally(() => { inflight = null; });
    const rows = await inflight;
    if (!rows.length) return NextResponse.json({ success: false, error: "Webull no devolvió velas de SPY" }, { status: 502 });
    cache = { expires: Date.now() + TTL_MS, rows };
    return NextResponse.json({ success: true, rows });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status: 502 });
  }
}