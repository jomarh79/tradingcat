// v165 (decisión de Jaime, 9-dic): color de la fecha de apertura en Trades abiertos según la antigüedad de una posición en PÉRDIDA.
// Con ganancia (o en cero) no cambia. PCP: hasta 6 meses = gris (igual), >6 meses a 1 año = blanco, >1 año a 1.5 años = amarillo, >1.5 años = rojo.
// PMP: hasta 1 año = gris, >1 a 2 años = blanco, >2 a 3 años = amarillo, >3 años = rojo. «+1 día» = cada tramo termina en la fecha exacta (día incluido) y el siguiente empieza el día después.
export const COLOR_FECHA_NORMAL = '#555';
export const COLOR_FECHA_BLANCO = '#ffffff';
export const COLOR_FECHA_AMARILLO = '#eab308';
export const COLOR_FECHA_ROJO = '#ef4444';

const LIMITES_MESES: Record<'PCP' | 'PMP', [number, number, number]> = { PCP: [6, 12, 18], PMP: [12, 24, 36] };

/** PCP o PMP según el nombre del portafolio (acepta «PCP», «Corto plazo», «PMP», «Mediano plazo»…); null si es otro. */
export function tipoPortafolioFecha(nombre: string | null | undefined): 'PCP' | 'PMP' | null {
  const p = (nombre ?? '').toUpperCase();
  if (/(^|[^A-Z])PCP([^A-Z]|$)/.test(p) || p.includes('CORTO')) return 'PCP';
  if (/(^|[^A-Z])PMP([^A-Z]|$)/.test(p) || p.includes('MEDIANO')) return 'PMP';
  return null;
}

const sumarMeses = (d: Date, m: number): Date => {
  const r = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + m, 1));
  const ultimo = new Date(Date.UTC(r.getUTCFullYear(), r.getUTCMonth() + 1, 0)).getUTCDate();
  r.setUTCDate(Math.min(d.getUTCDate(), ultimo));
  return r;
};

export function colorFechaApertura(openDate: unknown, pnl: number, portafolio: string | null | undefined, hoy: Date = new Date()): string {
  const tipo = tipoPortafolioFecha(portafolio);
  if (tipo === null || !(pnl < 0)) return COLOR_FECHA_NORMAL;
  const dia = String(openDate ?? '').split('T')[0] ?? '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dia);
  if (!m) return COLOR_FECHA_NORMAL;
  const apertura = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  const hoyUtc = new Date(Date.UTC(hoy.getFullYear(), hoy.getMonth(), hoy.getDate()));
  const [a, b, c] = LIMITES_MESES[tipo];
  if (hoyUtc <= sumarMeses(apertura, a)) return COLOR_FECHA_NORMAL;
  if (hoyUtc <= sumarMeses(apertura, b)) return COLOR_FECHA_BLANCO;
  if (hoyUtc <= sumarMeses(apertura, c)) return COLOR_FECHA_AMARILLO;
  return COLOR_FECHA_ROJO;
}
