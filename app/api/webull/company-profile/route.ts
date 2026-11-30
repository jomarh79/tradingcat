import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { isOwnerRequest } from "@/lib/api-auth";
import { WebullError, webullConfigurado, webullGet } from "../webull-get";

export const dynamic = "force-dynamic";

// GET /api/webull/company-profile?symbol=MDB → perfil de la empresa de Webull (descripción del negocio, industrias, empleados, CEO, dirección, fundación).
// No trae capitalización de mercado ni fecha de salida a bolsa (establish_date es la fundación).
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;
const TTL_MS = 24 * 60 * 60 * 1000;
const MAX_ENTRIES = 80;
const MAX_DESCRIPCION = 3000;

const str = (v: unknown): string | null => (typeof v === "string" && v.trim() !== "" ? v.trim() : null);

type Result = { status: number; body: any };
const cache = new Map<string, { expires: number; data: Result }>();
const inflight = new Map<string, Promise<Result>>();

async function load(symbol: string): Promise<Result> {
  const auth = await getWebullAccessToken();
  if (auth.status !== "NORMAL") {
    return { status: 401, body: { success: false, error: `Token Webull no está listo (status: ${auth.status})`, requires2FA: auth.requires2FA } };
  }
  const d = await webullGet("/market-data/fundamentals/company-profiles/get", { symbol, category: "US_STOCK" }, auth.token);
  if (typeof d !== "object" || d === null || Array.isArray(d)) return { status: 502, body: { success: false, symbol, error: "Sin perfil para este símbolo" } };
  const empleados = Number(d.employees);
  return {
    status: 200,
    body: {
      success: true,
      symbol,
      name: str(d.company_name),
      description: str(d.profile)?.slice(0, MAX_DESCRIPCION) ?? null,
      industries: Array.isArray(d.industries) ? d.industries.filter((x: unknown) => typeof x === "string") : [],
      employees: Number.isFinite(empleados) && empleados > 0 ? empleados : null,
      ceo: str(d.ceo),
      address: str(d.address),
      foundedDate: str(d.establish_date),
      exchange: str(d.exhibition_code),
    },
  };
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
