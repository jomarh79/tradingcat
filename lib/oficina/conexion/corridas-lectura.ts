// Lectura de corridas para la pantalla /oficina (SOLO LECTURA: no inserta, no actualiza, no borra, no opera).
// Cliente inyectado (sesión del usuario; el RLS aplica). Devuelve datos ya recortados y con forma estable para la pantalla.

import { esUuid } from '../orquestador/persistencia';

/** Lo mínimo de supabase-js que usa este módulo (encadenado: select → filtros → order → limit, y se espera con await). */
export interface ClienteLectura {
  from(tabla: string): any; // eslint-disable-line @typescript-eslint/no-explicit-any
}

export const LIMITE_LISTA_DEFECTO = 50;
export const LIMITE_LISTA_MAXIMO = 100;
const MAX_TEXTOS_POR_AGENTE = 8;
const MAX_LARGO_TEXTO = 400;

const COLUMNAS_LISTA =
  'id,corrida_id,version,ticker,portafolio_codigo,tipo_evaluacion,decision,estado_final,director_estado,auditoria_veredicto,iniciada_at,finalizada_at,motivos';

export interface CorridaResumen {
  id: string;
  corrida_id: string;
  version: number;
  ticker: string | null;
  portafolio_codigo: string | null;
  tipo_evaluacion: string | null;
  decision: string | null;
  estado_final: string;
  director_estado: string;
  auditoria_veredicto: string | null;
  iniciada_at: string;
  finalizada_at: string | null;
  motivos_total: number;
}

export interface ReglaAuditor { codigo: string; resultado: string; detalle: string }
export interface Motivo { codigo: string; detalle: string }
export interface AgenteDetalle {
  agente: string;
  estado: string;
  reintentos: number | null;
  error: string | null;
  veredicto: string | null;
  puntaje: number | null;
  confianza: string | number | null;
  textos: string[];
  negativos: string[];
}
export interface PlanSalidaPmp {
  total_salidas: number | null;
  hechas: number | null;
  siguiente: number | null;
  nivel_siguiente: string | null;
  precio_actual: string | null;
  confirmaciones_minimas: number | null;
  motivo: string | null;
  confirmaciones_nuevas: string[];
  faltantes: string[];
  exigida: { decision: string; porcentaje: number | null; detalle: string } | null;
}
/** v0.65: resultado de la salida de PCP guardado en referencias.salida_pcp. */
export interface PlanSalidaPcp {
  compras: number | null;
  /** v0.85: etapa PCP (take profit con valor). */
  etapas: number | null;
  costo_promedio: string | null;
  precio_actual: string | null;
  primera_salida_realizada: boolean;
  motivo: string | null;
  nivel_alcanzado: string | null;
  niveles: Array<{ nivel: string | null; cumplido: boolean }>;
  stop: string | null;
  zona_recompra: boolean;
  recompras_restantes: number | null;
  senal_salida: boolean;
  /** v169: había señal de salida solo por un nivel, pero la posición no va en ganancia: no se vende. */
  senal_nivel_ignorada: boolean;
  senal_nivel_recompra: boolean;
  senales_salida: string[];
  faltantes: string[];
  exigida: { decision: string; porcentaje: number | null; detalle: string } | null;
}
/** v0.90: disparo de la recompra de PMP (10 USD) o PLP (5 USD) guardado en referencias.recompra_pmp / recompra_plp. */
export interface RecompraDetalle {
  portafolio: 'PMP' | 'PLP';
  monto: string | null;
  disparada: boolean;
  por_stop: boolean;
  por_senal: boolean;
  precio_actual: string | null;
  stop: string | null;
  senales_cumplidas: string[];
  faltantes: string[];
  /** v136: regla de recompra de PMP (en pérdida o con venta parcial con ganancia); null si la corrida no la guardó. */
  condicion: { permitida: boolean | null; en_perdida: boolean | null; venta_parcial_con_ganancia: boolean | null; vigilancia_tp: boolean; detalle: string } | null;
}
/** v0.92: comparación con los competidores (referencias.comparacion_pares), tal como la calculó el código. */
export interface ComparacionParesDetalle {
  principal: string;
  tickers: string[];
  paises: Record<string, { codigo: string | null; nombre: string | null; nivel: string | null; motivo: string | null }>;
  metricas: Array<{ id: string; etiqueta: string; unidad: string; mejor: string; valores: Record<string, number | null>; fuentes: Record<string, string | null>; mejor_ticker: string | null; en_ranking: boolean }>;
  puntajes: Array<{ ticker: string; puntaje: number | null; metricas_con_dato: number }>;
  sugerencia: { ticker: string; metricas_mejores: number; metricas_comparables: number; texto: string } | null;
  avisos: string[];
}
export interface RiesgoPaisDetalle { codigo: string | null; nombre: string | null; nivel: string | null; motivo: string | null }
export function riesgoPaisDe(ref: Record<string, unknown>): RiesgoPaisDetalle | null {
  const x = ref['riesgo_pais'];
  return esObj(x) ? { codigo: txt(x['codigo']), nombre: txt(x['nombre']), nivel: txt(x['nivel']), motivo: txt(x['motivo']) } : null;
}
/** v0.99: filtro de calidad guardado en referencias.calidad_empresa (tamaño, historial, flujo de caja libre consistente, crecimiento autofinanciado). Solo lectura. */
export interface ReglaCalidadDetalle { estado: string | null; texto: string | null }
export interface CalidadEmpresaDetalle {
  tamano: string | null; capitalizacion_millones: number | null; historial_anios: number | null;
  tamano_regla: ReglaCalidadDetalle; historial_regla: ReglaCalidadDetalle; fcf_consistente: ReglaCalidadDetalle & { anios: { fy: string; valor: number }[]; positivos: number | null; ttm: number | null; metrica: 'fcf' | 'utilidad_neta' | 'flujo_operativo'; moneda: string }; autofinanciado: ReglaCalidadDetalle;
  fuente_flujo: string | null;
  avisos: string[];
}
export function calidadEmpresaDe(ref: Record<string, unknown>): CalidadEmpresaDetalle | null {
  const x = ref['calidad_empresa'];
  if (!esObj(x)) return null;
  const regla = (v: unknown): ReglaCalidadDetalle => esObj(v) ? { estado: txt(v['estado']), texto: txt(v['texto']) } : { estado: null, texto: null };
  const f = esObj(x['fcf_consistente']) ? x['fcf_consistente'] : {};
  const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    tamano: txt(x['tamano']), capitalizacion_millones: n(x['capitalizacion_millones']), historial_anios: n(x['historial_anios']),
    tamano_regla: regla(x['tamano_regla']), historial_regla: regla(x['historial_regla']),
    fcf_consistente: { ...regla(f), anios: arr(f['anios']).filter(esObj).map(a => ({ fy: txt(a['fy']) ?? '', valor: n(a['valor']) ?? 0 })), positivos: n(f['positivos']), ttm: n(f['ttm']), metrica: f['metrica'] === 'utilidad_neta' ? 'utilidad_neta' : f['metrica'] === 'flujo_operativo' ? 'flujo_operativo' : 'fcf', moneda: txt(f['moneda']) ?? 'USD' },
    autofinanciado: regla(x['autofinanciado']), fuente_flujo: txt(x['fuente_flujo']), avisos: arr(x['avisos']).map(textoCorto),
  };
}
/** v0.100: respuestas de la IA a las preguntas 1 y 2 (referencias.preguntas_negocio). Solo lectura. */
export interface PreguntasNegocioDetalle {
  como_gana_dinero: { estado: string | null; frases: string[]; texto: string | null };
  ventaja_competitiva: { estado: string | null; existe: string | null; cual: string | null; texto: string | null };
  modelo: string | null; avisos: string[];
}
export function preguntasNegocioDe(ref: Record<string, unknown>): PreguntasNegocioDetalle | null {
  const x = ref['preguntas_negocio'];
  if (!esObj(x)) return null;
  const g = esObj(x['como_gana_dinero']) ? x['como_gana_dinero'] : {};
  const v = esObj(x['ventaja_competitiva']) ? x['ventaja_competitiva'] : {};
  return {
    como_gana_dinero: { estado: txt(g['estado']), frases: arr(g['frases']).map(textoCorto), texto: txt(g['texto']) },
    ventaja_competitiva: { estado: txt(v['estado']), existe: txt(v['existe']), cual: txt(v['cual']), texto: txt(v['texto']) },
    modelo: txt(x['modelo']), avisos: arr(x['avisos']).map(textoCorto),
  };
}
export interface FichaPropuestaDetalle {
  propuesta: Array<{ apartado: string; texto: string; fuente: string }>;
  no_propuestos: string[];
}
export interface CorridaDetalle {
  corrida: CorridaResumen & { ruta: string | null; disparador: string | null; snapshot_fecha_datos: string | null };
  agentes: AgenteDetalle[];
  director: AgenteDetalle | null;
  reglas_auditor: ReglaAuditor[];
  motivos: Motivo[];
  datos_faltantes: string[];
  avisos: string[];
  datos_vencidos: string[];
  /** Plan de salidas de PMP (posición abierta); null si la corrida no lo calculó. */
  salida_pmp: PlanSalidaPmp | null;
  /** v0.65: salida de PCP (posición abierta); null si la corrida no la calculó. */
  salida_pcp: PlanSalidaPcp | null;
  /** v0.90: recompra de PMP/PLP (stop O señal); null si la corrida no la calculó. */
  recompra: RecompraDetalle | null;
  /** v0.92: comparación con los competidores de la watchlist; null si la corrida no la calculó. */
  comparacion_pares: ComparacionParesDetalle | null;
  /** v0.96: riesgo país del ticker analizado (lista fija); null si no se pudo leer el país. */
  riesgo_pais: RiesgoPaisDetalle | null;
  entrada_pcp: EntradaPcp | null;
  salud_financiera: SaludFinancieraDetalle | null;
  /** v0.99: filtro de calidad de la empresa (PCP y PMP); null si la corrida no lo trae. */
  calidad_empresa: CalidadEmpresaDetalle | null;
  /** v0.100: preguntas 1 y 2 respondidas por la IA; null si la corrida no las trae. */
  preguntas_negocio: PreguntasNegocioDetalle | null;
  dividendo_pmp: DividendoPmpDetalle | null;
  /** Borrador de la ficha de PMP-09 calculado por la corrida (no está aprobado); null si la corrida no lo trae. */
  ficha_propuesta: FichaPropuestaDetalle | null;
  /** v0.63: valuación por código de la corrida (PMP, posición nueva); null si la corrida no la calculó. */
  valuacion: ValuacionDetalle | null;
  /** v174: dividendo de los últimos 12 meses (PMP y PLP); null si la corrida no lo trae. */
  dividendo_anual: DividendoAnualDetalle | null;
  /** v147: revisión semestral PMP-11 hecha en la corrida (PMP con posición); null si la corrida no la trae. */
  revision_pmp11: RevisionPmp11Detalle | null;
}

export type ResultadoLectura<T> = { ok: true; datos: T } | { ok: false; http: number; error: string };

const esObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const txt = (v: unknown): string | null => (typeof v === 'string' ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

/** Convierte un elemento libre (texto u objeto) en una línea corta legible. */
export function textoCorto(x: unknown): string {
  let s: string;
  if (typeof x === 'string') s = x;
  else if (esObj(x)) {
    const c = x['texto'] ?? x['descripcion'] ?? x['hallazgo'] ?? x['detalle'] ?? x['resumen'];
    s = typeof c === 'string' ? c : JSON.stringify(x);
  } else s = String(x);
  return s.length > MAX_LARGO_TEXTO ? `${s.slice(0, MAX_LARGO_TEXTO)}…` : s;
}

/** Solo letras, números, punto y guion; sin comodines de LIKE. */
export function limpiarTicker(v: unknown): string {
  return typeof v === 'string' ? v.toUpperCase().replace(/[^A-Z0-9.\-]/g, '').slice(0, 12) : '';
}

export function limiteSeguro(v: unknown): number {
  const n = typeof v === 'string' ? Number.parseInt(v, 10) : typeof v === 'number' ? v : NaN;
  if (!Number.isFinite(n) || n < 1) return LIMITE_LISTA_DEFECTO;
  return Math.min(Math.floor(n), LIMITE_LISTA_MAXIMO);
}

function resumenDe(f: Record<string, unknown>): CorridaResumen {
  return {
    id: String(f['id'] ?? ''), corrida_id: String(f['corrida_id'] ?? ''), version: typeof f['version'] === 'number' ? f['version'] : 1,
    ticker: txt(f['ticker']), portafolio_codigo: txt(f['portafolio_codigo']), tipo_evaluacion: txt(f['tipo_evaluacion']),
    decision: txt(f['decision']), estado_final: txt(f['estado_final']) ?? '', director_estado: txt(f['director_estado']) ?? '',
    auditoria_veredicto: txt(f['auditoria_veredicto']), iniciada_at: txt(f['iniciada_at']) ?? '', finalizada_at: txt(f['finalizada_at']),
    motivos_total: arr(f['motivos']).length,
  };
}

export async function listarCorridas(cliente: ClienteLectura, opc: { ticker?: unknown; limite?: unknown }): Promise<ResultadoLectura<CorridaResumen[]>> {
  const ticker = limpiarTicker(opc.ticker);
  let q = cliente.from('oficina_corridas_historial').select(COLUMNAS_LISTA);
  if (ticker !== '') q = q.ilike('ticker', `%${ticker}%`);
  const r = await q.order('iniciada_at', { ascending: false }).limit(limiteSeguro(opc.limite));
  if (r.error) return { ok: false, http: 500, error: 'No se pudieron leer las corridas' };
  const filas = arr(r.data).filter(esObj);
  return { ok: true, datos: filas.map(resumenDe) };
}

function agenteDe(reg: Record<string, unknown>, an: Record<string, unknown> | undefined): AgenteDetalle {
  const salida = an !== undefined && esObj(an['salida']) ? (an['salida'] as Record<string, unknown>) : {};
  const conf = an?.['confianza'];
  const puntaje = an?.['puntaje'];
  return {
    agente: txt(reg['agente']) ?? '',
    estado: txt(reg['estado']) ?? '',
    reintentos: typeof reg['reintentos'] === 'number' ? reg['reintentos'] : null,
    error: txt(reg['error']),
    veredicto: an !== undefined ? txt(an['veredicto']) : null,
    puntaje: typeof puntaje === 'number' ? puntaje : typeof puntaje === 'string' && puntaje !== '' && Number.isFinite(Number(puntaje)) ? Number(puntaje) : null,
    confianza: typeof conf === 'string' || typeof conf === 'number' ? conf : null,
    textos: arr(salida['hallazgos']).slice(0, MAX_TEXTOS_POR_AGENTE).map(textoCorto),
    negativos: arr(salida['negativos']).slice(0, MAX_TEXTOS_POR_AGENTE).map(textoCorto),
  };
}

const ORDEN_REGLA: Record<string, number> = { incumple: 0, no_evaluable: 1, cumple: 3 };

export function reglasDe(analisisAuditor: Record<string, unknown> | undefined): ReglaAuditor[] {
  if (analisisAuditor === undefined || !esObj(analisisAuditor['salida'])) return [];
  const reglas = arr((analisisAuditor['salida'] as Record<string, unknown>)['resultados_reglas']).filter(esObj).map(x => ({
    codigo: txt(x['codigo']) ?? '', resultado: txt(x['resultado']) ?? '', detalle: textoCorto(x['detalle'] ?? ''),
  }));
  return reglas.sort((a, b) => (ORDEN_REGLA[a.resultado] ?? 2) - (ORDEN_REGLA[b.resultado] ?? 2) || a.codigo.localeCompare(b.codigo));
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function planSalidaDe(ref: Record<string, unknown>): PlanSalidaPmp | null {
  const x = ref['salida_pmp'];
  if (!esObj(x)) return null;
  const e = x['exigida'];
  return {
    total_salidas: num(x['total_salidas']), hechas: num(x['hechas']), siguiente: num(x['siguiente']), nivel_siguiente: txt(x['nivel_siguiente']), precio_actual: txt(x['precio_actual']), confirmaciones_minimas: num(x['confirmaciones_minimas']), motivo: txt(x['motivo']),
    confirmaciones_nuevas: arr(x['confirmaciones_nuevas']).map(textoCorto), faltantes: arr(x['faltantes']).map(textoCorto),
    exigida: esObj(e) ? { decision: txt(e['decision']) ?? '', porcentaje: num(e['porcentaje']), detalle: textoCorto(e['detalle'] ?? '') } : null,
  };
}

export function planSalidaPcpDe(ref: Record<string, unknown>): PlanSalidaPcp | null {
  const x = ref['salida_pcp'];
  if (!esObj(x)) return null;
  const e = x['exigida'];
  return {
    compras: num(x['compras']), etapas: num(x['etapas']), costo_promedio: txt(x['costo_promedio']), precio_actual: txt(x['precio_actual']),
    primera_salida_realizada: x['primera_salida_realizada'] === true, motivo: txt(x['motivo']), nivel_alcanzado: txt(x['nivel_alcanzado']),
    niveles: arr(x['niveles']).filter(esObj).map(n => ({ nivel: txt(n['nivel']), cumplido: n['cumplido'] === true })),
    stop: txt(x['stop']), zona_recompra: x['zona_recompra'] === true, recompras_restantes: num(x['recompras_restantes']),
    senal_salida: x['senal_salida'] === true, senal_nivel_ignorada: x['senal_nivel_ignorada'] === true, senal_nivel_recompra: x['senal_nivel_recompra'] === true, senales_salida: arr(x['senales_salida']).map(textoCorto), faltantes: arr(x['faltantes']).map(textoCorto),
    exigida: esObj(e) ? { decision: txt(e['decision']) ?? '', porcentaje: num(e['porcentaje']), detalle: textoCorto(e['detalle'] ?? '') } : null,
  };
}

export function recompraDe(ref: Record<string, unknown>): RecompraDetalle | null {
  const portafolio = esObj(ref['recompra_pmp']) ? 'PMP' : esObj(ref['recompra_plp']) ? 'PLP' : null;
  if (portafolio === null) return null;
  const x = ref[portafolio === 'PMP' ? 'recompra_pmp' : 'recompra_plp'] as Record<string, unknown>;
  return {
    portafolio, monto: txt(x['monto']), disparada: x['disparada'] === true, por_stop: x['por_stop'] === true, por_senal: x['por_senal'] === true,
    precio_actual: txt(x['precio_actual']), stop: txt(x['stop']), senales_cumplidas: arr(x['senales_cumplidas']).map(textoCorto), faltantes: arr(x['faltantes']).map(textoCorto),
    condicion: (() => {
      const c = ref['condicion_recompra_pmp'];
      if (!esObj(c)) return null;
      const b = (v: unknown): boolean | null => (typeof v === 'boolean' ? v : null);
      return { vigilancia_tp: c['vigilancia_tp'] === true, permitida: b(c['permitida']), en_perdida: b(c['en_perdida']), venta_parcial_con_ganancia: b(c['venta_parcial_con_ganancia']), detalle: textoCorto(c['detalle']) };
    })(),
  };
}

export function comparacionParesDe(ref: Record<string, unknown>): ComparacionParesDetalle | null {
  const x = ref['comparacion_pares'];
  if (!esObj(x)) return null;
  const sg = x['sugerencia'];
  return {
    paises: esObj(x['paises']) ? Object.fromEntries(Object.entries(x['paises']).map(([k, v]) => [k, esObj(v) ? { codigo: txt(v['codigo']), nombre: txt(v['nombre']), nivel: txt(v['nivel']), motivo: txt(v['motivo']) } : { codigo: null, nombre: null, nivel: null, motivo: null }])) : {},
    principal: txt(x['principal']) ?? '', tickers: arr(x['tickers']).map(t => txt(t) ?? '').filter(t => t !== ''),
    metricas: arr(x['metricas']).filter(esObj).map(m => ({
      id: txt(m['id']) ?? '', etiqueta: txt(m['etiqueta']) ?? '', unidad: txt(m['unidad']) ?? '', mejor: txt(m['mejor']) ?? '',
      valores: esObj(m['valores']) ? Object.fromEntries(Object.entries(m['valores']).map(([k, v]) => [k, typeof v === 'number' && Number.isFinite(v) ? v : null])) : {},
      fuentes: esObj(m['fuentes']) ? Object.fromEntries(Object.entries(m['fuentes']).map(([k, v]) => [k, typeof v === 'string' ? v : null])) : {},
      mejor_ticker: txt(m['mejor_ticker']), en_ranking: m['en_ranking'] !== false,
    })),
    puntajes: arr(x['puntajes']).filter(esObj).map(p => ({ ticker: txt(p['ticker']) ?? '', puntaje: num(p['puntaje']), metricas_con_dato: num(p['metricas_con_dato']) ?? 0 })),
    sugerencia: esObj(sg) ? { ticker: txt(sg['ticker']) ?? '', metricas_mejores: num(sg['metricas_mejores']) ?? 0, metricas_comparables: num(sg['metricas_comparables']) ?? 0, texto: textoCorto(sg['texto'] ?? '') } : null,
    avisos: arr(x['avisos']).map(textoCorto),
  };
}

export interface EntradaPcp { confirmada: boolean; senales_minimas: number | null; fuerza: string | null; no_evaluables: string[]; cumplidas: { id: string; detalle: string }[] }

/** v0.70: señales de entrada de PCP y su fuerza, guardadas en referencias.entrada_pcp. Solo lectura. */
export function entradaPcpDe(ref: Record<string, unknown>): EntradaPcp | null {
  const x = ref['entrada_pcp'];
  if (!esObj(x)) return null;
  return {
    confirmada: x['confirmada'] === true, senales_minimas: num(x['senales_minimas']), fuerza: txt(x['fuerza']),
    no_evaluables: arr(x['no_evaluables']).map(textoCorto),
    cumplidas: arr(x['cumplidas']).filter(esObj).map(c => ({ id: txt(c['id']) ?? '', detalle: textoCorto(c['detalle'] ?? '') })),
  };
}

export interface SaludFinancieraDetalle {
  resumen: string | null; texto: string | null; financiera: boolean; industria: string | null
  ganancias: { estado: string | null; ttm: number | null; anual: number | null; fy: string | null }
  flujo_caja: { estado: string | null; ttm: number | null; anual: number | null; fy: string | null }
  avisos: string[]
}

/** v0.71: salud financiera (informativa) guardada en referencias.salud_financiera. Solo lectura. */
export function saludFinancieraDe(ref: Record<string, unknown>): SaludFinancieraDetalle | null {
  const x = ref['salud_financiera'];
  if (!esObj(x)) return null;
  const med = (v: unknown) => { const m = esObj(v) ? v : {}; return { estado: txt(m['estado']), ttm: num(m['ttm']), anual: num(m['anual']), fy: txt(m['fy']) }; };
  return { resumen: txt(x['resumen']), texto: txt(x['texto']), financiera: x['financiera'] === true, industria: txt(x['industria']), ganancias: med(x['ganancias']), flujo_caja: med(x['flujo_caja']), avisos: arr(x['avisos']).map(textoCorto) };
}

export interface DividendoPmpDetalle {
  estado: string | null; texto: string | null; rendimiento_actual: number | null; rendimiento_promedio: number | null; puntos: number | null
  anios_cubiertos: number | null; ultimo_dividendo: { fecha: string | null; monto: number | null } | null
}

/** v0.73: dividendo de PMP guardado en referencias.dividendo_pmp. Solo lectura. */
export function dividendoPmpDe(ref: Record<string, unknown>): DividendoPmpDetalle | null {
  const x = ref['dividendo_pmp'];
  if (!esObj(x)) return null;
  const u = x['ultimo_dividendo'];
  return {
    estado: txt(x['estado']), texto: txt(x['texto']), rendimiento_actual: num(x['rendimiento_actual']), rendimiento_promedio: num(x['rendimiento_promedio']),
    puntos: num(x['puntos']), anios_cubiertos: num(x['anios_cubiertos']), ultimo_dividendo: esObj(u) ? { fecha: txt(u['fecha']), monto: num(u['monto']) } : null,
  };
}

export interface DividendoAnualDetalle { estado: string; pct: number | null; suma_12m: number | null; pagos_12m: number; precio: number | null }
/** v174: dividendo de los últimos 12 meses (PMP y PLP) guardado en referencias.dividendo_anual. Solo lectura. */
export function dividendoAnualDe(ref: Record<string, unknown>): DividendoAnualDetalle | null {
  const x = ref['dividendo_anual'];
  if (!esObj(x)) return null;
  return { estado: txt(x['estado']) ?? 'sin_datos', pct: num(x['pct']), suma_12m: num(x['suma_12m']), pagos_12m: num(x['pagos_12m']) ?? 0, precio: num(x['precio']) };
}

export interface ValuacionDetalle {
  anios: number | null; pe_objetivo: number | null; origen_pe: string | null; eps: number | null; origen_eps: string | null;
  precio_objetivo: number | null; cierre: number | null; ganancia_total_pct: number | null; ganancia_anualizada_pct: number | null;
  fecha: string | null; motivo: string | null; avisos: string[];
  /** v0.72: P/E actual contra el promedio de 5 años (por_debajo = barata, por_encima = cara). */
  per: { per_actual: number | null; per_promedio: number | null; puntos: number | null; relacion: string | null; motivo: string | null } | null;
}

/** Valuación por código guardada en las referencias de la corrida (v0.63). Solo lectura; lo que falte queda en null. */
export interface RevisionPmp11Detalle {
  resultado: string; motivos: string[]; anios: number | null; anualizado_pct: number | null; minimo_pct: number;
  deterioros: number; sin_datos: number; criterios: { codigo: string; estado: string; detalle: string }[]; avisos: string[];
}
export function revisionPmp11De(ref: Record<string, unknown>): RevisionPmp11Detalle | null {
  const x = ref['revision_pmp11'];
  if (!esObj(x)) return null;
  const f = esObj(x['fundamentales']) ? x['fundamentales'] : {};
  const n = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  return {
    resultado: txt(x['resultado']) ?? 'no_evaluable', motivos: arr(x['motivos']).map(textoCorto), anios: n(x['anios']), anualizado_pct: n(x['anualizado_pct']), minimo_pct: n(x['minimo_pct']) ?? 10,
    deterioros: n(f['deterioros']) ?? 0, sin_datos: n(f['sin_datos']) ?? 0,
    criterios: arr(f['criterios']).filter(esObj).map(c => ({ codigo: txt(c['codigo']) ?? '', estado: txt(c['estado']) ?? '', detalle: textoCorto(c['detalle']) })),
    avisos: arr(x['avisos']).map(textoCorto),
  };
}

export function valuacionDe(ref: Record<string, unknown>): ValuacionDetalle | null {
  const x = esObj(ref['valuacion_modelo']) ? ref['valuacion_modelo'] : ref['valuacion_informativa'];
  if (!esObj(x)) return null;
  const m = esObj(x['modelo']) ? (x['modelo'] as Record<string, unknown>) : {};
  return {
    anios: num(m['anios']), pe_objetivo: num(m['pe_objetivo']), origen_pe: txt(m['origen_pe']), eps: num(m['eps']), origen_eps: txt(m['origen_eps']),
    precio_objetivo: num(m['precio_objetivo']), cierre: num(x['cierre']), ganancia_total_pct: num(m['ganancia_total_pct']), ganancia_anualizada_pct: num(m['ganancia_anualizada_pct']),
    fecha: txt(x['fecha']), motivo: txt(m['motivo']), avisos: arr(x['avisos']).map(textoCorto),
    per: esObj(m['per']) ? { per_actual: num((m['per'] as Record<string, unknown>)['per_actual']), per_promedio: num((m['per'] as Record<string, unknown>)['per_promedio']), puntos: num((m['per'] as Record<string, unknown>)['puntos']), relacion: txt((m['per'] as Record<string, unknown>)['relacion']), motivo: txt((m['per'] as Record<string, unknown>)['motivo']) } : null,
  };
}

export function fichaPropuestaDe(ref: Record<string, unknown>): FichaPropuestaDetalle | null {
  const x = ref['ficha_propuesta'];
  if (!esObj(x)) return null;
  const p = esObj(x['propuesta']) ? (x['propuesta'] as Record<string, unknown>) : {};
  const propuesta = Object.entries(p).filter(([, v]) => esObj(v)).map(([apartado, v]) => {
    const o = v as Record<string, unknown>;
    return { apartado, texto: textoCorto(o['texto'] ?? ''), fuente: textoCorto(o['fuente'] ?? '') };
  });
  return { propuesta, no_propuestos: arr(x['no_propuestos']).map(textoCorto) };
}

export async function detalleCorrida(cliente: ClienteLectura, corrida_id: unknown): Promise<ResultadoLectura<CorridaDetalle>> {
  if (!esUuid(corrida_id)) return { ok: false, http: 400, error: 'Identificador de corrida inválido' };
  const rc = await cliente.from('oficina_corridas_historial').select('*').eq('corrida_id', corrida_id).order('version', { ascending: false }).limit(1);
  if (rc.error) return { ok: false, http: 500, error: 'No se pudo leer la corrida' };
  const fila = arr(rc.data).filter(esObj)[0];
  if (fila === undefined) return { ok: false, http: 404, error: 'Corrida no encontrada' };

  const registros = arr(fila['resultados_agentes']).filter(esObj);
  const ids = new Set<string>();
  for (const x of registros) if (esUuid(x['analisis_id'])) ids.add(x['analisis_id'] as string);
  for (const k of ['auditoria_analisis_id', 'director_analisis_id']) if (esUuid(fila[k])) ids.add(fila[k] as string);

  const porId = new Map<string, Record<string, unknown>>();
  if (ids.size > 0) {
    const ra = await cliente.from('oficina_analisis').select('id,agente,veredicto,puntaje,confianza,salida').in('id', [...ids]);
    if (ra.error) return { ok: false, http: 500, error: 'No se pudieron leer los análisis de la corrida' };
    for (const a of arr(ra.data).filter(esObj)) porId.set(String(a['id']), a);
  }
  const analisisDe = (id: unknown): Record<string, unknown> | undefined => (typeof id === 'string' ? porId.get(id) : undefined);

  const agentes = registros.map(x => agenteDe(x, analisisDe(x['analisis_id'])));
  const dAn = analisisDe(fila['director_analisis_id']);
  const director = dAn !== undefined
    ? { ...agenteDe({ agente: 'director', estado: txt(fila['director_estado']) ?? '' }, dAn), textos: [] as string[], negativos: [] as string[] }
    : null;
  const ref = esObj(fila['referencias']) ? (fila['referencias'] as Record<string, unknown>) : {};
  const motivos = arr(fila['motivos']).filter(esObj).map(m => ({ codigo: txt(m['codigo']) ?? '', detalle: textoCorto(m['detalle'] ?? '') }));

  return {
    ok: true,
    datos: {
      corrida: { ...resumenDe(fila), ruta: txt(fila['ruta']), disparador: txt(fila['disparador']), snapshot_fecha_datos: txt(fila['snapshot_fecha_datos']) },
      agentes, director,
      reglas_auditor: reglasDe(analisisDe(fila['auditoria_analisis_id'])),
      motivos,
      datos_faltantes: arr(ref['datos_faltantes']).map(textoCorto),
      avisos: arr(ref['avisos']).map(textoCorto),
      datos_vencidos: arr(fila['datos_vencidos']).map(textoCorto),
      salida_pmp: planSalidaDe(ref),
      salida_pcp: planSalidaPcpDe(ref),
      recompra: recompraDe(ref),
      comparacion_pares: comparacionParesDe(ref),
      riesgo_pais: riesgoPaisDe(ref),
      entrada_pcp: entradaPcpDe(ref),
      salud_financiera: saludFinancieraDe(ref),
      calidad_empresa: calidadEmpresaDe(ref),
      preguntas_negocio: preguntasNegocioDe(ref),
      dividendo_pmp: dividendoPmpDe(ref),
      ficha_propuesta: fichaPropuestaDe(ref),
      valuacion: valuacionDe(ref),
      dividendo_anual: dividendoAnualDe(ref),
      revision_pmp11: revisionPmp11De(ref),
    },
  };
}
