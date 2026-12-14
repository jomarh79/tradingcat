// v174 (decisión de Jaime, 13-dic): rendimiento por dividendo de los últimos 12 meses = pagos de los últimos 365 días ÷ cierre actual. Se suma a la apreciación anualizada
// para mostrar el rendimiento total en PMP (los dos números) y PLP (solo el total). Es solo informativo: el mínimo de 10% sigue midiéndose con el precio.
// Código puro y determinista; si no hay datos no se inventa nada.
export interface DividendoAnual {
  estado: 'ok' | 'sin_dividendos' | 'sin_datos';
  /** Suma de los pagos de los últimos 365 días ÷ cierre × 100. */
  pct: number | null;
  suma_12m: number | null;
  pagos_12m: number;
  precio: number | null;
  fecha: string | null;
}

export function calcularDividendoAnual(e: { dividendos: readonly { date: string; amount: number }[] | null; precio: number | null; ahora: string }): DividendoAnual {
  const vacio = (estado: DividendoAnual['estado'], extra: Partial<DividendoAnual> = {}): DividendoAnual => ({ estado, pct: null, suma_12m: null, pagos_12m: 0, precio: e.precio, fecha: null, ...extra });
  const ahoraMs = Date.parse(e.ahora);
  if (e.dividendos === null || Number.isNaN(ahoraMs)) return vacio('sin_datos');
  if (e.precio === null || !(e.precio > 0)) return vacio('sin_datos');
  const desde = ahoraMs - 365 * 86_400_000;
  const pagos = e.dividendos
    .map(d => ({ ms: Date.parse(`${String(d.date).split('T')[0]!.split(' ')[0]!}T00:00:00Z`), monto: Number(d.amount) }))
    .filter(d => Number.isFinite(d.ms) && Number.isFinite(d.monto) && d.monto > 0 && d.ms > desde && d.ms <= ahoraMs);
  if (pagos.length === 0) return vacio('sin_dividendos', { suma_12m: 0, pct: 0 });
  const suma = pagos.reduce((a, p) => a + p.monto, 0);
  return { estado: 'ok', pct: (suma / e.precio) * 100, suma_12m: suma, pagos_12m: pagos.length, precio: e.precio, fecha: e.ahora.split('T')[0] ?? null };
}
