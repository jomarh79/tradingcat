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

export interface IconoCorrida { icono: IconoDecision; corrida_id: string | null; decision: string; iniciada_at: string | null }

/** Filas de oficina_corridas_historial (cualquier orden) → ticker → icono de la corrida más reciente que tenga icono (con su corrida_id para abrir el resultado). */
export function iconosPorTicker(filas: { ticker: string | null; decision: string | null; iniciada_at: string | null; corrida_id?: string | null; portafolio_codigo?: string | null; tipo_evaluacion?: string | null }[]): Record<string, IconoCorrida> {
  const orden = [...filas].sort((a, b) => String(b.iniciada_at ?? '').localeCompare(String(a.iniciada_at ?? '')));
  const out: Record<string, IconoCorrida> = {};
  for (const f of orden) {
    const t = (f.ticker ?? '').toUpperCase();
    if (!t || out[t]) continue;
    // Corridas de ETF / semilla / spin off (o de aportes y revisiones de ETF) no cuentan: esos portafolios no llevan icono.
    if (portafolioSinIconos(f.portafolio_codigo) || ['aporte_periodico', 'revision_anual_etf', 'retiro_quinquenal'].includes(f.tipo_evaluacion ?? '')) continue;
    const i = iconoDeDecision(f.decision);
    if (i) out[t] = { icono: i, corrida_id: f.corrida_id ?? null, decision: String(f.decision), iniciada_at: f.iniciada_at };
  }
  return out;
}

/** Portafolios sin corridas (ETF, semilla, spin off): en Trades abiertos no llevan ningún icono. */
export function portafolioSinIconos(nombre: string | null | undefined): boolean {
  const p = (nombre ?? '').toLowerCase();
  return /etf|semilla|spin/.test(p);
}
