// v0.120 (decisión de Jaime, 1-dic): al quitar un ticker de la watchlist se borran sus corridas y análisis de la Oficina (el historial crece sin parar).
// NO se borra nada si el ticker tiene una posición abierta (oficina_v_posiciones). El expediente (ficha y tesis aprobadas) NO se toca.
// La BD puede negar el borrado por permisos sin devolver error (RLS filtra en silencio): por eso se vuelve a contar y, si quedan corridas, se informa.

export interface ConsultaBorrable extends PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> {
  eq(columna: string, valor: string): ConsultaBorrable;
  in(columna: string, valores: string[]): ConsultaBorrable;
  select(columnas: string): ConsultaBorrable;
}
export interface ClienteBorrado {
  from(tabla: string): {
    select(columnas: string): ConsultaBorrable;
    delete(): ConsultaBorrable;
  };
}

export type ResultadoBorrado =
  | { ok: true; borrado: true; corridas: number; analisis: number }
  | { ok: true; borrado: false; motivo: 'posicion_abierta' | 'sin_corridas' }
  | { ok: false; error: string };

const esObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const esUuid = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(x);

export async function borrarCorridasDeTicker(cliente: ClienteBorrado, tickerEntrada: unknown): Promise<ResultadoBorrado> {
  if (typeof tickerEntrada !== 'string' || !/^[A-Za-z0-9.-]{1,12}$/.test(tickerEntrada.trim())) return { ok: false, error: 'Ticker inválido' };
  const ticker = tickerEntrada.trim().toUpperCase();
  try {
    // 1) posición abierta en cualquier portafolio: no se borra nada
    const pos = await cliente.from('oficina_v_posiciones').select('ticker').eq('ticker', ticker);
    if (pos.error) return { ok: false, error: `No se pudo comprobar si ${ticker} tiene una posición abierta; no se borró nada (${pos.error.message})` };
    if ((pos.data ?? []).length > 0) return { ok: true, borrado: false, motivo: 'posicion_abierta' };

    // 2) corridas del ticker y los análisis que citan
    const hist = await cliente.from('oficina_corridas_historial').select('id,resultados_agentes,auditoria_analisis_id,director_analisis_id').eq('ticker', ticker);
    if (hist.error) return { ok: false, error: `No se pudieron leer las corridas de ${ticker} (${hist.error.message})` };
    const filas = (hist.data ?? []).filter(esObj);
    if (filas.length === 0) return { ok: true, borrado: false, motivo: 'sin_corridas' };
    const ids = new Set<string>();
    for (const f of filas) {
      for (const k of ['auditoria_analisis_id', 'director_analisis_id']) if (esUuid(f[k])) ids.add(f[k] as string);
      if (Array.isArray(f['resultados_agentes'])) for (const r of f['resultados_agentes']) if (esObj(r) && esUuid(r['analisis_id'])) ids.add(r['analisis_id'] as string);
    }

    // 3) primero las corridas (citan a los análisis) y luego los análisis
    const dh = await cliente.from('oficina_corridas_historial').delete().eq('ticker', ticker);
    if (dh.error) return { ok: false, error: `No se pudieron borrar las corridas de ${ticker} (${dh.error.message})` };
    const quedan = await cliente.from('oficina_corridas_historial').select('id').eq('ticker', ticker);
    if (quedan.error || (quedan.data ?? []).length > 0) return { ok: false, error: `La base de datos no permitió borrar las corridas de ${ticker} (permisos o regla de la tabla); no se borró nada más` };
    let analisis = 0;
    if (ids.size > 0) {
      const lista = [...ids];
      const da = await cliente.from('oficina_analisis').delete().in('id', lista);
      if (da.error) return { ok: false, error: `Las corridas de ${ticker} se borraron, pero no los análisis (${da.error.message})` };
      const rest = await cliente.from('oficina_analisis').select('id').in('id', lista);
      analisis = lista.length - (rest.error ? lista.length : (rest.data ?? []).length);
    }
    return { ok: true, borrado: true, corridas: filas.length, analisis };
  } catch (e) {
    return { ok: false, error: `Error inesperado al borrar las corridas de ${ticker}: ${e instanceof Error ? e.message : 'desconocido'}` };
  }
}
