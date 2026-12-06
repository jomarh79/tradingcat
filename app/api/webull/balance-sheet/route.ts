import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { isOwnerRequest } from "@/lib/api-auth";
import { unaFilaPorAnio } from "@/lib/oficina/conexion/moneda-anual";
import { filaBalanceDeWebull } from "@/lib/oficina/conexion/webull-revision";
import { WebullError, webullConfigurado, webullGet } from "../webull-get";

export const dynamic = "force-dynamic";

// GET /api/webull/balance-sheet?symbol=BX → balance ANUAL de Webull (hasta 10 años), ascendente por año fiscal.
// Webull manda los montos como texto; aquí van como números. `campos` lista los nombres crudos que llegaron (para ajustar el mapeo si hace falta).
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;
const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 80;

type Result = { status: number; body: any };
const cache = new Map<string, { expires: number; data: Result }>();

async function load(symbol: string): Promise<Result> {
  const auth = await getWebullAccessToken();
  if (auth.status !== "NORMAL") {
    return { status: 401, body: { success: false, error: `Token Webull no está listo (status: ${auth.status})`, requires2FA: auth.requires2FA } };
  }
  const data = await webullGet("/market-data/fundamentals/balance-sheets/get", { symbol, category: "US_STOCK", type: "ANNUAL", count: "10" }, auth.token);
  const raw: any[] = Array.isArray(data) ? data : [];
  const campos = raw.length > 0 && raw[0] && typeof raw[0] === "object" ? Object.keys(raw[0]) : [];
  const filas = raw.map(filaBalanceDeWebull).filter((f): f is NonNullable<typeof f> => f !== null);
  const annual = unaFilaPorAnio(filas).sort((a, b) => a.fiscalYear - b.fiscalYear);
  if (!annual.length) return { status: 502, body: { success: false, symbol, error: "Sin datos de balance para este símbolo", campos } };
  return { status: 200, body: { success: true, symbol, annual, campos } };
}

export async function GET(request: NextRequest) {
  if (!(await isOwnerRequest(request))) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  try {
    const symbol = (request.nextUrl.searchParams.get("symbol") || "").toUpperCase().trim();
    if (!symbol) return NextResponse.json({ success: false, error: "Falta el parámetro symbol" }, { status: 400 });
    if (!SYMBOL_RE.test(symbol)) return NextResponse.json({ success: false, error: "Símbolo inválido" }, { status: 400 });
    if (!webullConfigurado()) return NextResponse.json({ success: false, error: "Faltan WEBULL_APP_KEY / WEBULL_KEY_APP_SECRET" }, { status: 500 });
    const hit = cache.get(symbol);
    let result: Result;
    if (hit && hit.expires > Date.now()) result = hit.data;
    else {
      result = await load(symbol);
      if (result.status === 200) {
        cache.set(symbol, { expires: Date.now() + TTL_MS, data: result });
        while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
      }
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    const status = err instanceof WebullError ? err.status : 500;
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status });
  }
}
