// v151: distintivo «SIN RECOMPRAS» de Trades abiertos. Con TP1, TP2 y TP3 llenos (los tres con un monto mayor que 0) ya no hay más recompras (PCP y PMP).
// Función pura: acepta número, texto o null/undefined, como llegan de `trades`.
const aNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

export function tresTpLlenos(t: { take_profit_1?: unknown; take_profit_2?: unknown; take_profit_3?: unknown }): boolean {
  return [t.take_profit_1, t.take_profit_2, t.take_profit_3].every(v => { const n = aNum(v); return n !== null && n > 0; });
}

/** true si hay que mostrar el distintivo: portafolio PCP o PMP (por código o por plazo corto/mediano) y los tres TP llenos. */
export function mostrarSinRecompras(t: { take_profit_1?: unknown; take_profit_2?: unknown; take_profit_3?: unknown }, portafolio: string | null | undefined): boolean {
  const p = (portafolio ?? '').trim().toUpperCase();
  const aplica = /(^|[^A-Z])(PCP|PMP)([^A-Z]|$)/.test(p) || p.includes('CORTO') || p.includes('MEDIANO');
  return aplica && tresTpLlenos(t);
}
