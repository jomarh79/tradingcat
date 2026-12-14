// v137: resumen "en palabras simples" de una corrida. Solo redacta lo que el código ya calculó (no decide nada, no usa IA).
// Cada línea aparece únicamente si existe el dato; nunca se inventa.
import { razonesEntrada } from './razones-entrada';

export interface EntradaResumenSimple {
  decision: string | null;
  tipo_evaluacion: string | null;
  /** v173: 'PCP' | 'PMP'; decide qué reglas bloquean la entrada (la salud, el dividendo y la valuación solo en PMP). */
  portafolio?: string | null;
  /** v173: señales técnicas de entrada (solo PCP las guarda). */
  entrada?: { confirmada: boolean; minimas: number | null; cumplidas: number } | null;
  fundamental?: { veredicto: string | null; puntaje: number | null } | null;
  salud_resumen?: string | null;
  dividendo?: { estado: string | null; actual: number | null; promedio: number | null } | null;
  recompra?: { disparada: boolean; senales: string[]; condicion?: { permitida: boolean | null; en_perdida: boolean | null; vigilancia_tp?: boolean } | null } | null;
  per?: { actual: number | null; promedio: number | null; relacion: string | null } | null;
  ganancia_anualizada_pct?: number | null;
  /** v174: rendimiento por dividendo de los últimos 12 meses (PMP y PLP); solo informativo. */
  dividendo_anual_pct?: number | null;
  minimo_anualizado_pct?: number;
  /** Si hay modelo de valuación pero no se pudo calcular la ganancia anualizada: el motivo que dio el código. */
  proyeccion_motivo?: string | null;
  /** v171: aviso de cifra poco confiable (P/E promedio más del triple del actual). */
  proyeccion_aviso?: string | null;
  /** Plan de salidas de PMP (posición abierta). */
  salida?: { hechas: number | null; total: number | null; siguiente: number | null; nivel: string | null; distancia: string | null; exigida: string | null; exigida_detalle?: string | null } | null;
  /** Salida de PCP (posición abierta): qué la exige y por qué. */
  salida_pcp?: { motivo: string | null; nivel: string | null; exigida: { decision: string; porcentaje: number | null } | null; senal_salida: boolean; nivel_ignorado?: boolean; nivel_recompra?: boolean; senales?: string[]; costo?: string | null; precio?: string | null } | null;
  /** Revisión semestral PMP-11 calculada en la corrida (PMP con posición). */
  revision?: { resultado: string; anualizado_pct: number | null; minimo_pct: number; deterioros: number; sin_datos: number; motivos: string[] } | null;
  /** Preguntas 3 y 4 del filtro de calidad (datos duros que planean la salida total en una venta). */
  calidad?: { p3?: { estado: string | null; texto: string | null } | null; p4?: { estado: string | null; texto: string | null } | null; tamano?: { estado: string | null } | null; historial?: { estado: string | null } | null } | null;
  faltantes?: string[];
  motivos?: string[];
}

export interface LineaResumen { titulo: string; texto: string }

const n1 = (v: number) => (Math.round(v * 10) / 10).toString();

const SENAL: Record<string, string> = {
  NIVEL_PASADO: 'el precio está en un nivel donde ya rebotó antes',
  RSI_SOBREVENTA: 'el precio cayó demasiado rápido (sobreventa)',
  KONCORDE_BAJO_CERO: 'el dinero grande está saliendo (Koncorde bajo cero)',
  MOGALEF_BANDA_INFERIOR: 'el precio tocó el piso de su rango normal',
  REBOTE_SMA_100_200: 'el precio rebotó en su promedio de 100 o 200 días',
};

const MOTIVO_SALIDA_PCP: Record<string, (nivel: string | null) => string> = {
  senal_salida: () => 'hay una señal de salida técnica y solo tienes una compra: se propone vender el 100%',
  nivel_planeado: n => `el precio llegó a tu nivel de salida${n ? ` (${n})` : ''}: se propone vender`,
  stop: () => 'el precio tocó tu stop: se propone salir',
  salto_sesion: () => 'el precio subió más de 10% en la sesión y estás en ganancia: se propone vender (después de un alza así suele caer)',
  costo_promedio: () => 'el precio ya supera tu costo promedio: se propone la primera salida del 50%',
};

/** v171: motivo legible cuando la proyección no se pudo calcular: una consulta agotada no es «sin datos». */
export function motivoProyeccion(v: { motivo: string | null; avisos?: string[] } | null | undefined): string {
  if ((v?.avisos ?? []).some(a => /tiempo agotado/i.test(a))) return 'la consulta de datos se agotó: vuelve a correr la Oficina';
  return v?.motivo ?? 'faltan datos';
}
/** v171: si el P/E objetivo (histórico) es más del triple del P/E actual, la cifra de ganancia no es confiable. */
export function avisoProyeccion(v: { pe_objetivo: number | null; origen_pe: string | null; per: { per_actual: number | null } | null } | null | undefined): string | null {
  const a = v?.per?.per_actual;
  if (v?.pe_objetivo == null || v.origen_pe !== 'histórico' || a == null || a <= 0 || v.pe_objetivo <= 3 * a) return null;
  return `cifra poco confiable: el P/E promedio (${v.pe_objetivo.toFixed(0)}x) es más del triple del actual (${a.toFixed(0)}x)`;
}

/** v168: la razón de la decisión en una posición abierta o recompra. Solo redacta lo que el código ya calculó. */
function porQue(e: EntradaResumenSimple, relPer: string | null, g: number | null, minimo: number): LineaResumen | null {
  const d = e.decision;
  if (d === 'VENDER' || d === 'REDUCIR') {
    const razones: string[] = [];
    const sp = e.salida_pcp;
    if (sp?.exigida && sp.motivo === 'senal_salida' && sp.senales && sp.senales.length > 0) razones.push(`hay señal de salida y solo tienes una compra, se propone vender el 100%. Señal: ${sp.senales.join('; ')}`);
    else if (sp?.exigida) razones.push((MOTIVO_SALIDA_PCP[sp.motivo ?? '']?.(sp.nivel) ?? `una condición de salida de tu plan se cumple (${sp.exigida.decision}${sp.exigida.porcentaje !== null ? ` ${sp.exigida.porcentaje}%` : ''})`));
    if (e.salida?.exigida) razones.push(e.salida.exigida_detalle ? `se cumple una condición de salida de tu plan: ${e.salida.exigida_detalle}` : `hoy toca revisar una salida: ${e.salida.exigida}`);
    const p4 = e.calidad?.p4;
    if (p4?.estado === 'advertencia') {
      const m = /(\d+) con flujo de caja libre negativo y (\d+) con entrada neta/.exec(p4.texto ?? '');
      const neg = m ? Number(m[1]) : 0, ent = m ? Number(m[2]) : 0;
      const sinGanancias = e.salud_resumen === 'debil';
      // v171: la frase final depende del caso: sin ganancias, con flujo negativo o con flujo positivo (nunca decir «ganancias» si no las hay).
      const cierre = sinGanancias ? 'No genera ganancias ni efectivo y se sostiene con deuda o accionistas nuevos.'
        : neg > 0 ? 'Las ganancias se las come la deuda.'
        : 'Una parte grande de su efectivo entra por deuda o acciones nuevas y no solo por el negocio.';
      razones.push(m
        ? `su crecimiento no se financia solo (pregunta 4): en ${ent} de los últimos 3 años le entró por deuda o acciones más de la mitad de lo que genera de efectivo${neg > 0 ? ` y en ${neg} su flujo de caja libre salió negativo` : ''}. ${cierre}`
        : `su crecimiento no se financia solo (pregunta 4): depende de deuda o de nuevos accionistas. ${cierre}`);
    }
    const p3 = e.calidad?.p3;
    if (p3?.estado === 'incumple') razones.push(`no genera efectivo de forma consistente (pregunta 3): ${p3.texto ?? 'incumple'}`);
    return razones.length > 0 ? { titulo: 'Por qué se vende', texto: razones.map(r => r.replace(/[.\s]+$/, '')).join('. También: ') + '. Tú decides: la Oficina nunca vende sola.' } : null;
  }
  if (d === 'MANTENER') {
    const t: string[] = ['hoy no se cumple ninguna condición para vender'];
    if (e.salida_pcp?.nivel_ignorado) t.push(`el precio está en un nivel donde ya se frenó antes, pero tu posición no va en ganancia (costo promedio ${e.salida_pcp.costo ?? '—'}, precio ${e.salida_pcp.precio ?? '—'}): un nivel solo da venta con ganancia${e.salida_pcp.nivel_recompra ? '. Además estás 10% o más por debajo de tu costo promedio: es una oportunidad para considerar una recompra y promediar (lánzala con el ▶ de recompra; sigue sujeta a las reglas de siempre)' : ''}`);
    else if (e.salida_pcp && !e.salida_pcp.senal_salida) t.push('no hay señal de salida');
    if (e.calidad?.p3?.estado === 'cumple' || e.calidad?.p4?.estado === 'cumple') t.push('la empresa no falla ninguna pregunta de calidad');
    const r = e.recompra?.condicion;
    if (r && r.permitida === false && r.vigilancia_tp !== true) t.push('tampoco toca recomprar (el trade va ganando y no has vendido nada con ganancia)');
    return { titulo: 'Por qué se mantiene', texto: t.join(', ') + '.' };
  }
  if (d === 'RECOMPRAR') {
    const s = (e.recompra?.senales ?? []).map(x => SENAL[x]).filter((x): x is string => !!x);
    const t: string[] = [];
    if (s.length > 0) t.push(`hay señal de recompra: ${s.join('; ')}`);
    const c = e.recompra?.condicion;
    if (c?.permitida) t.push(c.en_perdida ? 'el trade va perdiendo, así que tu regla lo permite' : 'ya vendiste una parte con ganancia, así que tu regla lo permite');
    if (relPer === 'por_debajo') t.push('la acción está barata frente a su promedio');
    if (g !== null && g >= minimo) t.push(`la proyección rinde más de tu mínimo (${minimo}%)`);
    return t.length > 0 ? { titulo: 'Por qué se recompra', texto: t.join('; ') + '. Tú autorizas la operación.' } : null;
  }
  if (d === 'MANTENER_BAJO_VIGILANCIA') {
    const rv = e.revision;
    const t = rv?.resultado === 'revisar_venta_100'
      ? `la revisión semestral dice revisar la venta (${rv.motivos.join('; ') || 'rinde menos del mínimo'}). No se vende: queda en vigilancia y es de las primeras en venderse si necesitas liquidez.`
      : 'una revisión pide vigilarla, pero no obliga a vender: queda en vigilancia.';
    return { titulo: 'Por qué bajo vigilancia', texto: t };
  }
  return null;
}

export function resumenSimple(e: EntradaResumenSimple): { lineas: LineaResumen[]; resultado: string | null } {
  const L: LineaResumen[] = [];
  const minimo = e.minimo_anualizado_pct ?? 10;

  if (e.salud_resumen) {
    const t = e.salud_resumen === 'solida' ? 'gana dinero y le sobra efectivo'
      : e.salud_resumen === 'aceptable' ? 'gana dinero; el efectivo que le sobra no está del todo claro'
      : e.salud_resumen === 'debil' ? 'no está ganando dinero ni generando efectivo'
      : e.salud_resumen === 'mixta' ? 'una de sus cuentas sale en negativo'
      : null;
    if (t) L.push({ titulo: 'Empresa', texto: t + (e.fundamental?.puntaje != null ? ` (calificación ${e.fundamental.puntaje} de 100)` : '') + '.' });
  }

  const dv = e.dividendo;
  if (dv?.estado) {
    const t = dv.estado === 'paga_verde' ? 'hoy paga más que su promedio, así que por ese lado está barata'
      : dv.estado === 'paga_rojo' ? 'hoy paga menos que su promedio, así que por ese lado está cara'
      : dv.estado === 'no_paga' ? 'no paga dividendos' : null;
    if (t) L.push({ titulo: 'Dividendo', texto: t + '.' });
  }

  if (e.recompra) {
    const s = e.recompra.senales.map(x => SENAL[x]).filter((x): x is string => !!x);
    L.push({ titulo: 'Precio y señal técnica', texto: e.recompra.disparada && s.length > 0 ? `${s.join('; ')}, y eso da señal de recompra${e.recompra.condicion?.vigilancia_tp === true ? ', pero no se recompra: TP1, TP2 y TP3 están llenos (posición en vigilancia)' : ''}.` : 'ninguna señal técnica de recompra está activa.' });
  }

  const p = e.per;
  if (p && p.actual != null && p.promedio != null && p.relacion) {
    L.push({ titulo: 'Valuación', texto: `hoy la acción cuesta ${n1(p.actual)} veces lo que gana al año y su promedio es ${n1(p.promedio)}. ${p.relacion === 'por_debajo' ? 'Está barata.' : 'Está cara.'}` });
  }

  const g = e.ganancia_anualizada_pct;
  if (g != null && e.portafolio === 'PLP' && e.dividendo_anual_pct != null) {
    // v175 (decisión de Jaime, 14-dic): en PLP un solo porcentaje: precio + dividendos de los últimos 12 meses. Solo informativo.
    const tot = g + e.dividendo_anual_pct;
    L.push({ titulo: 'Proyección', texto: `con las cuentas de la Oficina, en 3 años ${tot < 0 ? `perderías un ${n1(Math.abs(tot))}% al año` : `ganarías un ${n1(tot)}% al año`} sumando precio (${n1(g)}%) y dividendos (${n1(e.dividendo_anual_pct)}%). Es solo informativo.` });
  } else if (g != null) {
    L.push({ titulo: 'Proyección', texto: `con las cuentas de la Oficina, en 3 años ${g < 0 ? `perderías un ${n1(Math.abs(g))}% al año` : `ganarías un ${n1(g)}% al año`}, y tu mínimo para comprar es ganar ${minimo}%${g >= minimo ? ': sí lo cumple.' : '.'}${e.proyeccion_aviso ? ` (${e.proyeccion_aviso}.)` : ''}` });
  }

  // v174: con dividendos (PMP: los dos números; PLP: el total). El mínimo sigue midiéndose con el precio.
  if (g != null && e.dividendo_anual_pct != null && e.portafolio === 'PMP') {
    const tot = g + e.dividendo_anual_pct;
    L.push({ titulo: 'Con dividendos', texto: `sumando lo que paga de dividendos en 12 meses (${n1(e.dividendo_anual_pct)}% del precio), el rendimiento sería de ${n1(tot)}% al año${e.portafolio === 'PMP' ? '. El mínimo de ' + minimo + '% se sigue midiendo solo con el precio' : '. Es solo informativo'}.` });
  }

  if (g == null && e.proyeccion_motivo) L.push({ titulo: 'Proyección', texto: `no se pudo calcular (${e.proyeccion_motivo}).` });

  const s = e.salida;
  if (s) {
    const plan = s.exigida
      ? `hoy toca revisar una salida: ${s.exigida}`
      : s.siguiente === null ? 'ya no quedan salidas por hacer'
      : `llevas ${s.hechas ?? 0} de ${s.total ?? '—'} salidas; la siguiente es en el precio ${s.nivel ?? 'sin nivel planeado'}${s.distancia ? ` (${s.distancia})` : ''}. Hoy no se cumple ninguna condición para salir.`;
    L.push({ titulo: 'Plan de salida', texto: plan });
  }

  const rv = e.revision;
  if (rv) {
    const texto = rv.resultado === 'revisar_venta_100'
      ? `toca REVISAR LA VENTA DEL 100% (la decides tú, nunca es automática): ${rv.motivos.join('; ') || 'se cumple una condición de salida'}.${rv.deterioros < 2 ? ' No es urgente: la empresa no pierde fundamentales; si necesitas liquidez, es de las primeras candidatas a vender.' : ''}`
      : rv.resultado === 'mantener'
        ? `todo en orden: rinde ${rv.anualizado_pct ?? '—'}% al año (mínimo ${rv.minimo_pct}%) y la empresa no pierde fundamentales.`
        : `no se pudo concluir${rv.motivos.length > 0 ? `: ${rv.motivos.join('; ')}` : ''}${rv.sin_datos > 0 ? ` (${rv.sin_datos} de 4 revisiones de la empresa sin datos)` : ''}.`;
    L.push({ titulo: 'Revisión semestral', texto });
  }

  let resultado: string | null = null;
  if (e.decision) {
    const cara = p?.relacion === 'por_encima';
    const corta = g != null && g < minimo;
    const motivo = e.decision === 'ESPERAR' && (cara || corta)
      ? 'Todo lo demás puede ir bien, pero el precio está caro. Si baja o la empresa gana más, la respuesta puede cambiar.'
      : e.decision === 'ESPERAR' ? 'Todavía no se juntan las condiciones para comprar.'
      : e.decision === 'RECOMPRAR' || e.decision === 'COMPRAR' ? 'Se cumplen las condiciones; tú autorizas la operación.'
      : e.decision === 'NO_RECOMPRAR' ? 'Una regla de recompra no se cumple.'
      : e.decision === 'NO_COMPRAR' || e.decision === 'BLOQUEADO' ? 'Una regla obligatoria lo impide.'
      : e.decision === 'NO_EVALUABLE' ? 'Falta un dato para decidir; la Oficina no adivina.'
      : '';
    resultado = `${e.decision}${motivo ? '. ' + motivo : '.'}`;
    L.push({ titulo: 'Resultado', texto: resultado });
    // v168: en TODA decisión de posición (vender, mantener, recomprar, bajo vigilancia) se dice por qué, en palabras simples
    const pq = porQue(e, p?.relacion ?? null, g ?? null, minimo);
    if (pq) L.push(pq);
    else if (e.tipo_evaluacion !== 'posicion_abierta' && e.tipo_evaluacion !== 'recompra') {
      // v173: también en las decisiones de entrada (Watchlist): comprar, esperar y no comprar dicen por qué.
      const rz = razonesEntrada({ decision: e.decision, portafolio: e.portafolio ?? null, tamano: e.calidad?.tamano ?? null, historial: e.calidad?.historial ?? null, p3: e.calidad?.p3 ?? null, salud_resumen: e.salud_resumen ?? null, dividendo_estado: e.dividendo?.estado ?? null, per_relacion: p?.relacion ?? null, ganancia_pct: g ?? null, minimo, entrada: e.entrada ?? null });
      const unir = (xs: string[]) => xs.map(x => x.replace(/[.\s]+$/, '')).join('. También: ') + '.';
      if (e.decision === 'NO_COMPRAR' || e.decision === 'BLOQUEADO') {
        const b = rz.filter(x => x.bloquea).map(x => x.largo);
        L.push({ titulo: 'Por qué no se compra', texto: b.length > 0 ? unir(b) : 'una regla obligatoria lo impide (mira el detalle técnico para ver cuál).' });
      } else if (e.decision === 'ESPERAR') {
        if (rz.length > 0) L.push({ titulo: 'Por qué espera', texto: unir(rz.map(x => x.largo)) });
      } else if (e.decision === 'COMPRAR') {
        const en = e.entrada;
        L.push({ titulo: 'Por qué se compra', texto: `se cumplen las reglas obligatorias${en ? ` y hay ${en.cumplidas} señal(es) técnica(s) de entrada (se piden ${en.minimas ?? '—'})` : ''}. Tú autorizas la operación.` });
      }
    }
    if (e.decision === 'NO_EVALUABLE') {
      const por = [...(e.faltantes ?? []).slice(0, 3), ...(e.motivos ?? []).slice(0, 2)];
      L.push({ titulo: 'Por qué no se pudo evaluar', texto: por.length > 0 ? por.join(' · ') : 'la corrida no guardó el motivo; vuelve a correr el ▶ y, si se repite, revisa el detalle técnico.' });
    }
  }

  if (e.recompra?.condicion?.vigilancia_tp === true) {
    L.push({ titulo: 'Marca de vigilancia', texto: 'TP1, TP2 y TP3 de este trade están llenos: ya no hay más recompras (posición en vigilancia).' });
  }
  const c = e.recompra?.condicion;
  if (c && c.permitida !== null && c.vigilancia_tp !== true) {
    const frenos = e.decision === 'ESPERAR' && (p?.relacion === 'por_encima' || (g != null && g < minimo));
    L.push({ titulo: 'Tu regla', texto: c.permitida
      ? `${c.en_perdida ? 'como el trade va perdiendo, recomprar está permitido' : 'como ya vendiste una parte con ganancia, recomprar está permitido'}${frenos ? '. Pero la valuación sigue frenando la compra.' : '.'}`
      : 'el trade va ganando y no has vendido nada con ganancia, así que no se recompra.' });
  }
  return { lineas: L, resultado };
}
