// v173: razones por las que una acción de la Watchlist (corrida de entrada) se compra, espera o no se compra. Solo redacta lo que el código ya calculó; no decide nada ni usa IA.
// Las usan el resumen en palabras simples (línea «Por qué…») y la etiqueta corta junto al icono de la Watchlist.

export interface EntradaRazones {
  decision: string | null;
  /** 'PCP' | 'PMP' | otro. La salud financiera, el dividendo, la valuación y el 10% anualizado bloquean solo en PMP. */
  portafolio: string | null;
  tamano?: { estado: string | null } | null;
  historial?: { estado: string | null } | null;
  p3?: { estado: string | null } | null;
  salud_resumen?: string | null;
  dividendo_estado?: string | null;
  per_relacion?: string | null;
  ganancia_pct?: number | null;
  minimo?: number;
  /** Señales técnicas de entrada (solo PCP las guarda): cuántas hay y cuántas se piden. */
  entrada?: { confirmada: boolean; minimas: number | null; cumplidas: number } | null;
}

export interface Razon { corto: string; largo: string; bloquea: boolean }

export function razonesEntrada(e: EntradaRazones): Razon[] {
  const r: Razon[] = [];
  const pmp = e.portafolio === 'PMP';
  const minimo = e.minimo ?? 10;
  if (e.tamano?.estado === 'incumple') r.push({ corto: 'Empresa pequeña', largo: 'la empresa es demasiado pequeña (PCP y PMP solo compran empresas grandes o mega)', bloquea: true });
  if (e.historial?.estado === 'incumple') r.push({ corto: 'Menos de 5 años en bolsa', largo: 'lleva menos de 5 años en bolsa', bloquea: true });
  if (e.p3?.estado === 'incumple') r.push({ corto: 'Flujo de caja (P3)', largo: 'no genera efectivo de forma consistente (pregunta 3)', bloquea: true });
  if (pmp && (e.salud_resumen === 'debil' || e.salud_resumen === 'mixta')) r.push({ corto: 'Sin ganancias o flujo', largo: 'no gana dinero o no genera efectivo, y en PMP las dos cosas son obligatorias', bloquea: true });
  if (pmp && e.dividendo_estado === 'no_paga') r.push({ corto: 'No paga dividendos', largo: 'no paga dividendos (PMP exige que los pague; podría ir en PCP)', bloquea: true });
  if (pmp && e.dividendo_estado === 'paga_rojo') r.push({ corto: 'Dividendo caro', largo: 'su dividendo rinde menos que su promedio, o sea que por ese lado está cara', bloquea: true });
  if (pmp && e.per_relacion === 'por_encima') r.push({ corto: 'Valuación cara', largo: 'la acción está cara frente a su promedio de 5 años', bloquea: true });
  if (pmp && e.ganancia_pct != null && e.ganancia_pct < minimo) r.push({ corto: `Rinde ${Math.round(e.ganancia_pct)}% (mín. ${minimo}%)`, largo: `la proyección a 3 años rinde ${Math.round(e.ganancia_pct * 10) / 10}% al año y tu mínimo es ${minimo}%`, bloquea: true });
  if (e.entrada && !e.entrada.confirmada) {
    const m = e.entrada.minimas;
    r.unshift({ corto: m != null ? `${e.entrada.cumplidas} de ${m} señales` : 'Faltan señales', largo: `todavía faltan señales técnicas de entrada${m != null ? ` (hay ${e.entrada.cumplidas} y se piden ${m})` : ''}`, bloquea: false });
  }
  const d = (e.decision ?? '').toUpperCase();
  if (r.length === 0 && d === 'ESPERAR' && pmp) r.push({ corto: 'Sin señal de entrada', largo: 'no hay señal técnica de entrada suficiente', bloquea: false });
  return r;
}

/** Etiqueta corta para la Watchlist: ESPERAR/VIGILAR dicen qué falta; NO_COMPRAR/BLOQUEADO el motivo principal (+N si hay más). COMPRAR y NO_EVALUABLE no llevan. */
export function etiquetaWatchlist(e: EntradaRazones): string | null {
  const d = (e.decision ?? '').toUpperCase();
  const r = razonesEntrada(e);
  if (d === 'ESPERAR' || d === 'VIGILAR') return r.length === 0 ? null : r.slice(0, 2).map(x => x.corto).join(' · ');
  if (d === 'NO_COMPRAR' || d === 'BLOQUEADO') {
    const b = r.filter(x => x.bloquea);
    if (b.length === 0) return 'Regla obligatoria';
    return b.length > 1 ? `${b[0]!.corto} +${b.length - 1}` : b[0]!.corto;
  }
  return null;
}
