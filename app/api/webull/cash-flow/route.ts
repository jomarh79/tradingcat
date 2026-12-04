import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { isOwnerRequest } from "@/lib/api-auth";
import { unaFilaPorAnio } from "@/lib/oficina/conexion/moneda-anual";
import { WebullError, webullConfigurado, webullGet } from "../webull-get";

export const dynamic = "force-dynamic";

// GET /api/webull/cash-flow?symbol=MDB → estado de flujo de caja ANUAL de Webull (hasta 10 años), ascendente por año fiscal.
// Webull manda los montos como texto y el capex NEGATIVO: aquí van como números y fcf = cfo + capex (capex ya es negativo).
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;
const TTL_MS = 6 * 60 * 60 * 1000;
const MAX_ENTRIES = 80;

interface RawCashFlow {
  fiscal_year: number; fiscal_period: number; end_date: string; currency: string;
  cfo: string; net_income: string; dna: string; capex: string; cfi: string; cff: string; net_stock_iss_ret: string; net_debt_iss_ret: string;
}

const num = (v: string | number | null | undefined): number | null => {
  if (v == null || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(v);
  return Number.isFinite(n) ? n : null;
};

function parse(e: RawCashFlow) {
  const cfo = num(e.cfo);
  const capex = num(e.capex);
  return {
    fiscalYear: e.fiscal_year,
    endDate: e.end_date,
    currency: e.currency,
    cfo,
    capex,
    fcf: cfo !== null && capex !== null ? cfo + (capex > 0 ? -capex : capex) : null, // si algún día llegara positivo, se resta igual
    cff: num(e.cff),
    netStockIssRet: num(e.net_stock_iss_ret),
    netDebtIssRet: num(e.net_debt_iss_ret),
    netIncome: num(e.net_income),
    dna: num(e.dna),
  };
}

type Result = { status: number; body: any };
const cache = new Map<string, { expires: number; data: Result }>();
const inflight = new Map<string, Promise<Result>>();

async function load(symbol: string): Promise<Result> {
  const auth = await getWebullAccessToken();
  if (auth.status !== "NORMAL") {
    return { status: 401, body: { success: false, error: `Token Webull no está listo (status: ${auth.status})`, requires2FA: auth.requires2FA } };
  }
  const data = await webullGet("/market-data/fundamentals/cash-flows/get", { symbol, category: "US_STOCK", type: "ANNUAL", count: "10" }, auth.token);
  const raw: RawCashFlow[] = Array.isArray(data) ? data : [];
  // Un año fiscal puede venir en dos monedas (ASML: EUR y USD): se queda el de USD.
  const annual = unaFilaPorAnio(raw.filter((r) => Number(r.fiscal_period) === 0).map(parse)).sort((a, b) => a.fiscalYear - b.fiscalYear);
  if (!annual.length) return { status: 502, body: { success: false, symbol, error: "Sin datos de flujo de caja para este símbolo" } };
  return { status: 200, body: { success: true, symbol, annual } };
}

export async function GET(request: NextRequest) {
  if (!(await isOwnerRequest(request))) return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  try {
    const symbol = (request.nextUrl.searchParams.get("symbol") || "").toUpperCase().trim();
    if (!symbol) return NextResponse.json({ success: false, error: "Falta el parámetro symbol" }, { status: 400 });
    if (!SYMBOL_RE.test(symbol)) return NextResponse.json({ success: false, error: "Símbolo inválido" }, { status: 400 });
    if (!webullConfigurado()) return NextResponse.json({ success: false, error: "Faltan WEBULL_APP_KEY / WEBULL_KEY_APP_SECRET" }, { status: 500 });

    let result: Result;
    const hit = cache.get(symbol);
    if (hit && hit.expires > Date.now()) result = hit.data;
    else {
      let pending = inflight.get(symbol);
      if (!pending) {
        pending = load(symbol)
          .then((r) => {
            if (r.status === 200) {
              cache.set(symbol, { expires: Date.now() + TTL_MS, data: r });
              while (cache.size > MAX_ENTRIES) cache.delete(cache.keys().next().value as string);
            }
            return r;
          })
          .finally(() => inflight.delete(symbol));
        inflight.set(symbol, pending);
      }
      result = await pending;
    }
    return NextResponse.json(result.body, { status: result.status });
  } catch (err: any) {
    const status = err instanceof WebullError ? err.status : 500;
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status });
  }
}
