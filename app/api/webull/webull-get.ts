import { generateNonce, generateTimestamp, signWebullRequest } from "@/lib/webull-signature";

// Llamada firmada a la API de mercado de Webull, compartida por las rutas nuevas de fundamentales (flujo de caja y perfil de la empresa).
const APP_KEY = process.env.WEBULL_APP_KEY;
const APP_SECRET = process.env.WEBULL_KEY_APP_SECRET;
const MARKET_URL = process.env.WEBULL_MARKET_DATA_URL || "https://api.webull.com";
const HOST = new URL(MARKET_URL).host;
const FETCH_TIMEOUT_MS = 10_000;

export class WebullError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export const webullConfigurado = () => Boolean(APP_KEY && APP_SECRET);

export async function webullGet(path: string, params: Record<string, string>, accessToken: string): Promise<any> {
  const timestamp = generateTimestamp();
  const nonce = generateNonce();
  const signature = signWebullRequest({ path, host: HOST, appKey: APP_KEY!, appSecret: APP_SECRET!, timestamp, nonce, extraParams: params });
  const res = await fetch(`${MARKET_URL}${path}?${new URLSearchParams(params)}`, {
    headers: {
      Accept: "application/json",
      "x-app-key": APP_KEY!,
      "x-access-token": accessToken,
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
    throw new WebullError(`Webull ${path} ${res.status}: ${text}`, res.status === 429 ? 429 : 502);
  }
  return res.json();
}
