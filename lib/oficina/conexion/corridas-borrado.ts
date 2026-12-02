// v0.120/v0.121 (decisión de Jaime, 1-dic): al quitar un ticker de la watchlist se borran sus corridas y análisis de la Oficina (el historial crece sin parar).
// El historial es inmutable a propósito (trigger y sin política de DELETE): el borrado pasa por la función de BD `oficina_borrar_corridas_ticker` (sql/borrar-corridas-ticker-v121.sql),
// que solo borra filas del usuario, NO borra nada si el ticker tiene una posición abierta y no toca el expediente (ficha y tesis aprobadas).

export interface ClienteBorrado {
  rpc(nombre: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>;
}

export type ResultadoBorrado =
  | { ok: true; borrado: true; corridas: number; analisis: number }
  | { ok: true; borrado: false; motivo: 'posicion_abierta' | 'sin_corridas' }
  | { ok: false; error: string };

const esObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);

export async function borrarCorridasDeTicker(cliente: ClienteBorrado, tickerEntrada: unknown): Promise<ResultadoBorrado> {
  if (typeof tickerEntrada !== 'string' || !/^[A-Za-z0-9.-]{1,12}$/.test(tickerEntrada.trim())) return { ok: false, error: 'Ticker inválido' };
  const ticker = tickerEntrada.trim().toUpperCase();
  try {
    const r = await cliente.rpc('oficina_borrar_corridas_ticker', { p_ticker: ticker });
    if (r.error) {
      const falta = r.error.code === 'PGRST202' || /could not find the function|does not exist/i.test(r.error.message);
      return { ok: false, error: falta ? `Falta crear la función de la base de datos (ejecuta sql/borrar-corridas-ticker-v121.sql en Supabase)` : `No se pudieron borrar las corridas de ${ticker} (${r.error.message})` };
    }
    const d = esObj(r.data) ? r.data : null;
    if (d === null) return { ok: false, error: `Respuesta inesperada de la base de datos al borrar las corridas de ${ticker}` };
    if (d['borrado'] === true) return { ok: true, borrado: true, corridas: Number(d['corridas'] ?? 0), analisis: Number(d['analisis'] ?? 0) };
    if (d['motivo'] === 'posicion_abierta' || d['motivo'] === 'sin_corridas') return { ok: true, borrado: false, motivo: d['motivo'] };
    return { ok: false, error: `Respuesta inesperada de la base de datos al borrar las corridas de ${ticker}` };
  } catch (e) {
    return { ok: false, error: `Error inesperado al borrar las corridas de ${ticker}: ${e instanceof Error ? e.message : 'desconocido'}` };
  }
}
