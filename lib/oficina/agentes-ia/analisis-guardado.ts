// Análisis del Fundamental y el Director con datos reales Y guardado: expediente → análisis en `oficina_analisis` → corrida en `oficina_corridas_historial`.
// Orden (nada se escribe antes de tener los datos): (1) validar el cuerpo, (2) traer datos del servidor (Webull y Finnhub), (3) armar y validar el sobre,
// (4) leer portafolio y posición (solo lectura), (5) recuperar o crear el expediente y leer si ya tiene tesis vigente, (6) correr el flujo del Orquestador
// con los puertos de IA (cada análisis validado se guarda al producirse), (7) registrar la corrida y sus ejecuciones con `oficina_registrar_corrida`.
// Solo analiza y registra: no opera, no escribe en TradingCat, no cambia reglas ni tesis. Cliente inyectado (sesión del usuario, RLS activo).
//
// [PROPUESTA] Privacidad (capa gratuita de Gemini): mientras DIRECTOR_VE_DATOS_PRIVADOS sea false, el Director NO recibe el resultado del Auditor ni los
// ids de reglas ni el tipo de evaluación real (`posicion_abierta` delata que hay posición): recibe `nueva_posicion` y `auditoria: null`. El Motor y el
// registro de la corrida sí usan los valores reales. La salida guardada del Director lleva una anotación del código que lo deja escrito.
// El Técnico de IA corre solo si la matriz de agentes lo pide para el portafolio y el tipo (PMP: en `abrir` es requerido; con posición abierta es opcional y no se pide),
// y `analisis_completo` solo lo exige cuando se ejecutó. Valuación y Riesgo y Capital no existen todavía: la corrida de un portafolio que los exige queda incompleta y así se registra.
// Límite conocido: el análisis y la corrida son escrituras distintas; si el registro de la corrida falla, los análisis ya guardados quedan sin corrida
// (la respuesta lo dice: `persistencia.estado` distinto de `guardada`).
import {
  AGENTE_FUNDAMENTAL, AGENTE_TECNICO, CLAVE_ANOTACIONES_CODIGO, COLUMNAS_TESIS_EXPEDIENTE, DIRECTOR_VE_DATOS_PRIVADOS, DISPARADOR_ANALISIS_GUARDADO, MERCADO_PRUEBA,
  PORTAFOLIO_PRUEBA_POR_OMISION, TABLA_EXPEDIENTES_TESIS, CONTRATO_ENTRADA, TIPO_EVALUACION_ABIERTA, TIPO_EVALUACION_NUEVA, TIPO_EVALUACION_RECOMPRA,
} from './constantes';
import { validarCuerpoAnalisis } from './analisis-real';
import { velasDiariasCerradas } from '../conexion/velas-cerradas';
import { clasificarTesisPropuesta, fundamentalMarcaCambio, hayTesisVigente } from './clasificar-tesis';
import { leer, obtenerDatosFundamental } from './datos-reales';
import { FINNHUB_CABECERA_CLAVE, FINNHUB_URL_BASE } from './constantes';
import { obtenerCotizacionVivo } from '../conexion/cotizacion-vivo';
import { respuestaNegocioReutilizable, responderPreguntasNegocio } from './preguntas-negocio';
import { evaluarCalidadEmpresa } from '../conexion/calidad-empresa';
import { avisoRiesgoPais, paisEfectivo, riesgoDePais } from '../conexion/riesgo-pais';
import { obtenerComparacionPares } from '../conexion/comparacion-pares';
import type { ComparacionPares } from '../conexion/comparacion-pares';
import { calcularCondicionRecompraPmp } from '../conexion/condicion-recompra-pmp';
import { calcularLimitePosicionPmp } from '../conexion/limite-posicion-pmp';
import { obtenerVelas } from './datos-velas';
import { reunirDatosFicha } from './datos-ficha';
import { esIndustriaFinanciera, evaluarSaludFinanciera } from '../conexion/salud-financiera';
import { evaluarDividendoPmp } from '../conexion/dividendo-pmp';
import { calcularDividendoAnual } from '../conexion/dividendo-anual';
import { obtenerDividendos } from './datos-dividendos';
import type { DepsDatosReales } from './datos-reales';
import { guardarAnalisisIa } from './persistencia-ia';
import type { TrazabilidadIa } from './persistencia-ia';
import { construirSobreFundamental } from './prueba-fundamental';
import type { DepsPrueba, ResultadoPrueba } from './prueba-fundamental';
import { crearPuertoAnalista, crearPuertoDirector } from './puertos-ia';
import { calcularRiesgoCapital, salidaComoAnalista } from './riesgo-capital';
import { calcularValuacionCorrida, salidaValuacionComoAnalista, veredictoValuacion } from '../conexion/valuacion-corrida';
import type { ValuacionCorrida } from '../conexion/valuacion-corrida';
import { revisionPmp11DeCorrida } from '../conexion/revision-pmp-bd';
import type { RevisionPmp11Corrida } from '../conexion/revision-pmp-bd';
import { textoDeTesisVigente } from '../conexion/tesis-aprobacion';
import type { ResultadoRiesgoCapital } from './riesgo-capital';
import { esObjeto } from './utilidades';
import { COLUMNAS_EJECUCIONES, COLUMNAS_POSICIONES, TABLA_EJECUCIONES, TABLA_POSICIONES } from '../conexion/hechos-bd';
import type { FilaEjecucion } from '../conexion/hechos-bd';
import { COLUMNAS_WATCHLIST, TABLA_WATCHLIST, interpretarWatchlist } from '../conexion/watchlist-datos';
import { COLUMNAS_TRADE_SALIDA, TABLA_TRADES, construirDatosSalidaPmp, stopDe } from '../conexion/salida-pmp-bd';
import type { DatosSalidaPmp } from '../conexion/salida-pmp-bd';
import { COLUMNAS_TRADE_SALIDA_PCP, construirDatosSalidaPcp } from '../conexion/salida-pcp-bd';
import type { DatosSalidaPcp } from '../conexion/salida-pcp-bd';
import { obtenerOCrearExpediente } from '../conexion/expediente-bd';
import { ejecutarCorridaConAuditoria, resolverPortfolioId } from '../conexion/flujo-auditoria';
import type { ClienteOficina } from '../conexion/flujo-auditoria';
import { COLUMNAS_PARAMETROS, TABLA_PARAMETROS } from '../conexion/datos-aporte-etf';
import { almacenSupabase, persistirResultado } from '../orquestador/persistencia';
import type { ClienteSupabaseMinimo } from '../orquestador/persistencia';
import { ZONA_OFICINA, fechaEnZona } from '../orquestador/calendario';
import type { ContextoDirector, DatosCongelados, Puertos, RespuestaAgente, ResultadoCorrida } from '../orquestador/corrida';
import type { FilaParametro } from '../orquestador/parametros';
import type { PortafolioCodigo } from '../motor/tipos';

export type ClienteGuardado = ClienteOficina & ClienteSupabaseMinimo;
type Fila = Record<string, unknown>;

async function leerFilas(cliente: ClienteOficina, tabla: string, columnas: string, filtros: [string, string][]): Promise<{ filas: Fila[] } | { error: string }> {
  try {
    let q = cliente.from(tabla).select(columnas);
    for (const [c, v] of filtros) q = q.eq(c, v);
    const r = await q;
    if (r.error) return { error: `${tabla}: ${r.error.message}` };
    if (!Array.isArray(r.data)) return { error: `${tabla}: la consulta no devolvió filas` };
    return { filas: r.data as Fila[] };
  } catch (e) {
    return { error: `${tabla}: ${e instanceof Error ? e.message : String(e)}` };
  }
}

/** Resumen corto de la respuesta de un agente (sin la salida completa: esa ya quedó guardada). */
function resumenAgente(r: RespuestaAgente | undefined, extra: Record<string, unknown> = {}): Record<string, unknown> {
  if (r === undefined) return { estado: 'no_ejecutado', ...extra };
  const s = esObjeto(r.salida) ? r.salida : {};
  return {
    estado: r.estado,
    ...(r.error !== undefined ? { error: r.error } : {}), ...(r.analisis_id !== undefined ? { analisis_id: r.analisis_id } : {}),
    ...(r.veredicto !== undefined ? { veredicto: r.veredicto } : {}), ...(r.proveedor !== undefined ? { proveedor: r.proveedor } : {}), ...(r.modelo !== undefined ? { modelo: r.modelo } : {}),
    ...(r.tokens_in !== undefined ? { tokens_in: r.tokens_in } : {}), ...(r.tokens_out !== undefined ? { tokens_out: r.tokens_out } : {}),
    ...(s['puntaje'] !== undefined ? { puntaje: s['puntaje'] } : {}), ...(s['confianza'] !== undefined ? { confianza: s['confianza'] } : {}),
    ...(s['nivel_confianza'] !== undefined ? { nivel_confianza: s['nivel_confianza'] } : {}), ...extra,
  };
}

/** Resumen del cálculo de código del Técnico (sin las series ni el snapshot completo: eso ya quedó en la corrida). */
function resumenTecnicoCodigo(c: ResultadoCorrida): Record<string, unknown> {
  if (c.resultado !== 'corrida' || c.tecnico === null) return { calculo_codigo: { estado: 'no_calculado' } };
  const t = c.tecnico;
  return { calculo_codigo: { estado: t.estado, fecha_evaluacion: t.fecha_evaluacion, ultima_vela_diaria: t.referencias.tecnico.ultima_vela_diaria, ultima_vela_semanal: t.referencias.tecnico.ultima_vela_semanal, descartes: t.descartes, motivos: t.motivos } };
}

/** Lo único que el Director recibe mientras se use la capa gratuita: sin resultado del Auditor, sin ids de reglas, sin contexto y con el tipo neutro (el real delata si hay posición). */
export function sanearContextoDirector(ctx: ContextoDirector): ContextoDirector {
  if (DIRECTOR_VE_DATOS_PRIVADOS) return ctx;
  return { ...ctx, auditoria: null, contexto: null, reglas_versiones_ids: [], tipo_evaluacion: TIPO_EVALUACION_NUEVA };
}

export async function ejecutarAnalisisGuardado(cliente: ClienteGuardado, deps: DepsPrueba, datosDeps: DepsDatosReales, body: unknown): Promise<ResultadoPrueba> {
  const bad = (http: number, error: string, extra: Record<string, unknown> = {}): ResultadoPrueba => ({ http, cuerpo: { ok: false, error, guardado: false, ...extra } });
  const v = validarCuerpoAnalisis(body);
  if (!v.ok) return bad(400, v.error);
  if (!v.cuerpo.guardar) return bad(400, 'esta función solo guarda: falta guardar true');
  if (v.cuerpo.con_director === false) return bad(400, 'con guardar el Director siempre se ejecuta: con_director no puede ser false');
  const ticker = v.cuerpo.ticker;
  const portafolio = (v.cuerpo.portafolio ?? PORTAFOLIO_PRUEBA_POR_OMISION) as PortafolioCodigo;

  // (2) datos reales: sin escribir nada
  const d = await obtenerDatosFundamental(datosDeps, ticker);
  if (!d.ok) return bad(d.http, d.error);
  const { fuentes, ...resto } = d.datos;
  // velas del Técnico (chart-data): si fallan NO se aborta; el Técnico queda sin calcular y se declara (no se rellena)
  const velas = await obtenerVelas(datosDeps, ticker);
  const avisos_velas = velas.ok ? velas.avisos : [velas.error];
  // v0.40: dividendos, fundamentales e índices de referencia para el borrador de la ficha de PMP (si algo falla, la ficha lo declara; no bloquea)
  // v0.71: salud financiera (ganancias y flujo de caja libre) informativa en PCP y obligatoria en PMP (la aplica el Motor); con los mismos datos ya leídos
  // v0.79: industria (Finnhub profile2) para tratar a las financieras (el flujo de caja libre no cuenta). Si no se lee, rige la regla general y se avisa.
  let industria: string | null = null;
  let aviso_industria: string | null = null;
  let pais_codigo: unknown = null;
  let perfil_finnhub: unknown = null;
  // v0.107: PLP también responde las 4 preguntas, pero solo para evaluar su venta (no en recompras)
  const quiereCalidad = portafolio === 'PCP' || portafolio === 'PMP' || (portafolio === 'PLP' && v.cuerpo.evaluacion !== 'recompra');
  if (quiereCalidad) {
    const pf = await leer(datosDeps, `${FINNHUB_URL_BASE}/stock/profile2?symbol=${encodeURIComponent(ticker)}`, { Accept: 'application/json', [FINNHUB_CABECERA_CLAVE]: datosDeps.finnhub_key });
    const ind = pf.ok && typeof pf.json === 'object' && pf.json !== null ? (pf.json as Record<string, unknown>)['finnhubIndustry'] : undefined;
    perfil_finnhub = pf.ok ? pf.json : null;
    pais_codigo = pf.ok && typeof pf.json === 'object' && pf.json !== null ? (pf.json as Record<string, unknown>)['country'] : null;
    if (typeof ind === 'string' && ind.trim() !== '') industria = ind.trim();
    else aviso_industria = `no se pudo leer el sector de la empresa (${pf.ok ? 'sin industria' : pf.motivo}); se aplica la regla general de flujo de caja libre`;
  }
  // v0.102: Webull primero para el flujo de caja anual (hasta 10 años) y el perfil de la empresa (descripción del negocio). Si fallan, Finnhub / lo que ya había.
  const cabeceraWebull = { Accept: 'application/json', Authorization: datosDeps.authorization };
  let webull_cash_flow: unknown = null;
  let webull_perfil: unknown = null;
  const avisos_webull: string[] = [];
  if (quiereCalidad) {
    const [cfw, pfw] = await Promise.all([
      leer(datosDeps, `${datosDeps.origen}/api/webull/cash-flow?symbol=${encodeURIComponent(ticker)}`, cabeceraWebull),
      leer(datosDeps, `${datosDeps.origen}/api/webull/company-profile?symbol=${encodeURIComponent(ticker)}`, cabeceraWebull),
    ]);
    if (cfw.ok && typeof cfw.json === 'object' && cfw.json !== null && (cfw.json as Record<string, unknown>)['success'] === true) webull_cash_flow = cfw.json;
    else avisos_webull.push(`flujo de caja de Webull no disponible (${cfw.ok ? 'respuesta sin success' : cfw.motivo}); se usa Finnhub`);
    if (pfw.ok && typeof pfw.json === 'object' && pfw.json !== null && (pfw.json as Record<string, unknown>)['success'] === true) webull_perfil = pfw.json;
  }
  const salud_financiera = portafolio === 'PCP' || portafolio === 'PMP' ? evaluarSaludFinanciera({ ...resto, webull_cash_flow }, { obligatoria: portafolio === 'PMP', industria }) : undefined;
  // v0.99: filtro de calidad (tamaño, historial en bolsa, flujo de caja libre consistente, crecimiento autofinanciado) en PCP y PMP
  const historial_velas_anios = velas.ok && velas.velas.diarias.length > 1 ? (velas.velas.diarias[velas.velas.diarias.length - 1]!.time - velas.velas.diarias[0]!.time) / (365.25 * 86400) : null;
  const calidad_empresa_base = quiereCalidad
    ? evaluarCalidadEmpresa({ income_statement: (resto as Record<string, unknown>)['income_statement'], ticker, industrias_webull: Array.isArray((webull_perfil as Record<string, unknown> | null)?.['industries']) ? ((webull_perfil as Record<string, unknown>)['industries'] as unknown[]).filter((x): x is string => typeof x === 'string') : [], perfil: perfil_finnhub, finnhub_reportado: (resto as Record<string, unknown>)['finnhub_reportado'], webull_cash_flow, fcf_ttm: salud_financiera?.flujo_caja.ttm ?? null, industria, historial_velas_anios: Number.isFinite(historial_velas_anios) ? historial_velas_anios : null, ahora: deps.ahora() })
    : undefined;
  const calidad_empresa = calidad_empresa_base === undefined ? undefined : { ...calidad_empresa_base, avisos: [...avisos_webull, ...calidad_empresa_base.avisos] };
  const ficha_datos = portafolio === 'PMP' ? await reunirDatosFicha(datosDeps, ticker, resto) : undefined;
  // v0.73: dividendo de PMP (paga / lado verde o rojo de «Dividendo vs precio» contra el promedio de 5 años); con los dividendos y las velas diarias ya leídos
  const dividendo_pmp = portafolio === 'PMP'
    ? evaluarDividendoPmp({ dividendos: ficha_datos?.dividendos ?? null, cierres: velas.ok ? velas.velas.diarias.map(c => ({ time: c.time, close: c.close })) : null, ahora: deps.ahora() })
    : undefined;

  // (3) sobre del Fundamental
  const run_id = deps.nuevoId();
  const snapshot_id = deps.nuevoId();
  const ahora = deps.ahora();
  const armado = construirSobreFundamental({ ...resto, ticker }, ticker, { run_id, snapshot_id, generado_en: ahora });
  if (!armado.ok) return bad(armado.http, armado.error);

  // (4) portafolio y posición (solo lectura). Sin confirmarlos no se crea nada ni se llama a ningún modelo.
  const falla = (etapa: string, problemas: string[]): ResultadoPrueba => bad(422, 'no se pudo preparar el guardado: no se llamó a ningún modelo ni se escribió nada', { etapa, problemas });
  const pf = await resolverPortfolioId(cliente, portafolio);
  if (!pf.ok) return falla('portafolio', pf.problemas);
  const pos = await leerFilas(cliente, TABLA_POSICIONES, COLUMNAS_POSICIONES, [['portfolio_id', pf.portfolio_id], ['ticker', ticker]]);
  if ('error' in pos) return falla('posicion', [pos.error]);
  if (pos.filas.length > 1) return falla('posicion', [`${TABLA_POSICIONES}: hay ${pos.filas.length} posiciones abiertas de ${ticker} en ${portafolio} (ambiguo)`]);
  const posicion_existe = pos.filas.length === 1;
  // v0.80: recompra de una posición PCP abierta (la pide el botón cuando el precio está en la zona de recompra). Sin posición no hay nada que recomprar.
  const es_recompra = v.cuerpo.evaluacion === 'recompra';
  if (es_recompra && !posicion_existe) return falla('recompra', [`no hay una posición abierta de ${ticker} en ${portafolio}: no hay nada que recomprar`]);
  const tipo_evaluacion = es_recompra ? TIPO_EVALUACION_RECOMPRA : posicion_existe ? TIPO_EVALUACION_ABIERTA : TIPO_EVALUACION_NUEVA;
  // v0.31: plan de salidas de PMP (solo lectura). Con una posición PMP abierta, un dato ilegible o inválido NO se rellena: no se llama a ningún modelo.
  let salida_pmp: DatosSalidaPmp | undefined;
  if (portafolio === 'PMP' && posicion_existe) {
    const trade_id = pos.filas[0]?.['trade_id'];
    if (typeof trade_id !== 'string' || trade_id === '') return falla('salida_pmp', [`${ticker}: la posición no trae trade_id`]);
    const tr = await leerFilas(cliente, TABLA_TRADES, COLUMNAS_TRADE_SALIDA, [['id', trade_id]]);
    if ('error' in tr) return falla('salida_pmp', [tr.error]);
    if (tr.filas.length !== 1) return falla('salida_pmp', [`${TABLA_TRADES}: se esperaba 1 trade y hay ${tr.filas.length}`]);
    const ej = await leerFilas(cliente, TABLA_EJECUCIONES, COLUMNAS_EJECUCIONES, [['trade_id', trade_id]]);
    if ('error' in ej) return falla('salida_pmp', [ej.error]);
    const c = construirDatosSalidaPmp(tr.filas[0], ej.filas as unknown as FilaEjecucion[], velas.ok ? velas.velas : null, ticker, velas.ok ? velas.velas.fuente : '');
    if (!c.ok) return falla('salida_pmp', c.problemas);
    salida_pmp = c.datos;
  }
  // v0.88: PLP con posición abierta: stop del trade para la recompra de 5 USD (stop O señal). Sin stop legible no se supone: solo cuentan las señales.
  let recompra_plp: { stop: string | null } | undefined;
  if (portafolio === 'PLP' && posicion_existe) {
    const tid = pos.filas[0]?.['trade_id'];
    const trp = typeof tid === 'string' && tid !== '' ? await leerFilas(cliente, TABLA_TRADES, 'id,stop_loss', [['id', tid]]) : null;
    recompra_plp = { stop: trp !== null && !('error' in trp) && trp.filas.length === 1 ? stopDe(trp.filas[0]?.['stop_loss']) : null };
  }
  // v0.35: lo que llenaste en la watchlist (rol, negocio = Notas, competidores, portafolios). Es un dato auxiliar: si no se puede leer (por ejemplo
  // aún no existen las columnas) la corrida sigue y lo declara como aviso; no se rellena nada.
  const wl = await leerFilas(cliente, TABLA_WATCHLIST, COLUMNAS_WATCHLIST, [['ticker', ticker]]);
  const watchlist = 'error' in wl
    ? { datos: null, avisos: [`${wl.error}; no se usan rol, negocio ni competidores de la watchlist`] }
    : interpretarWatchlist(wl.filas, ticker, portafolio);
  // v0.114 (decisión de Jaime, 1-dic): con el trade ya abierto no se pregunta por negocio ni competidores (el negocio lo contesta la pregunta 1): no sale el aviso de «no está en la watchlist».
  if (posicion_existe) watchlist.avisos = watchlist.avisos.filter(a => !/no está en la watchlist/.test(a));
  // v0.100: preguntas 1 (cómo gana dinero) y 2 (ventaja competitiva) de PCP y PMP, respondidas por la IA con el perfil de la empresa. Solo advierte; nunca bloquea.
  // Si la IA falla queda «sin datos» con un aviso.
  let preguntas_negocio: (() => Promise<Awaited<ReturnType<typeof responderPreguntasNegocio>>>) | undefined;
  // v0.134 (Jaime, 4-dic): en la recompra de PCP/PMP también se muestran las preguntas 1 y 2 (informativas; con la caché de 30 días casi no cuestan). PLP no las pide en recompras.
  if (portafolio === 'PCP' || portafolio === 'PMP' || (portafolio === 'PLP' && posicion_existe && !es_recompra)) {
    const perfilObj = typeof perfil_finnhub === 'object' && perfil_finnhub !== null ? (perfil_finnhub as Record<string, unknown>) : {};
    const ttmObj = (() => { const inc = (resto as Record<string, unknown>)['income_statement']; const t = typeof inc === 'object' && inc !== null ? (inc as Record<string, unknown>)['ttm'] : null; return typeof t === 'object' && t !== null ? (t as Record<string, unknown>) : {}; })();
    const rev = typeof ttmObj['revenue'] === 'number' ? ttmObj['revenue'] : null;
    const pct = (x: unknown): number | null => (rev !== null && rev > 0 && typeof x === 'number' && Number.isFinite(x) ? Math.round((x / rev) * 1000) / 10 : null);
    // v0.119 (punto 4): si el mismo ticker tiene una respuesta válida de la IA con menos de 30 días en el historial, se reutiliza (no se vuelve a llamar a la IA); la respuesta nueva guarda su fecha.
    preguntas_negocio = async () => {
      const hoy = new Date().toISOString().slice(0, 10);
      const hist = await leerFilas(cliente, 'oficina_corridas_historial', 'iniciada_at,referencias', [['ticker', ticker]]);
      if ('filas' in hist) {
        const guardada = respuestaNegocioReutilizable(hist.filas, hoy);
        if (guardada !== null) return guardada;
      }
      return responderPreguntasNegocio(deps.llamar, deps.modelo_analista, {
        ticker, nombre: typeof (webull_perfil as Record<string, unknown> | null)?.['name'] === 'string' ? ((webull_perfil as Record<string, unknown>)['name'] as string) : typeof perfilObj['name'] === 'string' ? (perfilObj['name'] as string) : null, industria, pais: typeof pais_codigo === 'string' ? pais_codigo : null,
        descripcion: typeof (webull_perfil as Record<string, unknown> | null)?.['description'] === 'string' ? ((webull_perfil as Record<string, unknown>)['description'] as string) : null,
        industrias: Array.isArray((webull_perfil as Record<string, unknown> | null)?.['industries']) ? ((webull_perfil as Record<string, unknown>)['industries'] as unknown[]).filter((x): x is string => typeof x === 'string') : [],
        notas: posicion_existe ? null : (watchlist.datos?.negocio ?? null), margen_operativo_pct: pct(ttmObj['opIncome']), margen_neto_pct: pct(ttmObj['netIncome']),
      }).then(r => (r.como_gana_dinero.estado !== 'sin_datos' && r.ventaja_competitiva.estado !== 'sin_datos' ? { ...r, respondida_en: hoy } : r));
    };
  }
  // v0.96: riesgo país del ticker analizado (lista fija editable de conexion/riesgo-pais.ts); solo aviso
  const paisEf = paisEfectivo(ticker, pais_codigo).codigo;
  const riesgo_pais = paisEf !== null ? riesgoDePais(paisEf) : null;
  const aviso_riesgo_pais = riesgo_pais !== null ? avisoRiesgoPais(ticker, riesgo_pais) : null;
  // v0.92: comparación con los competidores de la watchlist (solo informativa; un fallo no bloquea la corrida). La recompra no la repite.
  let comparacion: ComparacionPares | null = null;
  if (!es_recompra && !posicion_existe) {   // v0.114: con el trade ya abierto no se compara con competidores
    try { comparacion = await obtenerComparacionPares(datosDeps, ticker, watchlist.datos?.competidores ?? null, { financiera: esIndustriaFinanciera(industria) }); } catch { comparacion = null; }
  }
  // v0.27: Riesgo y Capital por código. El efectivo se lee de `oficina_v_capital`; si no se puede leer NO se bloquea la corrida: el agente reporta DATOS_INSUFICIENTES.
  const cap = await leerFilas(cliente, 'oficina_v_capital', 'portfolio_id,efectivo', [['portfolio_id', pf.portfolio_id]]);
  const avisos_capital: string[] = [];
  let efectivo: unknown = null;
  if ('error' in cap) avisos_capital.push(cap.error);
  else if (cap.filas.length !== 1) avisos_capital.push(`oficina_v_capital: se esperaba 1 fila del portafolio y hay ${cap.filas.length}`);
  else efectivo = cap.filas[0]?.['efectivo'] ?? null;
  const riesgo: ResultadoRiesgoCapital = calcularRiesgoCapital({ efectivo, monto: v.cuerpo.monto ?? null });
  // v0.56: Valuación de PMP por código (modelo de /position a 3 años) para una posición nueva; la usa el analista `valuacion` y PMP-01. Si falla, se declara y no se inventa.
  let valuacion: ValuacionCorrida | undefined;
  if (portafolio === 'PMP' && (!posicion_existe || es_recompra)) {   // v0.116: la recompra de PMP también exige Valuación (tabla 1.4); antes solo se calculaba en posición nueva y salía «no implementado todavía»
    const hoyCorrida = fechaEnZona(new Date(deps.ahora()), ZONA_OFICINA);
    const cerradas = velas.ok ? velasDiariasCerradas(velas.velas.diarias, ahora) : [];
    const ultimaCerrada = cerradas[cerradas.length - 1];
    valuacion = await calcularValuacionCorrida(datosDeps, ticker, ultimaCerrada === undefined ? null : ultimaCerrada.close, hoyCorrida);
  }
  // v142: la valuación se calcula SIEMPRE (v143: en PMP, PCP y PLP) (también con posición abierta) para ver la proyección. En posición abierta es solo INFORMATIVA: va aparte
  // (`valuacion_informativa`), no entra al sobre del Auditor ni a los analistas, así que no cambia ninguna decisión.
  let valuacion_informativa: ValuacionCorrida | undefined;
  if ((portafolio === 'PMP' || portafolio === 'PCP' || portafolio === 'PLP') && valuacion === undefined) {   // v143: también PCP y PLP (mismo mínimo de 10% anualizado)
    try {
      const hoyInfo = fechaEnZona(new Date(deps.ahora()), ZONA_OFICINA);
      const cerradasInfo = velas.ok ? velasDiariasCerradas(velas.velas.diarias, ahora) : [];
      const ultimaInfo = cerradasInfo[cerradasInfo.length - 1];
      valuacion_informativa = await calcularValuacionCorrida(datosDeps, ticker, ultimaInfo === undefined ? null : ultimaInfo.close, hoyInfo);
    } catch { valuacion_informativa = undefined; }
  }
  // v174: rendimiento por dividendo de los últimos 12 meses (PMP y PLP) para mostrar el rendimiento total junto al de precio. Solo informativo; si falla, no se inventa.
  let dividendo_anual: ReturnType<typeof calcularDividendoAnual> | undefined;
  if (portafolio === 'PMP' || portafolio === 'PLP') {
    try {
      const cerradasDiv = velas.ok ? velasDiariasCerradas(velas.velas.diarias, ahora) : [];
      const precioDiv = cerradasDiv.length > 0 ? cerradasDiv[cerradasDiv.length - 1]!.close : null;
      let divs = ficha_datos?.dividendos ?? null;
      if (divs === null || divs === undefined) { const rd = await obtenerDividendos(datosDeps, ticker); divs = rd.ok ? rd.dividendos : null; }
      dividendo_anual = calcularDividendoAnual({ dividendos: divs, precio: precioDiv, ahora: deps.ahora() });
    } catch { dividendo_anual = undefined; }
  }
  // v147: revisión PMP-11 (rendimiento anualizado vs 10% y pérdida de fundamentales) dentro de la corrida de PMP con posición. Informativa: no cambia la decisión; la venta la decide el usuario.
  let revision_pmp11: RevisionPmp11Corrida | undefined;
  if (portafolio === 'PMP' && posicion_existe) {
    try { revision_pmp11 = await revisionPmp11DeCorrida(datosDeps, ticker, d.datos, ahora, valuacion ?? valuacion_informativa); } catch { revision_pmp11 = undefined; }
  }
  // v0.87: recompra de PMP: tope de 10% del portafolio por activo (activos + efectivo). Si no se puede calcular no se supone: el Motor deja NO_EVALUABLE.
  let limite_posicion: Awaited<ReturnType<typeof calcularLimitePosicionPmp>> | undefined;
  if (portafolio === 'PMP' && es_recompra) {
    const tid = pos.filas[0]?.['trade_id'];
    limite_posicion = typeof tid === 'string' && tid !== '' && v.cuerpo.monto !== undefined
      ? await calcularLimitePosicionPmp((t, c, f) => leerFilas(cliente, t, c, f), { portfolio_id: pf.portfolio_id, trade_id: tid, efectivo, monto: v.cuerpo.monto })
      : { ok: false, error: 'falta el trade o el monto de la recompra' };
    if (!limite_posicion.ok) avisos_capital.push(`tope 10% por activo: ${limite_posicion.error}`);
  }
  // v0.135: recompra de PMP solo si el trade va en pérdida o ya hubo ventas parciales con ganancia (costo promedio de lo que queda vs cierre; ganancia realizada del trade).
  let condicion_recompra: Awaited<ReturnType<typeof calcularCondicionRecompraPmp>> | undefined;
  if (portafolio === 'PMP' && (es_recompra || posicion_existe)) {   // v0.149: también en posición abierta, para ver la marca de vigilancia (TP iguales)
    const tid = pos.filas[0]?.['trade_id'];
    const cerr = velas.ok ? velasDiariasCerradas(velas.velas.diarias, ahora) : [];
    const ult = cerr[cerr.length - 1];
    condicion_recompra = typeof tid === 'string' && tid !== ''
      ? await calcularCondicionRecompraPmp((t, c, f) => leerFilas(cliente, t, c, f), { trade_id: tid, cierre: ult === undefined ? null : String(ult.close) })
      : { ok: false, error: 'falta el trade de la recompra' };
    if (!condicion_recompra.ok) avisos_capital.push(`condición de recompra: ${condicion_recompra.error}`);
  }
  const par = await leerFilas(cliente, TABLA_PARAMETROS, COLUMNAS_PARAMETROS, []);
  if ('error' in par) return falla('parametros', [par.error]);

  // (5) expediente y tesis vigente
  const exp = await obtenerOCrearExpediente(cliente, { ticker, mercado: MERCADO_PRUEBA, portfolio_id: pf.portfolio_id, portafolio_codigo: portafolio, posicion_existe });
  if (!exp.ok) return falla('expediente', exp.problemas);
  const tes = await leerFilas(cliente, TABLA_EXPEDIENTES_TESIS, COLUMNAS_TESIS_EXPEDIENTE, [['id', exp.expediente_id]]);
  if ('error' in tes) return falla('tesis', [tes.error]);
  if (tes.filas.length !== 1) return falla('tesis', [`${TABLA_EXPEDIENTES_TESIS}: se esperaba 1 fila del expediente y hay ${tes.filas.length}`]);
  const tesis_vigente_previa = hayTesisVigente(tes.filas[0]?.['tesis_vigente']);
  // v0.65: salida de PCP (solo lectura). Compras con precio y cantidad, TP1..TP3, stop y plan declarado. Con una posición PCP abierta, un dato inválido NO se rellena: no se llama a ningún modelo.
  let salida_pcp: DatosSalidaPcp | undefined;
  const avisos_pcp: string[] = aviso_industria !== null ? [aviso_industria] : [];
  if (portafolio === 'PCP' && posicion_existe) {
    const trade_id = pos.filas[0]?.['trade_id'];
    if (typeof trade_id !== 'string' || trade_id === '') return falla('salida_pcp', [`${ticker}: la posición no trae trade_id`]);
    const tr = await leerFilas(cliente, TABLA_TRADES, COLUMNAS_TRADE_SALIDA_PCP, [['id', trade_id]]);
    if ('error' in tr) return falla('salida_pcp', [tr.error]);
    if (tr.filas.length !== 1) return falla('salida_pcp', [`${TABLA_TRADES}: se esperaba 1 trade y hay ${tr.filas.length}`]);
    const ej = await leerFilas(cliente, TABLA_EJECUCIONES, COLUMNAS_EJECUCIONES, [['trade_id', trade_id]]);
    if ('error' in ej) return falla('salida_pcp', [ej.error]);
    const fi = await leerFilas(cliente, TABLA_EXPEDIENTES_TESIS, 'id,ficha', [['id', exp.expediente_id]]);
    if ('error' in fi) return falla('salida_pcp', [fi.error]);
    const c = construirDatosSalidaPcp(tr.filas[0], ej.filas as unknown as FilaEjecucion[], fi.filas[0]?.['ficha'], ticker);
    if (!c.ok) return falla('salida_pcp', c.problemas);
    // v0.86: precio en vivo y cierre anterior para el salto de sesión (>10% y en ganancias → vender 100%); sin cotización no se evalúa
    const q = await obtenerCotizacionVivo(datosDeps, ticker);
    salida_pcp = q !== null ? { ...c.datos, precio_sesion: q.precio, cierre_anterior: q.cierre_anterior } : c.datos;
    avisos_pcp.push(...c.avisos);
  }
  // v0.58: la tesis que aprobaste llega al Fundamental para que marque qué se mantiene, se debilita o se rompe. Si no se puede leer como texto, se sigue sin tesis (no se inventa).
  const rolExp = tes.filas[0]?.['rol_posicion'];
  const textoTesis = textoDeTesisVigente(tes.filas[0]?.['tesis_vigente']);
  const versionTesis = tes.filas[0]?.['tesis_version'];
  const origenTesis = tes.filas[0]?.['tesis_origen'];
  const sobreFundamental = textoTesis !== null && typeof versionTesis === 'number' && Number.isInteger(versionTesis)
    ? { ...(armado.sobre as object), tesis_vigente: { texto: textoTesis, version: versionTesis, origen: typeof origenTesis === 'string' && origenTesis !== '' ? origenTesis : 'al_entrar' } }
    : armado.sobre;

  // (6) flujo del Orquestador con los puertos de IA; cada análisis validado se guarda al producirse
  const guardar = async (salida: Record<string, unknown>, tra: TrazabilidadIa): Promise<{ ok: true; analisis_id: string } | { ok: false; error: string }> => {
    const g = await guardarAnalisisIa(cliente, salida, tra, { expediente_id: exp.expediente_id, ejecucion_id: null });
    return g.ok ? { ok: true, analisis_id: g.analisis_id } : { ok: false, error: g.problemas.join('; ') };
  };
  let clasificacion_tesis = clasificarTesisPropuesta(undefined, tesis_vigente_previa);
  const guardarDirector = (salida: Record<string, unknown>, tra: TrazabilidadIa): ReturnType<typeof guardar> => {
    // v0.60: solo cuenta lo que el Fundamental comparó contra la tesis que SÍ recibió; sin comparación válida no se oculta nada.
    const cambioMarcado = tesis_vigente_previa && sobreFundamental !== armado.sobre && respuestas.fundamental?.estado === 'ok' ? fundamentalMarcaCambio(respuestas.fundamental.salida) : null;
    clasificacion_tesis = clasificarTesisPropuesta(salida, tesis_vigente_previa, cambioMarcado);
    return guardar({
      ...salida,
      [CLAVE_ANOTACIONES_CODIGO]: {
        clasificacion_tesis, tesis_vigente_previa, cambio_marcado_por_fundamental: cambioMarcado,
        ...(DIRECTOR_VE_DATOS_PRIVADOS ? {} : { contexto_enviado_al_director: { tipo_evaluacion: TIPO_EVALUACION_NUEVA, auditoria: null, reglas_versiones_ids: [] } }),
      },
    }, tra);
  };
  const opc = {
    llamar: deps.llamar, modelo_analista: deps.modelo_analista, modelo_director: deps.modelo_director, ahora: deps.ahora,
    guardar_analista: guardar, guardar_director: guardarDirector, ...(deps.proveedor !== undefined ? { proveedor: deps.proveedor } : {}),
  };
  const respuestas: { fundamental?: RespuestaAgente; valuacion?: RespuestaAgente; tecnico?: RespuestaAgente; riesgo_capital?: RespuestaAgente; director?: RespuestaAgente } = {};
  const analistaIa = crearPuertoAnalista(opc);
  const directorIa = crearPuertoDirector(opc);
  const base: Omit<Puertos, 'auditor'> = {
    nuevoId: () => run_id, ahora: deps.ahora,
    analista: async (agente, sobre) => {
      if (agente === 'riesgo_capital') {
        respuestas.riesgo_capital = { estado: 'ok', veredicto: riesgo.veredicto, salida: salidaComoAnalista(riesgo, fechaEnZona(new Date(ahora), ZONA_OFICINA)) };
        return respuestas.riesgo_capital;
      }
      if (agente === 'valuacion' && valuacion !== undefined) {
        respuestas.valuacion = { estado: 'ok', veredicto: veredictoValuacion(valuacion), salida: salidaValuacionComoAnalista(valuacion) };
        return respuestas.valuacion;
      }
      const r = await analistaIa(agente, sobre);
      if (agente === AGENTE_FUNDAMENTAL) respuestas.fundamental = r;
      if (agente === AGENTE_TECNICO) respuestas.tecnico = r;
      return r;
    },
    director: async (ctx: ContextoDirector) => {
      const r = await directorIa(sanearContextoDirector(ctx));
      respuestas.director = r;
      return r;
    },
  };
  // Sobre del Técnico: solo identifica la corrida; el cálculo de código (`tecnico_codigo`) lo agrega el Orquestador. Datos públicos de mercado, sin posición.
  const sobreTecnico = { contrato: CONTRATO_ENTRADA, run_id, agente: AGENTE_TECNICO, ticker, mercado: MERCADO_PRUEBA, snapshot: { id: snapshot_id, generado_en: ahora } };
  const datos: DatosCongelados = {
    snapshot_id, snapshot_generado_en: ahora, snapshot_fecha_datos: fechaEnZona(new Date(ahora), ZONA_OFICINA), expediente_id: exp.expediente_id, posicion_existe,
    reglas_versiones_ids: [], tesis_ref: null, parametros: par.filas as unknown as FilaParametro[], velas: velas.ok ? velas.velas : null,
    sobres: { [AGENTE_FUNDAMENTAL]: sobreFundamental, [AGENTE_TECNICO]: sobreTecnico }, sobre_auditor: null,
    ...(ficha_datos !== undefined ? { ficha_datos } : {}), ...(salud_financiera !== undefined ? { salud_financiera } : {}), ...(calidad_empresa !== undefined ? { calidad_empresa } : {}), ...(preguntas_negocio !== undefined ? { preguntas_negocio } : {}), ...(dividendo_pmp !== undefined ? { dividendo_pmp } : {}), ...(dividendo_anual !== undefined ? { dividendo_anual } : {}), ...(valuacion !== undefined ? { valuacion_modelo: valuacion } : {}), ...(valuacion_informativa !== undefined ? { valuacion_informativa } : {}), ...(revision_pmp11 !== undefined ? { revision_pmp11 } : {}), ...(typeof rolExp === 'string' && rolExp !== '' ? { rol_expediente: rolExp } : {}), watchlist: watchlist.datos, ...(watchlist.avisos.length + avisos_pcp.length > 0 ? { avisos: [...watchlist.avisos, ...avisos_pcp] } : {}),
    ...(salida_pcp !== undefined ? { salida_pcp } : {}),
    ...(salida_pmp !== undefined ? { salida_pmp: { monto_invertido: salida_pmp.monto_invertido, niveles: salida_pmp.niveles, senales_previas: salida_pmp.senales_previas, stop: salida_pmp.stop } } : {}),
    ...(recompra_plp !== undefined ? { recompra_plp } : {}),
    ...(comparacion !== null ? { comparacion_pares: comparacion } : {}),
    ...(riesgo_pais !== null && riesgo_pais.codigo !== null ? { riesgo_pais } : {}),
    ...(limite_posicion !== undefined && limite_posicion.ok ? { limite_posicion: limite_posicion.limite } : {}),
    ...(condicion_recompra !== undefined && condicion_recompra.ok ? { condicion_recompra: condicion_recompra.condicion } : {}),
    motor: riesgo.efectivo_disponible !== null && riesgo.monto_requerido !== null
      ? { capital: { efectivo_disponible: riesgo.efectivo_disponible, monto_requerido: riesgo.monto_requerido, veredicto_riesgo: riesgo.veredicto } }
      : {},
  };
  const solicitud = {
    contrato: 'solicitud.v1', disparador: DISPARADOR_ANALISIS_GUARDADO, ticker, mercado: MERCADO_PRUEBA, portafolio_codigo: portafolio, tipo_evaluacion,
    origen: { watchlist_id: null, alerta_id: null }, solicitado_en: ahora,
  };
  const flujo = await ejecutarCorridaConAuditoria(cliente, solicitud, datos, base, undefined, v.cuerpo.monto !== undefined ? { operacion: { monto: v.cuerpo.monto } } : {});

  // (7) registro atómico de la corrida y sus ejecuciones
  const persistencia = await persistirResultado(flujo.corrida, almacenSupabase(cliente));
  const c = flujo.corrida;
  const cuerpo: Record<string, unknown> = {
    ok: persistencia.estado === 'guardada', ticker, portafolio, guardado: true, run_id, tipo_evaluacion, posicion_existe, monto_declarado: v.cuerpo.monto ?? null,
    expediente: { id: exp.expediente_id, creado: exp.creado, tesis_vigente_previa },
    avisos_datos: armado.avisos, items: armado.items.length, items_finnhub: armado.items_finnhub, fuentes,
    fundamental: resumenAgente(respuestas.fundamental),
    tecnico: resumenAgente(respuestas.tecnico, resumenTecnicoCodigo(flujo.corrida)),
    avisos_velas,
    ...(valuacion !== undefined ? { valuacion: { origen: 'codigo', horizonte_meses: valuacion.horizonte_meses, veredicto: veredictoValuacion(valuacion), precio_objetivo: valuacion.modelo.precio_objetivo, ganancia_anualizada_pct: valuacion.modelo.ganancia_anualizada_pct, fuente: valuacion.fuente, ...(valuacion.avisos.length > 0 ? { avisos: valuacion.avisos } : {}) } } : {}),
    riesgo_capital: { estado: 'ok', origen: 'codigo', ...riesgo, ...(avisos_capital.length > 0 ? { avisos: avisos_capital } : {}) },
    director: resumenAgente(respuestas.director, respuestas.director?.estado === 'ok' ? { clasificacion_tesis } : {}),
    analisis_completo: (es_recompra || respuestas.fundamental?.estado === 'ok') && (respuestas.tecnico === undefined || respuestas.tecnico.estado === 'ok') && respuestas.director?.estado === 'ok',
    resultado_corrida: c.resultado,
    ...(comparacion?.sugerencia != null ? { comparacion_sugerencia: comparacion.sugerencia } : {}),
    ...(aviso_riesgo_pais !== null ? { aviso_riesgo_pais } : {}),
    persistencia,
  };
  if (c.resultado === 'corrida') {
    const f = c.fila_historial;
    Object.assign(cuerpo, { corrida_id: c.corrida_id, estado_final: f.estado_final, decision: f.decision, auditoria_veredicto: f.auditoria_veredicto, motivos: f.motivos });
    // v0.80: si la posición PCP está en la zona de recompra, se lo dice al botón para que encadene la evaluación de recompra (monto: compra 2 = 25, compra 3 = 50; PCP-02)
    const sp = (f.referencias as Record<string, unknown> | undefined)?.['salida_pcp'] as { zona_recompra?: unknown; recompras_restantes?: unknown; compras?: unknown; etapas?: unknown } | undefined;
    if (portafolio === 'PCP' && tipo_evaluacion === TIPO_EVALUACION_ABIERTA && sp?.zona_recompra === true) {
      cuerpo['recompra_sugerida'] = { zona: true, restantes: typeof sp.recompras_restantes === 'number' ? sp.recompras_restantes : null, monto_siguiente: (typeof sp.etapas === 'number' ? sp.etapas : sp.compras) === 1 ? '25' : (typeof sp.etapas === 'number' ? sp.etapas : sp.compras) === 2 ? '50' : null };
    }
    // v0.87: PMP en posición abierta: el cierre en o bajo el stop O una señal de recompra → el botón encadena la evaluación de recompra de 10 USD (el Motor aplica el tope de 10%)
    const rp = (f.referencias as Record<string, unknown> | undefined)?.['recompra_pmp'] as { disparada?: unknown; por_stop?: unknown; por_senal?: unknown } | undefined;
    const rl = (f.referencias as Record<string, unknown> | undefined)?.['recompra_plp'] as { disparada?: unknown; por_stop?: unknown; por_senal?: unknown } | undefined;
    if (portafolio === 'PLP' && tipo_evaluacion === TIPO_EVALUACION_ABIERTA && rl?.disparada === true) {
      cuerpo['recompra_sugerida'] = { zona: true, restantes: null, monto_siguiente: '5', por_stop: rl.por_stop === true, por_senal: rl.por_senal === true };
    }
    if (portafolio === 'PMP' && tipo_evaluacion === TIPO_EVALUACION_ABIERTA && rp?.disparada === true) {
      cuerpo['recompra_sugerida'] = { zona: true, restantes: null, monto_siguiente: '10', por_stop: rp.por_stop === true, por_senal: rp.por_senal === true };
    }
  }
  return { http: persistencia.estado === 'guardada' ? 200 : 500, cuerpo };
}
