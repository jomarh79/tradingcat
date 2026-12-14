// v174: texto corto del rendimiento anualizado junto al icono (Trades abiertos y Watchlist), según el portafolio de la última corrida.
// PCP: solo precio · PMP: precio y precio + dividendos · PLP: un solo porcentaje, precio + dividendos. Todo informativo (el mínimo de 10% sigue siendo del precio).
export interface ChipRendimiento { texto: string; titulo: string; verde: boolean }

const f1 = (v: number) => (Math.round(v * 10) / 10).toString();

export function chipRendimiento(portafolio: string | null | undefined, gananciaPct: number | null | undefined, dividendoPct: number | null | undefined, minimo = 10): ChipRendimiento | null {
  const p = (portafolio ?? '').toUpperCase();
  const g = gananciaPct ?? null;
  const d = dividendoPct ?? null;
  if (g === null) return null;
  if (p === 'PCP') return { texto: `${f1(g)}%`, titulo: `Rendimiento anualizado proyectado a 3 años (solo precio): ${f1(g)}%`, verde: g >= minimo };
  if (p === 'PMP') {
    if (d === null) return { texto: `${f1(g)}%`, titulo: `Rendimiento anualizado proyectado a 3 años (solo precio): ${f1(g)}%. Sin dato de dividendos.`, verde: g >= minimo };
    return { texto: `${f1(g)}% · ${f1(g + d)}% c/div`, titulo: `Solo precio: ${f1(g)}% al año. Con dividendos de los últimos 12 meses (${f1(d)}%): ${f1(g + d)}% al año. El mínimo de ${minimo}% se mide con el precio.`, verde: g >= minimo };
  }
  if (p === 'PLP') {
    if (d === null) return { texto: `${f1(g)}% sin div.`, titulo: `Rendimiento anualizado proyectado a 3 años (solo precio): ${f1(g)}%. Sin dato de dividendos.`, verde: false };
    return { texto: `${f1(g + d)}% c/div`, titulo: `Precio (${f1(g)}%) + dividendos de los últimos 12 meses (${f1(d)}%) = ${f1(g + d)}% al año. Solo informativo.`, verde: false };
  }
  return null;
}
