// v137: resumen "en palabras simples" de una corrida. Solo redacta lo que el código ya calculó (no decide nada, no usa IA).
// Cada línea aparece únicamente si existe el dato; nunca se inventa.

export interface EntradaResumenSimple {
  decision: string | null;
  tipo_evaluacion: string | null;
  fundamental?: { veredicto: string | null; puntaje: number | null } | null;
  salud_resumen?: string | null;
  dividendo?: { estado: string | null; actual: number | null; promedio: number | null } | null;
  recompra?: { disparada: boolean; senales: string[]; condicion?: { permitida: boolean | null; en_perdida: boolean | null; vigilancia_tp?: boolean } | null } | null;
  per?: { actual: number | null; promedio: number | null; relacion: string | null } | null;
  ganancia_anualizada_pct?: number | null;
  minimo_anualizado_pct?: number;
  /** Si hay modelo de valuación pero no se pudo calcular la ganancia anualizada: el motivo que dio el código. */
  proyeccion_motivo?: string | null;
  /** Plan de salidas de PMP (posición abierta). */
  salida?: { hechas: number | null; total: number | null; siguiente: number | null; nivel: string | null; distancia: string | null; exigida: string | null } | null;
  /** Revisión semestral PMP-11 calculada en la corrida (PMP con posición). */
  revision?: { resultado: string; anualizado_pct: number | null; minimo_pct: number; deterioros: number; sin_datos: number; motivos: string[] } | null;
  /** Preguntas 3 y 4 del filtro de calidad (datos duros que planean la salida total en una venta). */
  calidad?: { p3?: { estado: string | null; texto: string | null } | null; p4?: { estado: string | null; texto: string | null } | null } | null;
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
    L.push({ titulo: 'Precio y señal técnica', texto: e.recompra.disparada && s.length > 0 ? `${s.join('; ')}, y eso da señal de recompra.` : 'ninguna señal técnica de recompra está activa.' });
  }

  const p = e.per;
  if (p && p.actual != null && p.promedio != null && p.relacion) {
    L.push({ titulo: 'Valuación', texto: `hoy la acción cuesta ${n1(p.actual)} veces lo que gana al año y su promedio es ${n1(p.promedio)}. ${p.relacion === 'por_debajo' ? 'Está barata.' : 'Está cara.'}` });
  }

  const g = e.ganancia_anualizada_pct;
  if (g != null) {
    L.push({ titulo: 'Proyección', texto: `con las cuentas de la Oficina, en 3 años ${g < 0 ? `perderías un ${n1(Math.abs(g))}% al año` : `ganarías un ${n1(g)}% al año`}, y tu mínimo para comprar es ganar ${minimo}%${g >= minimo ? ': sí lo cumple.' : '.'}` });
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
    // v167: en una venta, decir en palabras simples cuál pregunta de calidad la causó (la 3 o la 4)
    if ((e.decision === 'VENDER' || e.decision === 'REDUCIR') && e.calidad) {
      const razones: string[] = [];
      const p4 = e.calidad.p4;
      if (p4?.estado === 'advertencia') {
        const m = /(\d+) con flujo de caja libre negativo y (\d+) con entrada neta/.exec(p4.texto ?? '');
        const neg = m ? Number(m[1]) : 0, ent = m ? Number(m[2]) : 0;
        razones.push(m
          ? `su crecimiento no se financia solo (pregunta 4): en ${ent} de los últimos 3 años le entró por deuda o acciones más de la mitad de lo que genera de efectivo${neg > 0 ? ` y en ${neg} su flujo de caja libre salió negativo` : ''}. Las ganancias se las come la deuda.`
          : 'su crecimiento no se financia solo (pregunta 4): depende de deuda o de nuevos accionistas. Las ganancias se las come la deuda.');
      }
      const p3 = e.calidad.p3;
      if (p3?.estado === 'incumple') razones.push(`no genera efectivo de forma consistente (pregunta 3): ${p3.texto ?? 'incumple'}`);
      if (razones.length > 0) L.push({ titulo: 'Por qué se vende', texto: razones.join(' Además, ') });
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
