// v154: icono junto al ticker en Trades abiertos según la decisión de la última corrida de la Oficina.
export type IconoDecision = 'candado' | 'check_verde' | 'check_amarillo' | 'triangulo' | 'tacha' | 'interrogacion';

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

export interface IconoCorrida { icono: IconoDecision; corrida_id: string | null; decision: string; iniciada_at: string | null; /** v173 (Watchlist): qué falta o qué bloquea, en pocas palabras. */ etiqueta?: string | null; /** v174: rendimiento anualizado de la última corrida (según el portafolio). */ rendimiento?: { texto: string; titulo: string; verde: boolean } | null }

/** Filas de oficina_corridas_historial (cualquier orden) → ticker → icono de la corrida más reciente que tenga icono (con su corrida_id para abrir el resultado). */
export type ModoIconos = 'abiertos' | 'watchlist';

/** Watchlist (v164): COMPRAR ✔ verde · ESPERAR y VIGILAR ✔ amarillo · NO_COMPRAR y BLOQUEADO ✗ roja · NO_EVALUABLE ? gris. */
export function iconoWatchlist(decision: string | null | undefined): IconoDecision | null {
  switch ((decision ?? '').trim().toUpperCase()) {
    case 'COMPRAR': return 'check_verde';
    case 'ESPERAR': case 'VIGILAR': return 'check_amarillo';
    case 'NO_COMPRAR': case 'BLOQUEADO': return 'tacha';
    case 'NO_EVALUABLE': return 'interrogacion';
    default: return null;
  }
}

export function iconosPorTicker(filas: { ticker: string | null; decision: string | null; iniciada_at: string | null; corrida_id?: string | null; portafolio_codigo?: string | null; tipo_evaluacion?: string | null }[], modo: ModoIconos = 'abiertos'): Record<string, IconoCorrida> {
  const orden = [...filas].sort((a, b) => String(b.iniciada_at ?? '').localeCompare(String(a.iniciada_at ?? '')));
  const out: Record<string, IconoCorrida> = {};
  const visto = new Set<string>();
  for (const f of orden) {
    const t = (f.ticker ?? '').toUpperCase();
    if (!t || visto.has(t)) continue;
    // Corridas de ETF / semilla / spin off (o de aportes y revisiones de ETF) no cuentan: esos portafolios no llevan icono.
    if (portafolioSinIconos(f.portafolio_codigo) || ['aporte_periodico', 'revision_anual_etf', 'retiro_quinquenal'].includes(f.tipo_evaluacion ?? '')) continue;
    const i = modo === 'watchlist' ? iconoWatchlist(f.decision) : iconoDeDecision(f.decision);
    // v162: manda la corrida MÁS RECIENTE. Si su decisión no lleva icono (ESPERAR, NO_EVALUABLE...) el ticker queda sin icono, para no mostrar una decisión vieja (caso GS).
    // Única excepción: una recompra que dice ESPERAR no cambia el estado de la posición, así que se sigue con la corrida anterior.
    if (!i) { if (f.tipo_evaluacion === 'recompra') continue; visto.add(t); continue; }
    visto.add(t);
    out[t] = { icono: i, corrida_id: f.corrida_id ?? null, decision: String(f.decision), iniciada_at: f.iniciada_at };
  }
  return out;
}

/** Portafolios sin corridas (ETF, semilla, spin off): en Trades abiertos no llevan ningún icono. */
export function portafolioSinIconos(nombre: string | null | undefined): boolean {
  const p = (nombre ?? '').toLowerCase();
  return /etf|semilla|spin/.test(p);
}
