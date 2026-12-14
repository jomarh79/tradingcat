// v155: arma el «en palabras simples» desde el detalle de una corrida (mismo armado que app/oficina/page.tsx), para mostrarlo en Trades abiertos.
import type { CorridaDetalle } from '@/lib/oficina/conexion/corridas-lectura';
import { resumenSimple, motivoProyeccion, avisoProyeccion } from '@/lib/oficina/resumen-simple';

const distanciaANivel = (precio: string | null, nivel: string | null): string | null => {
  const p = Number(precio), n = Number(nivel);
  if (!precio || !nivel || !isFinite(p) || !isFinite(n) || p <= 0) return null;
  const pct = ((n - p) / p) * 100;
  return pct > 0 ? `faltan +${pct.toFixed(1)}% para llegar al nivel` : `ya pasó el nivel por ${Math.abs(pct).toFixed(1)}%`;
};

export function resumenDeDetalle(d: CorridaDetalle) {
  const fund = d.agentes.find(a => a.agente === 'fundamental');
  return resumenSimple({
    decision: d.corrida.decision, tipo_evaluacion: d.corrida.tipo_evaluacion, portafolio: d.corrida.portafolio_codigo, entrada: d.entrada_pcp ? { confirmada: d.entrada_pcp.confirmada, minimas: d.entrada_pcp.senales_minimas, cumplidas: d.entrada_pcp.cumplidas.length } : null,
    fundamental: fund ? { veredicto: fund.veredicto, puntaje: fund.puntaje } : null,
    salud_resumen: d.salud_financiera?.resumen ?? null,
    dividendo: d.dividendo_pmp ? { estado: d.dividendo_pmp.estado, actual: d.dividendo_pmp.rendimiento_actual, promedio: d.dividendo_pmp.rendimiento_promedio } : null,
    recompra: d.recompra ? { disparada: d.recompra.disparada, senales: d.recompra.senales_cumplidas, condicion: d.recompra.condicion ?? null } : null,
    per: d.valuacion?.per ? { actual: d.valuacion.per.per_actual, promedio: d.valuacion.per.per_promedio, relacion: d.valuacion.per.relacion } : null,
    ganancia_anualizada_pct: d.valuacion?.ganancia_anualizada_pct ?? null, dividendo_anual_pct: d.dividendo_anual?.pct ?? null,
    salida: d.salida_pmp ? { hechas: d.salida_pmp.hechas, total: d.salida_pmp.total_salidas, siguiente: d.salida_pmp.siguiente, nivel: d.salida_pmp.nivel_siguiente, distancia: distanciaANivel(d.salida_pmp.precio_actual, d.salida_pmp.nivel_siguiente), exigida: d.salida_pmp.exigida ? `${d.salida_pmp.exigida.decision}${d.salida_pmp.exigida.porcentaje !== null ? ` ${d.salida_pmp.exigida.porcentaje}%` : ''}` : null, exigida_detalle: d.salida_pmp.exigida?.detalle ?? null } : null,
    revision: d.revision_pmp11 ? { resultado: d.revision_pmp11.resultado, anualizado_pct: d.revision_pmp11.anualizado_pct, minimo_pct: d.revision_pmp11.minimo_pct, deterioros: d.revision_pmp11.deterioros, sin_datos: d.revision_pmp11.sin_datos, motivos: d.revision_pmp11.motivos } : null,
    proyeccion_motivo: d.valuacion && d.valuacion.ganancia_anualizada_pct === null ? motivoProyeccion(d.valuacion) : null,
            proyeccion_aviso: avisoProyeccion(d.valuacion),
    salida_pcp: d.salida_pcp ? { motivo: d.salida_pcp.motivo, nivel: d.salida_pcp.nivel_alcanzado, exigida: d.salida_pcp.exigida ? { decision: d.salida_pcp.exigida.decision, porcentaje: d.salida_pcp.exigida.porcentaje } : null, senal_salida: d.salida_pcp.senal_salida, nivel_ignorado: d.salida_pcp.senal_nivel_ignorada, nivel_recompra: d.salida_pcp.senal_nivel_recompra, senales: d.salida_pcp.senales_salida, costo: d.salida_pcp.costo_promedio, precio: d.salida_pcp.precio_actual } : null,
    calidad: d.calidad_empresa ? { p3: d.calidad_empresa.fcf_consistente, p4: d.calidad_empresa.autofinanciado, tamano: d.calidad_empresa.tamano_regla, historial: d.calidad_empresa.historial_regla } : null,
    faltantes: [...d.datos_faltantes, ...d.datos_vencidos.map(x => `vencido: ${x}`)],
    motivos: d.motivos.map(m => `${m.codigo}: ${m.detalle}`),
  });
}
