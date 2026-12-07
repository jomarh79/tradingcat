// v145: empresas que reportan en otra moneda (ZTO en CNY, PBR en BRL) solo vienen de Webull en su moneda local, pero el precio de la acción es en USD.
// Para que los ratios (P/E, P/S, P/CF) sean comparables se convierte cada año con el tipo de cambio de la FECHA DE CIERRE del ejercicio.
// Fuente del tipo de cambio: Frankfurter (tasas de referencia del Banco Central Europeo, sin llave). Webull no ofrece tipo de cambio. Si no hay tasa, el año se omite: no se inventa.

export type TasaAUsd = (moneda: string, fecha: string) => Promise<number | null>;
type FetchLike = (url: string, init?: { signal?: AbortSignal }) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

const FECHA_RE = /^\d{4}-\d{2}-\d{2}$/;
const MONEDA_RE = /^[A-Z]{3}$/;

export function crearTasaAUsd(fetchFn: FetchLike = fetch as unknown as FetchLike, cache: Map<string, number | null> = new Map()): TasaAUsd {
  return async (moneda, fecha) => {
    const m = moneda.trim().toUpperCase();
    const f = fecha.slice(0, 10);
    if (m === 'USD') return 1;
    if (!MONEDA_RE.test(m) || !FECHA_RE.test(f)) return null;
    const clave = `${m}|${f}`;
    if (cache.has(clave)) return cache.get(clave) ?? null;
    let tasa: number | null = null;
    try {
      const r = await fetchFn(`https://api.frankfurter.app/${f}?from=${m}&to=USD`, { signal: AbortSignal.timeout(6000) });
      if (r.ok) {
        const j = (await r.json()) as { rates?: { USD?: unknown } };
        const v = j?.rates?.USD;
        tasa = typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
      }
    } catch { tasa = null; }
    if (tasa !== null) cache.set(clave, tasa); // los fallos no se guardan: se reintentan en la siguiente consulta
    return tasa;
  };
}

/** Multiplica por la tasa; null se queda null. */
export const aUsd = (v: number | null | undefined, tasa: number): number | null => (typeof v === 'number' && Number.isFinite(v) ? v * tasa : null);
