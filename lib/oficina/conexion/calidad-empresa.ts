// v0.99 (decisión de Jaime, 28-nov): filtro de calidad para PCP y PMP. Solo se compran empresas mega y grandes; las medianas llevan advertencia; las pequeñas,
// micro y nano NO se compran. Historial mínimo de 5 años en bolsa. Y el informe abre con cuatro preguntas: (1) cómo gana dinero, (2) ventaja competitiva,
// (3) flujo de caja libre consistente (si no, NO se compra), (4) ¿su crecimiento se financia solo? Aquí vive la parte determinista (tamaño, historial, 3 y 4).
// Código puro: sin red ni IA. Lo que no se pueda leer queda «sin datos»; nunca se rellena.
import { itemsDesdeFinnhub } from '../agentes-ia/datos-finnhub';
import { esIndustriaFinanciera } from './salud-financiera';

/** v159: una entrada neta por deuda o acciones solo cuenta si supera esta fracción del flujo de caja libre del mismo año. */
const FRACCION_FINANCIAMIENTO_FCF = 0.5;

export type Tamano = 'mega' | 'grande' | 'mediana' | 'pequena' | 'micro' | 'nano' | 'sin_datos';
/** Umbrales de capitalización en millones de USD (editables): mega ≥ 200 mil M, grande ≥ 10 mil M, mediana ≥ 2 mil M, pequeña ≥ 300 M, micro ≥ 50 M, nano < 50 M. */
export const UMBRALES_TAMANO_MILLONES = { mega: 200_000, grande: 10_000, mediana: 2_000, pequena: 300, micro: 50 } as const;
export const HISTORIAL_MINIMO_ANIOS = 5;
export const ANIOS_FCF = 5;
export const ANIOS_FCF_POSITIVOS_MIN = 4;
const ANIOS_AUTOFINANCIADO = 3;

export function clasificarTamano(capMillones: number | null): Tamano {
  if (capMillones === null || !Number.isFinite(capMillones) || capMillones <= 0) return 'sin_datos';
  const u = UMBRALES_TAMANO_MILLONES;
  return capMillones >= u.mega ? 'mega' : capMillones >= u.grande ? 'grande' : capMillones >= u.mediana ? 'mediana' : capMillones >= u.pequena ? 'pequena' : capMillones >= u.micro ? 'micro' : 'nano';
}
const NOMBRE_TAMANO: Record<Tamano, string> = { mega: 'mega', grande: 'grande', mediana: 'mediana', pequena: 'pequeña', micro: 'micro', nano: 'nano', sin_datos: 'sin datos' };

export type EstadoRegla = 'cumple' | 'advertencia' | 'incumple' | 'sin_datos' | 'no_aplica';
export interface ReglaCalidad { estado: EstadoRegla; texto: string }
export interface CalidadEmpresa {
  tamano: Tamano;
  capitalizacion_millones: number | null;
  tamano_regla: ReglaCalidad;
  historial_anios: number | null;
  historial_regla: ReglaCalidad;
  /** Pregunta 3. */
  fcf_consistente: ReglaCalidad & { anios: { fy: string; valor: number }[]; positivos: number; ttm: number | null; metrica: 'fcf' | 'utilidad_neta' | 'flujo_operativo'; moneda?: string };
  /** Pregunta 4. */
  autofinanciado: ReglaCalidad;
  /** De dónde salieron los años de flujo de caja. */
  fuente_flujo: 'webull' | 'finnhub' | 'estado_resultados' | null;
  avisos: string[];
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const objeto = (v: unknown): Record<string, unknown> | null => (typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Años desde una fecha (YYYY-MM-DD) hasta `ahora`; null si no se puede leer. */
/** v0.110 (decisión de Jaime, 1-dic; caso MDB): una empresa con menos de 4 de 5 años positivos se aprueba CON ADVERTENCIA si los 3 últimos años (de más reciente a más antiguo en `ultimos`) son positivos y crecientes y
 *  (v171, decisión de Jaime, 11-dic; caso SE: ya NO se mira el peso de las pérdidas anteriores, basta la tendencia de los 3 últimos años). Los últimos 12 meses positivos se exigen fuera, en la regla. */
export function tendenciaFcfClara(ultimos: { fy: string; valor: number }[]): boolean {
  if (ultimos.length < 5) return false;
  const a = ultimos[0]!, b = ultimos[1]!, c = ultimos[2]!;
  return a.valor > b.valor && b.valor > c.valor && c.valor > 0;
}

export function aniosDesde(fecha: unknown, ahora: string): number | null {
  if (typeof fecha !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(fecha)) return null;
  const a = Date.parse(fecha.slice(0, 10)); const b = Date.parse(ahora);
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return null;
  return (b - a) / (365.25 * 24 * 3600 * 1000);
}

/** v0.111 (decisión de Jaime, 1-dic): los REIT están obligados por ley a repartir la mayor parte de su utilidad y crecen con deuda y emisión de forma recurrente: es su modelo, así que la pregunta 4 NO les aplica.
 *  Se reconoce por la industria de Finnhub, por las industrias de Webull o por esta lista fija editable (VICI, AMT… cuando los proveedores los clasifican solo como «Real Estate»). */
export const REIT_POR_TICKER: ReadonlySet<string> = new Set([
  'VICI', 'AMT', 'O', 'PLD', 'EQIX', 'CCI', 'SPG', 'PSA', 'WELL', 'DLR', 'EXR', 'AVB', 'EQR', 'VTR', 'IRM', 'SBAC', 'GLPI', 'WPC', 'NNN', 'ARE', 'MAA', 'INVH', 'KIM', 'REG', 'HST', 'CUBE', 'STAG', 'ADC', 'REXR', 'FR',
]);
const REIT_RE = /\breits?\b|real estate investment trust/i;
export function esReit(ticker: string | null | undefined, industria: string | null | undefined, industrias_webull?: string[]): boolean {
  return (ticker != null && REIT_POR_TICKER.has(ticker.toUpperCase())) || REIT_RE.test(industria ?? '') || (industrias_webull ?? []).some(x => REIT_RE.test(x));
}

/** v160 (decisión de Jaime, 9-dic; caso NEE): las eléctricas financian sus plantas y redes con deuda de forma estructural (los reguladores se la recuperan en tarifas); la pregunta 4 no les aplica, igual que a los REIT. */
const ELECTRICA_RE = /\butilit/i;
export function esElectrica(industria: string | null | undefined, industrias_webull?: string[]): boolean {
  return ELECTRICA_RE.test(industria ?? '') || (industrias_webull ?? []).some(x => ELECTRICA_RE.test(x));
}

/** v171 (decisión de Jaime, 11-dic; caso PCAR): empresas con brazo financiero propio (prestan o arriendan lo que fabrican): su deuda financia esa cartera y no el crecimiento del negocio; la pregunta 4 NO les aplica. Lista fija editable. */
export const BRAZO_FINANCIERO_POR_TICKER: ReadonlySet<string> = new Set(['PCAR', 'F', 'GM', 'CAT', 'DE']);

interface EntradaCalidad {
  ticker?: string;
  /** v0.112: estado de resultados de Webull ({annual:[{fiscalYear,netIncome}], ttm:{netIncome}}): en bancos la pregunta 3 se mide con la utilidad neta. */
  income_statement?: unknown;
  /** Industrias del perfil de Webull (para reconocer REIT). */
  industrias_webull?: string[];
  /** profile2 de Finnhub: marketCapitalization (millones de USD) e ipo (fecha). */
  perfil: unknown;
  finnhub_reportado?: unknown;
  /** v0.102: respuesta de /api/webull/cash-flow ({annual:[{fiscalYear,fcf,netStockIssRet,netDebtIssRet,cff}]}). Webull primero; Finnhub solo si Webull no trae años. */
  webull_cash_flow?: unknown;
  /** TTM del flujo de caja libre (la medida de salud financiera ya leída). */
  fcf_ttm?: number | null;
  industria?: string | null;
  /** Respaldo del historial: años que abarcan las velas diarias (si el perfil no trae la fecha de salida a bolsa). */
  historial_velas_anios?: number | null;
  ahora: string;
}

export function evaluarCalidadEmpresa(e: EntradaCalidad): CalidadEmpresa {
  const avisos: string[] = [];
  const p = objeto(e.perfil);
  const financiera = esIndustriaFinanciera(e.industria ?? null);
  const reit = esReit(e.ticker, e.industria, e.industrias_webull);
  const electrica = !reit && !financiera && esElectrica(e.industria, e.industrias_webull);

  // Tamaño
  const cap = p === null ? null : num(p['marketCapitalization']);
  const tamano = clasificarTamano(cap);
  const tamano_regla: ReglaCalidad = tamano === 'sin_datos'
    ? { estado: 'sin_datos', texto: 'No se pudo leer la capitalización de mercado.' }
    : tamano === 'mega' || tamano === 'grande' ? { estado: 'cumple', texto: `Empresa ${NOMBRE_TAMANO[tamano]} (≈ ${Math.round(cap as number).toLocaleString('en-US')} M USD).` }
      : tamano === 'mediana' ? { estado: 'advertencia', texto: `Empresa mediana (≈ ${Math.round(cap as number).toLocaleString('en-US')} M USD): se permite, con advertencia.` }
        : { estado: 'incumple', texto: `Empresa ${NOMBRE_TAMANO[tamano]} (≈ ${Math.round(cap as number).toLocaleString('en-US')} M USD): PCP y PMP solo compran empresas grandes o mega.` };

  // Historial en bolsa: fecha de salida a bolsa (profile2.ipo); si falta, los años de velas diarias
  const deIpo = p === null ? null : aniosDesde(p['ipo'], e.ahora);
  const historial = deIpo ?? num(e.historial_velas_anios ?? null);
  const historial_regla: ReglaCalidad = historial === null
    ? { estado: 'sin_datos', texto: 'No se pudo leer cuánto tiempo lleva en bolsa.' }
    : historial >= HISTORIAL_MINIMO_ANIOS ? { estado: 'cumple', texto: `Historial en bolsa de ${historial.toFixed(1)} años (mínimo ${HISTORIAL_MINIMO_ANIOS}).` }
      : { estado: 'incumple', texto: `Solo ${historial.toFixed(1)} años en bolsa; se exigen al menos ${HISTORIAL_MINIMO_ANIOS}.` };

  // Flujo de caja libre por año fiscal. Webull primero (/api/webull/cash-flow: cfo + capex; financiamiento = emisión neta de acciones + de deuda);
  // si Webull no trae años, el de Finnhub (operativo − pagos de propiedad, planta y equipo; financiamiento neto total). NO se mezclan: los años fiscales se numeran distinto.
  const fcf: { fy: string; valor: number }[] = [];
  const financiamiento: Record<string, number> = {};
  const operativo: { fy: string; valor: number }[] = [];
  let fuente_flujo: CalidadEmpresa['fuente_flujo'] = null;
  const wb = objeto(e.webull_cash_flow);
  const filasWb = (Array.isArray(wb?.['annual']) ? (wb!['annual'] as unknown[]) : []).map(objeto).filter((x): x is Record<string, unknown> => x !== null && num(x['fiscalYear']) !== null && num(x['fcf']) !== null);
  let monedaFlujo = 'USD';
  if (filasWb.length > 0) {
    fuente_flujo = 'webull';
    monedaFlujo = typeof filasWb[0]!['currency'] === 'string' && (filasWb[0]!['currency'] as string).trim() !== '' ? (filasWb[0]!['currency'] as string).trim().toUpperCase() : 'USD';   // v172: Webull da el flujo en la moneda del reporte (NVO en DKK, STLA en EUR)
    for (const f of filasWb) {
      const fy = `fy${String(num(f['fiscalYear']))}`;
      fcf.push({ fy, valor: num(f['fcf']) as number });
      const cfoAnual = num(f['cfo']); if (cfoAnual !== null) operativo.push({ fy, valor: cfoAnual });
      const acc = num(f['netStockIssRet']); const deu = num(f['netDebtIssRet']); const cff = num(f['cff']);
      const fin = acc !== null && deu !== null ? acc + deu : cff;
      if (fin !== null) financiamiento[fy] = fin;
    }
  } else if (e.finnhub_reportado !== undefined && e.finnhub_reportado !== null) {
    const r = itemsDesdeFinnhub({ reportado: e.finnhub_reportado }, { generado_en: e.ahora, anios: 10 });
    if (r.ok) {
      fuente_flujo = 'finnhub';
      for (const i of r.items) {
        const m = /^(flujo_caja_libre|flujo_financiamiento)_(fy\d{4})$/.exec(i.id);
        const v = num(i.valor);
        if (m === null || v === null) continue;
        if (m[1] === 'flujo_caja_libre') fcf.push({ fy: m[2] as string, valor: v });
        else financiamiento[m[2] as string] = v;
      }
    } else avisos.push(`flujo de caja anual no legible: ${r.errores[0] ?? 'error'}`);
  }
  // v0.112 (decisión de Jaime, 1-dic): en bancos y financieras el flujo de caja libre no mide la generación real de caja (los préstamos y activos de intermediación van en el flujo operativo bajo US GAAP y oscilan mucho);
  // la pregunta 3 se responde con la UTILIDAD NETA anual (misma regla: 4 de 5 años positivos + últimos 12 meses positivos, con la misma excepción de tendencia clara). El CET1 no se evalúa: ni Webull ni Finnhub lo traen.
  let ttm_serie: number | null = e.fcf_ttm ?? null;
  if (financiera) {
    fcf.length = 0;
    const inc = objeto(e.income_statement);
    for (const f of (Array.isArray(inc?.['annual']) ? (inc!['annual'] as unknown[]) : []).map(objeto)) {
      if (f !== null && num(f['fiscalYear']) !== null && num(f['netIncome']) !== null) fcf.push({ fy: `fy${String(num(f['fiscalYear']))}`, valor: num(f['netIncome']) as number });
    }
    ttm_serie = num(objeto(inc?.['ttm'])?.['netIncome']);
    fuente_flujo = fcf.length > 0 ? 'estado_resultados' : null;
  }
  // v160 (decisión de Jaime, 9-dic; caso O): en un REIT el flujo de caja libre resta las compras de propiedades (su forma de crecer) y sale negativo casi siempre; la pregunta 3 se responde con el FLUJO OPERATIVO anual de Webull.
  // No hay dato de los últimos 12 meses del flujo operativo: el texto lo dice y no bloquea.
  const usaOperativo = reit && !financiera && operativo.length > 0;
  if (usaOperativo) { fcf.length = 0; fcf.push(...operativo); ttm_serie = null; }
  const M = usaOperativo ? 'Flujo operativo' : financiera ? 'Utilidad neta' : 'Flujo de caja libre', mDe = usaOperativo ? 'El flujo operativo' : financiera ? 'La utilidad neta' : 'El flujo de caja libre', mmin = usaOperativo ? 'el flujo operativo' : financiera ? 'la utilidad neta' : 'el flujo de caja libre', pos = financiera ? 'positiva' : 'positivo';
  const notaReit = usaOperativo ? ' En un REIT el flujo de caja libre resta las compras de propiedades (su forma de crecer), por eso se mide con el flujo operativo.' : '';
  const notaBanco = financiera ? ' En bancos el flujo de caja libre no mide la generación real de caja; el CET1 no se evalúa (no hay dato).' : '';
  fcf.sort((a, b) => b.fy.localeCompare(a.fy));
  // Ventana de 5 años fiscales seguidos desde el más reciente: un año que falte en la fuente cuenta como dato que falta, no se salta (así no se mezclan años lejanos)
  const ultimoFy = fcf.length > 0 ? Number((fcf[0] as { fy: string }).fy.slice(2)) : null;
  const ultimos = ultimoFy === null ? [] : fcf.filter(x => Number(x.fy.slice(2)) > ultimoFy - ANIOS_FCF);
  const positivos = ultimos.filter(x => x.valor > 0).length;
  const ttm = ttm_serie;
  let fcf_regla: ReglaCalidad;
  {
    const faltan = ANIOS_FCF - ultimos.length;
    const maxPosibles = positivos + faltan;
    if (ttm !== null && ttm <= 0) fcf_regla = { estado: 'incumple', texto: `${mDe} de los últimos 12 meses no es ${pos}: no hay compra.${notaBanco}` };
    else if (faltan === 0 && maxPosibles < ANIOS_FCF_POSITIVOS_MIN && tendenciaFcfClara(ultimos)) {   // v0.115: sin dato de los últimos 12 meses tampoco bloquea (igual que en el caso de 4 de 5): queda dicho en el texto
      fcf_regla = { estado: 'advertencia', texto: `${M} ${pos} en ${positivos} de los últimos ${ANIOS_FCF} años, pero con tendencia clara: los 3 últimos años son positivos y crecientes, ${ttm === null ? '' : 'los últimos 12 meses son positivos y '}los años negativos quedaron atrás. Se aprueba con advertencia.${ttm === null ? ' No hay dato de los últimos 12 meses en el proveedor: revísalo a mano.' : ''}` };
    }
    else if (maxPosibles < ANIOS_FCF_POSITIVOS_MIN) fcf_regla = { estado: 'incumple', texto: `${M} ${pos} en ${positivos} de ${ultimos.length} años leídos; se exigen ${ANIOS_FCF_POSITIVOS_MIN} de ${ANIOS_FCF}: no hay compra.${notaBanco}` };
    else if (faltan > 0) {
      fcf_regla = { estado: 'sin_datos', texto: `No hay datos suficientes para confirmar ${mmin} (${ultimos.length} de ${ANIOS_FCF} años).` };
    } else if (ttm === null) {
      // 4 de 5 años positivos y el proveedor no trae los últimos 12 meses: no bloquea (igual que la salud financiera desde v0.82), queda dicho en el texto
      fcf_regla = { estado: 'cumple', texto: `${M} ${pos} en ${positivos} de los últimos ${ANIOS_FCF} años. No hay dato de los últimos 12 meses en el proveedor: revísalo a mano.` };
    } else fcf_regla = { estado: 'cumple', texto: `${M} ${pos} en ${positivos} de los últimos ${ANIOS_FCF} años y en los últimos 12 meses.` };
  }

  if (financiera && (fcf_regla.estado === 'cumple' || fcf_regla.estado === 'advertencia')) fcf_regla = { ...fcf_regla, texto: fcf_regla.texto + notaBanco };
  if (usaOperativo) fcf_regla = { ...fcf_regla, texto: fcf_regla.texto + notaReit };

  // Pregunta 4: ¿crece con su propio efectivo? Últimos 3 años: el flujo operativo cubre las inversiones (FCF ≥ 0) y el financiamiento neto no es una entrada de dinero recurrente.
  let auto: ReglaCalidad;
  if (reit) auto = { estado: 'no_aplica', texto: 'REIT: está obligado por ley a repartir la mayor parte de su utilidad y crece con deuda y emisión de forma recurrente; esta pregunta no le aplica.' };
  else if (electrica) auto = { estado: 'no_aplica', texto: 'Empresa eléctrica (utility): financia sus plantas y redes con deuda de forma estructural y los reguladores se la recuperan en tarifas; esta pregunta no le aplica.' };
  else if (financiera) auto = { estado: 'no_aplica', texto: 'Empresa financiera: no se evalúa con flujo de caja.' };
  else if (e.ticker != null && BRAZO_FINANCIERO_POR_TICKER.has(e.ticker.toUpperCase())) auto = { estado: 'no_aplica', texto: 'Empresa con brazo financiero propio: la deuda que emite financia sus préstamos y arrendamientos a clientes, no el crecimiento del negocio; esta pregunta no le aplica.' };
  else {
    const anios = ultimos.slice(0, ANIOS_AUTOFINANCIADO).map(x => x.fy);
    const conFin = anios.filter(fy => financiamiento[fy] !== undefined);
    if (anios.length < ANIOS_AUTOFINANCIADO || conFin.length < ANIOS_AUTOFINANCIADO) auto = { estado: 'sin_datos', texto: 'No hay 3 años de flujo operativo y de financiamiento para responderlo.' };
    else {
      const sinCubrir = ultimos.slice(0, ANIOS_AUTOFINANCIADO).filter(x => x.valor < 0).length;
      // v159 (decisión de Jaime, 8-dic): una entrada neta de dinero cuenta solo si es GRANDE frente al flujo de caja libre de ese año (más de FRACCION_FINANCIAMIENTO_FCF del FCF) o si el FCF de ese año es negativo.
      const fcfDe = (fy: string) => (ultimos.find(x => x.fy === fy)?.valor ?? 0);
      const levantando = conFin.filter(fy => { const f = financiamiento[fy] as number; if (f <= 0) return false; const c = fcfDe(fy); return c <= 0 || f > FRACCION_FINANCIAMIENTO_FCF * c; }).length;
      auto = sinCubrir === 0 && levantando <= 1
        ? { estado: 'cumple', texto: `En los últimos ${ANIOS_AUTOFINANCIADO} años su operación cubre sus inversiones y no depende de capital externo de forma recurrente.` }
        : { estado: 'advertencia', texto: `En los últimos ${ANIOS_AUTOFINANCIADO} años: ${sinCubrir} con flujo de caja libre negativo y ${levantando} con entrada neta grande de dinero por deuda o acciones (más del ${Math.round(FRACCION_FINANCIAMIENTO_FCF * 100)}% de su flujo de caja libre). Su crecimiento puede depender de financiamiento externo.` };
    }
  }

  return { tamano, capitalizacion_millones: cap, tamano_regla, historial_anios: historial, historial_regla, fcf_consistente: { ...fcf_regla, anios: ultimos, positivos, ttm, metrica: usaOperativo ? 'flujo_operativo' : financiera ? 'utilidad_neta' : 'fcf', moneda: monedaFlujo }, autofinanciado: auto, fuente_flujo, avisos };
}

/** ¿Algo de la calidad impide comprar? Lo usa el Motor: tamaño, historial y flujo de caja libre. Las advertencias no bloquean. */
export function bloqueosCalidad(c: CalidadEmpresa): { incumple: string[]; sin_datos: string[] } {
  const reglas: [string, ReglaCalidad][] = [['tamaño', c.tamano_regla], ['historial', c.historial_regla], ['flujo de caja libre consistente', c.fcf_consistente]];
  return { incumple: reglas.filter(([, r]) => r.estado === 'incumple').map(([n, r]) => `${n}: ${r.texto}`), // El flujo de caja libre sin datos NO bloquea (igual que la salud financiera desde v0.82: queda como aviso); tamaño e historial sin datos sí impiden confirmar.
    sin_datos: reglas.filter(([n, r]) => n !== 'flujo de caja libre consistente' && r.estado === 'sin_datos').map(([n]) => n) };
}

/** v0.106 (decisión de Jaime, 30-nov): en la SALIDA de PCP, PMP y PLP se vuelven a hacer las 4 preguntas.
 *  v0.118 (decisión de Jaime, 1-dic): solo las dos preguntas con DATOS DUROS planean la salida total: P3 flujo de caja libre (o utilidad neta en bancos) que incumple y P4 crecimiento no autofinanciado.
 *  P1 y P2 las responde la IA con su conocimiento general (sin verificar): solo advierten (`advertenciasPreguntasSalida`), nunca disparan la venta.
 *  «Sin datos», «no aplica» (financieras, REIT) o la IA sin responder NUNCA disparan nada. Solo lectura de objetos ya calculados; no llama a nada. */
export function incumplenPreguntasSalida(calidad: unknown, _negocio?: unknown): string[] {
  const o = (x: unknown): Record<string, unknown> | null => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : null);
  const c = o(calidad);
  const out: string[] = [];
  const texto = (r: Record<string, unknown> | null): string => (typeof r?.['texto'] === 'string' ? (r['texto'] as string) : '');
  const p3 = o(c?.['fcf_consistente']); if (p3?.['estado'] === 'incumple') out.push(`3. ¿Flujo de caja libre consistente?: ${texto(p3)}`);
  const p4 = o(c?.['autofinanciado']); if (p4?.['estado'] === 'advertencia') out.push(`4. ¿Crecimiento autofinanciado?: ${texto(p4)}`);
  return out;
}

/** v0.118: avisos de la IA en la venta: P1 (no pudo explicar el negocio) y P2 («no» hay ventaja; la «dudosa» no cuenta). Solo avisan. */
export function advertenciasPreguntasSalida(negocio: unknown): string[] {
  const o = (x: unknown): Record<string, unknown> | null => (typeof x === 'object' && x !== null ? (x as Record<string, unknown>) : null);
  const n = o(negocio);
  const out: string[] = [];
  const texto = (r: Record<string, unknown> | null): string => (typeof r?.['texto'] === 'string' ? (r['texto'] as string) : '');
  const p1 = o(n?.['como_gana_dinero']); if (p1?.['estado'] === 'advertencia') out.push(`1. ¿Cómo gana dinero? (IA, sin verificar): ${texto(p1)}`);
  const p2 = o(n?.['ventaja_competitiva']); if (p2?.['estado'] === 'advertencia' && p2['existe'] === 'no') out.push(`2. ¿Ventaja competitiva real? (IA, sin verificar): ${texto(p2)}`);
  return out;
}
