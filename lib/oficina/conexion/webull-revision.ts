// v139: completa los datos de la revisión semestral PMP-11 con Webull (balance y flujo de caja anual) SOLO donde Finnhub no trae el dato de ese año.
// Nunca pisa un dato que ya exista y nunca rellena con cero: si Webull no trae el campo, se avisa con los nombres que sí llegaron.
import type { ItemDato } from '../agentes-ia/validar-fundamental';
import { MONEDA_PRECIO, monedaDeFila, unaFilaPorAnio } from './moneda-anual';

export const RUTA_WEBULL_BALANCE = '/api/webull/balance-sheet';
export const RUTA_WEBULL_FLUJO = '/api/webull/cash-flow';
const FUENTE = 'Webull Fundamentals API';

const esObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const aNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : null;
};

/** Primer nombre de la lista que exista en la fila (sin distinguir mayúsculas, guiones bajos ni espacios) y traiga un número. */
function campo(e: Record<string, unknown>, nombres: readonly string[]): number | null {
  const claves = new Map(Object.keys(e).map(k => [k.toLowerCase().replace(/[^a-z0-9]/g, ''), k]));
  for (const n of nombres) {
    const k = claves.get(n.toLowerCase().replace(/[^a-z0-9]/g, ''));
    if (k !== undefined) { const v = aNum(e[k]); if (v !== null) return v; }
  }
  return null;
}

const ACTIVOS = ['total_assets', 'totalAssets', 'assets'];
const DEUDA_LP = ['long_term_debt', 'longTermDebt', 'long_term_debt_noncurrent', 'non_current_debt', 'lt_debt', 'total_long_term_debt'];
const DEUDA_CORRIENTE = ['short_term_debt', 'shortTermDebt', 'current_debt', 'current_portion_long_term_debt', 'current_portion_of_long_term_debt', 'short_term_borrowings', 'st_debt'];

export interface FilaBalanceWebull { fiscalYear: number; endDate: string; currency: string; totalAssets: number | null; longTermDebt: number | null; currentDebt: number | null }

/** Una fila cruda de Webull → columnas que usa la revisión. null si no trae año fiscal. Ignora filas que no son anuales (fiscal_period distinto de 0). */
export function filaBalanceDeWebull(x: unknown): FilaBalanceWebull | null {
  if (!esObj(x)) return null;
  const fy = aNum(x['fiscal_year'] ?? x['fiscalYear']);
  if (fy === null) return null;
  const per = aNum(x['fiscal_period'] ?? x['fiscalPeriod']);
  if (per !== null && per !== 0) return null;
  return {
    fiscalYear: fy, endDate: typeof (x['end_date'] ?? x['endDate']) === 'string' ? String(x['end_date'] ?? x['endDate']) : '', currency: typeof x['currency'] === 'string' ? x['currency'] : MONEDA_PRECIO,
    totalAssets: campo(x, ACTIVOS), longTermDebt: campo(x, DEUDA_LP), currentDebt: campo(x, DEUDA_CORRIENTE),
  };
}

function anuales(json: unknown): Record<string, unknown>[] {
  return esObj(json) && json['success'] === true && Array.isArray(json['annual']) ? json['annual'].filter(esObj) : [];
}

export interface ResultadoWebullRevision { items: ItemDato[]; avisos: string[] }

/** `existentes` = items que ya salieron de Webull (estado de resultados) y de Finnhub; solo se agregan los campos+año que falten. */
export function itemsRevisionDesdeWebull(balance: unknown, flujo: unknown, existentes: readonly ItemDato[]): ResultadoWebullRevision {
  const items: ItemDato[] = [];
  const avisos: string[] = [];
  const ya = new Set(existentes.map(i => i.campo));
  const poner = (campoNombre: string, fy: number, valor: number | null, fecha: string) => {
    const nombre = `${campoNombre}_fy${fy}`;
    if (valor === null || ya.has(nombre)) return;
    ya.add(nombre);
    items.push({ id: nombre, campo: nombre, valor, unidad: 'USD', fuente: FUENTE, fecha_dato: fecha });
  };

  // flujo de caja libre anual (operativo + inversión en activos fijos, ya calculado por /api/webull/cash-flow)
  // v172 (caso NVO): una fila por año, la de USD si existe y si no la de la moneda del reporte (DKK, EUR…); la revisión solo compara signos y porcentajes del mismo año/empresa, no cambia con la moneda.
  const fl = unaFilaPorAnio(anuales(flujo).filter((f): f is Record<string, unknown> & { fiscalYear: number } => aNum(f['fiscalYear']) !== null) as (Record<string, unknown> & { fiscalYear: number })[]);
  let nuevosFcf = 0;
  for (const f of fl) {
    const fy = aNum(f['fiscalYear']); const fcf = aNum(f['fcf']);
    if (fy === null) continue;
    const antes = items.length;
    poner('flujo_caja_libre', fy, fcf, typeof f['endDate'] === 'string' ? f['endDate'].slice(0, 10) : '');
    nuevosFcf += items.length - antes;
  }
  if (nuevosFcf > 0) avisos.push(`Flujo de caja libre: ${nuevosFcf} año(s) completados con Webull (Finnhub no los traía)`);

  // balance
  const ba = unaFilaPorAnio(anuales(balance).filter((f): f is Record<string, unknown> & { fiscalYear: number } => aNum(f['fiscalYear']) !== null) as (Record<string, unknown> & { fiscalYear: number })[]);
  let nuevosBal = 0;
  for (const f of ba) {
    const fy = aNum(f['fiscalYear']);
    if (fy === null) continue;
    const fecha = typeof f['endDate'] === 'string' ? f['endDate'].slice(0, 10) : '';
    const antes = items.length;
    poner('activos_totales', fy, aNum(f['totalAssets']), fecha);
    poner('deuda_largo_plazo', fy, aNum(f['longTermDebt']), fecha);
    poner('deuda_corriente', fy, aNum(f['currentDebt']), fecha);
    nuevosBal += items.length - antes;
  }
  if (nuevosBal > 0) avisos.push(`Balance: ${nuevosBal} dato(s) completados con Webull (Finnhub no los traía)`);
  if (esObj(balance) && balance['success'] === true && ba.length > 0 && ba.every(f => aNum(f['totalAssets']) === null && aNum(f['longTermDebt']) === null && aNum(f['currentDebt']) === null)) {
    const campos = Array.isArray(balance['campos']) ? (balance['campos'] as unknown[]).filter((c): c is string => typeof c === 'string').slice(0, 40).join(', ') : '';
    avisos.push(`Webull balance: llegaron filas pero ningún campo de activos o deuda se reconoció (campos recibidos: ${campos || 'ninguno'})`);
  }
  return { items, avisos };
}
