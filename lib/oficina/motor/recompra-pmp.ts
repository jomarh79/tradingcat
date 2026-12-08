// Recompra de PMP (v0.87, decisión de Jaime 25-nov): 10 USD cada vez que el cierre toca el stop O hay una señal de recompra (RSI sobrevendido, Koncorde bajo cero,
// banda inferior de Mogalef, nivel pasado). Tope: un activo no puede pasar del 10% del portafolio (activos comprados + efectivo). Código determinista, sin IA.
import { dec, menorQue } from './decimal';

export const MONTO_RECOMPRA_PMP = '10';
/** v0.88: PLP recompra 5 USD (PLP-03) con el mismo disparo (stop O señal) y sin tope de monto ni de número de recompras. */
export const MONTO_RECOMPRA_PLP = '5';
export const TOPE_ACTIVO_PMP_PCT = 10;
const FACTOR = BigInt('100000000');

/** Texto decimal (hasta 2 decimales, truncado) de un valor en la escala interna de `dec`. Solo para mostrar. */
function texto(n: bigint): string {
  const neg = n < BigInt(0);
  const a = neg ? -n : n;
  const centavos = (a % FACTOR) / BigInt(1000000);
  return `${neg ? '-' : ''}${a / FACTOR}.${centavos.toString().padStart(2, '0')}`;
}

export interface LimiteActivoPMP {
  /** Valor invertido hoy en el activo, valor del portafolio (activos + efectivo), tope (10%) y lo que quedaría invertido tras la recompra. USD, 2 decimales. */
  posicion_actual: string;
  portafolio_total: string;
  tope: string;
  posicion_despues: string;
  excede: boolean;
}

/** `posicion_actual` y `otras_posiciones` son lo invertido (neto de ventas) en cada activo abierto del portafolio; `efectivo` el efectivo disponible. */
export function limiteActivoPMP(e: { posicion_actual: string; otras_posiciones: readonly string[]; efectivo: string; monto: string }): LimiteActivoPMP {
  const actual = dec(e.posicion_actual);
  let total = actual + dec(e.efectivo);
  for (const o of e.otras_posiciones) total += dec(o);
  const tope = (total * BigInt(TOPE_ACTIVO_PMP_PCT)) / BigInt(100);
  const despues = actual + dec(e.monto);
  return { posicion_actual: texto(actual), portafolio_total: texto(total), tope: texto(tope), posicion_despues: texto(despues), excede: despues > tope };
}

export interface EntradaRecompraPMP {
  /** Cierre de la última vela cerrada y stop de `trades` (null = sin stop). */
  precio_actual: string;
  stop: string | null;
  /** Detonante recompra_pmp del Técnico (al menos una señal cumplida) y sus señales; null = el Técnico no pudo evaluarlas. */
  senal_confirmada: boolean | null;
  senales_cumplidas: readonly string[];
  /** Monto de la recompra (por omisión el de PMP). */
  monto?: string;
}
export interface ResultadoRecompraPMP {
  monto: string;
  por_stop: boolean;
  por_senal: boolean;
  /** Stop O señal. */
  disparada: boolean;
  precio_actual: string;
  stop: string | null;
  senales_cumplidas: string[];
  /** Lo que no se pudo evaluar (nunca se supone false). */
  faltantes: string[];
}

export function evaluarRecompraPMP(e: EntradaRecompraPMP): ResultadoRecompraPMP {
  const faltantes: string[] = [];
  const por_stop = e.stop !== null && e.stop !== '' && !menorQue(e.stop, e.precio_actual);   // cierre en o bajo el stop
  if (e.senal_confirmada === null) faltantes.push('recompra_pmp: el Técnico no pudo evaluar las señales de recompra; solo cuenta el stop');
  const por_senal = e.senal_confirmada === true;
  return { monto: e.monto ?? MONTO_RECOMPRA_PMP, por_stop, por_senal, disparada: por_stop || por_senal, precio_actual: e.precio_actual, stop: e.stop ?? null, senales_cumplidas: [...e.senales_cumplidas], faltantes };
}

/** v0.135 (decisión de Jaime, 4-dic): una recompra de PMP solo se permite si el trade va en PÉRDIDA (el cierre está bajo el costo promedio de lo que queda, con las recompras)
 *  o si, aun con ganancia, ya hubo ventas parciales con ganancia (ganancia realizada del trade > 0, como en NVDA). Sin ventas parciales con ganancia y sin pérdida no se recompra.
 *  `null` = no se pudo medir (nunca se supone); la Valuación y demás reglas siguen aplicando aparte. */
/** v0.149: marca manual de Jaime: TP1, TP2 y TP3 del trade con el MISMO monto (los tres llenos, positivos e iguales) = posición en MANTENER_BAJO_VIGILANCIA; detiene las recompras. */
export function marcaVigilanciaTp(tp: readonly [string | null, string | null, string | null]): boolean {
  if (tp.some(x => x === null)) return false;
  const [a, b, c] = tp.map(x => dec(x as string)) as [bigint, bigint, bigint];
  return a > BigInt(0) && a === b && b === c;
}

export interface CondicionRecompraPMP {
  /** v0.149: true si TP1=TP2=TP3 (marca de vigilancia): no se recompra. */
  vigilancia_tp?: boolean;
  en_perdida: boolean | null;
  venta_parcial_con_ganancia: boolean | null;
  /** true = se permite recomprar; false = no; null = no evaluable. */
  permitida: boolean | null;
  detalle: string;
}

export function condicionRecompraPMP(e: { cantidad: string | null; invertido: string | null; cierre: string | null; ganancia_realizada: string | null; tp?: readonly [string | null, string | null, string | null] }): CondicionRecompraPMP {
  let en_perdida: boolean | null = null;
  let valorTxt = '';
  if (e.cantidad !== null && e.invertido !== null && e.cierre !== null) {
    const cant = dec(e.cantidad), inv = dec(e.invertido), cierre = dec(e.cierre);
    if (cant > BigInt(0) && inv > BigInt(0) && cierre > BigInt(0)) {
      const valor = (cant * cierre) / FACTOR;
      en_perdida = valor < inv;
      valorTxt = `valor actual ${texto(valor)} USD frente a lo invertido ${texto(inv)} USD`;
    }
  }
  const realizada = e.ganancia_realizada === null ? null : dec(e.ganancia_realizada);
  const venta_parcial_con_ganancia = realizada === null ? null : realizada > BigInt(0);
  let permitida: boolean | null;
  if (en_perdida === true || venta_parcial_con_ganancia === true) permitida = true;
  else if (en_perdida === false && venta_parcial_con_ganancia === false) permitida = false;
  else permitida = null;
  const partes = [
    en_perdida === null ? 'no se pudo medir si el trade va en pérdida' : en_perdida ? `el trade va en pérdida (${valorTxt})` : `el trade no va en pérdida (${valorTxt})`,
    venta_parcial_con_ganancia === null ? 'no se pudo leer la ganancia realizada' : venta_parcial_con_ganancia ? `ya hay ventas parciales con ganancia (${texto(realizada as bigint)} USD realizados)` : 'no hay ventas parciales con ganancia',
  ];
  const vigilancia_tp = e.tp !== undefined && marcaVigilanciaTp(e.tp);
  return { vigilancia_tp, en_perdida, venta_parcial_con_ganancia, permitida, detalle: partes.join('; ') };
}
