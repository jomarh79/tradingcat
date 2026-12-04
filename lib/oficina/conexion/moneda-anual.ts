// Webull puede devolver DOS filas por año fiscal para empresas que reportan en otra moneda (ASML: una en EUR y otra convertida a USD), en orden variable.
// El precio de la acción cotiza en USD, así que cualquier ratio o comparación debe usar la fila en USD; mezclar monedas daría ratios falsos.
export const MONEDA_PRECIO = 'USD';

export function monedaDeFila(e: { currency?: unknown }): string {
  return typeof e.currency === 'string' && e.currency.trim() !== '' ? e.currency.trim().toUpperCase() : MONEDA_PRECIO;
}

/** Una fila por fiscalYear: si hay varias, la de USD; si ninguna es USD, la primera (se conserva el comportamiento anterior). Respeta el orden de aparición. */
export function unaFilaPorAnio<T extends { fiscalYear: number; currency?: unknown }>(filas: readonly T[]): T[] {
  const elegida = new Map<number, T>();
  for (const f of filas) {
    const previa = elegida.get(f.fiscalYear);
    if (previa === undefined || (monedaDeFila(previa) !== MONEDA_PRECIO && monedaDeFila(f) === MONEDA_PRECIO)) elegida.set(f.fiscalYear, f);
  }
  const vistos = new Set<number>();
  const salida: T[] = [];
  for (const f of filas) {
    if (vistos.has(f.fiscalYear)) continue;
    vistos.add(f.fiscalYear);
    salida.push(elegida.get(f.fiscalYear)!);
  }
  return salida;
}
