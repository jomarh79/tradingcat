import { NextRequest, NextResponse } from "next/server";
import { getWebullAccessToken } from "@/lib/webull-auth";
import { generateNonce, generateTimestamp, signWebullRequest } from "@/lib/webull-signature";
import { isOwnerRequest } from "@/lib/api-auth";

// TEMPORAL (v0.102): sonda de solo lectura para ver la respuesta CRUDA de tres endpoints de Webull que todavía no usamos.
// Se borra cuando tengamos los JSON. Solo el dueño; rutas en lista cerrada; símbolo validado.
export const dynamic = "force-dynamic";

const WEBULL_APP_KEY = process.env.WEBULL_APP_KEY;
const WEBULL_APP_SECRET = process.env.WEBULL_KEY_APP_SECRET;
const WEBULL_MARKET_URL = process.env.WEBULL_MARKET_DATA_URL || "https://api.webull.com";
const WEBULL_HOST = new URL(WEBULL_MARKET_URL).host;
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/;

const RUTAS: Record<string, string> = {
  cashflow: "/market-data/fundamentals/cash-flows/get",
  profile: "/market-data/fundamentals/company-profiles/get",
  balance: "/market-data/fundamentals/balance-sheets/get",
};

export async function GET(request: NextRequest) {
  if (!(await isOwnerRequest(request))) {
    return NextResponse.json({ success: false, error: "No autorizado" }, { status: 401 });
  }
  try {
    const sp = request.nextUrl.searchParams;
    const symbol = (sp.get("symbol") || "").toUpperCase().trim();
    const que = sp.get("que") || "";
    const path = RUTAS[que];
    if (!path) return NextResponse.json({ success: false, error: "que debe ser cashflow, profile o balance" }, { status: 400 });
    if (!SYMBOL_RE.test(symbol)) return NextResponse.json({ success: false, error: "Símbolo inválido" }, { status: 400 });
    if (!WEBULL_APP_KEY || !WEBULL_APP_SECRET) return NextResponse.json({ success: false, error: "Faltan WEBULL_APP_KEY / WEBULL_KEY_APP_SECRET" }, { status: 500 });

    const auth = await getWebullAccessToken();
    if (auth.status !== "NORMAL") return NextResponse.json({ success: false, error: `Token Webull no está listo (status: ${auth.status})` }, { status: 401 });

    // Mismos parámetros que income-statement: símbolo, categoría y (para estados) tipo y cantidad
    const params: Record<string, string> = { symbol, category: "US_STOCK" };
    if (que !== "profile") {
      params.type = sp.get("type") === "QUARTERLY" ? "QUARTERLY" : "ANNUAL";
      params.count = String(Math.min(Math.max(parseInt(sp.get("count") || "10", 10) || 10, 1), 12));
    }

    const timestamp = generateTimestamp();
    const nonce = generateNonce();
    const signature = signWebullRequest({ path, host: WEBULL_HOST, appKey: WEBULL_APP_KEY, appSecret: WEBULL_APP_SECRET, timestamp, nonce, extraParams: params });
    const res = await fetch(`${WEBULL_MARKET_URL}${path}?${new URLSearchParams(params)}`, {
      headers: {
        Accept: "application/json",
        "x-app-key": WEBULL_APP_KEY,
        "x-access-token": auth.token,
        "x-timestamp": timestamp,
        "x-signature-version": "1.0",
        "x-signature-algorithm": "HMAC-SHA256",
        "x-signature-nonce": nonce,
        "x-version": "v2",
        "x-signature": signature,
      },
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const texto = await res.text();
    let json: unknown = null;
    try { json = JSON.parse(texto); } catch { /* respuesta no JSON: se devuelve el texto */ }
    return NextResponse.json({ ok: res.ok, status: res.status, path, params, json, ...(json === null ? { texto: texto.slice(0, 1000) } : {}) });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err?.message ?? String(err) }, { status: 500 });
  }
}