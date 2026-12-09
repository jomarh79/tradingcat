// v154: icono junto al ticker en Trades abiertos según la decisión de la última corrida de la Oficina.
export type IconoDecision = 'candado' | 'check_verde' | 'check_amarillo' | 'triangulo' | 'tacha';

export function iconoDeDecision(decision: string | null | undefined): IconoDecision | null {
  switch ((decision ?? '').trim().toUpperCase()) {
    case 'COMPRAR': case 'RECOMPRAR': return 'check_verde';
    case 'MANTENER': return 'check_amarillo';
    case 'MANTENER_BAJO_VIGILANCIA': return 'triangulo';
    case 'NO_COMPRAR': case 'NO_RECOMPRAR': return 'candado';
    case 'VENDER': case 'REDUCIR': return 'tacha';
    default: return null; // ESPERAR, VIGILAR, NO_EVALUABLE, BLOQUEADO: sin icono
  }
}

/** Filas de oficina_corridas_historial (cualquier orden) → ticker → icono de la corrida más reciente que tenga icono. */
export function iconosPorTicker(filas: { ticker: string | null; decision: string | null; iniciada_at: string | null }[]): Record<string, IconoDecision> {
  const orden = [...filas].sort((a, b) => String(b.iniciada_at ?? '').localeCompare(String(a.iniciada_at ?? '')));
  const out: Record<string, IconoDecision> = {};
  for (const f of orden) {
    const t = (f.ticker ?? '').toUpperCase();
    if (!t || out[t]) continue;
    const i = iconoDeDecision(f.decision);
    if (i) out[t] = i;
  }
  return out;
}
