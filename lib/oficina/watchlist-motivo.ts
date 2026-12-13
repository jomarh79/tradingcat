// v173: etiqueta corta de la Watchlist a partir de la corrida guardada. Reusa los lectores de /oficina sobre los pedazos de `referencias` que hacen falta.
import { calidadEmpresaDe, valuacionDe, entradaPcpDe, saludFinancieraDe, dividendoPmpDe } from './conexion/corridas-lectura';
import { etiquetaWatchlist } from './razones-entrada';

export interface PedazosReferencias {
  calidad_empresa?: unknown; valuacion_modelo?: unknown; valuacion_informativa?: unknown; entrada_pcp?: unknown; salud_financiera?: unknown; dividendo_pmp?: unknown;
}

export function etiquetaDeCorrida(decision: string | null, portafolio: string | null, p: PedazosReferencias): string | null {
  const ref = Object.fromEntries(Object.entries(p).filter(([, v]) => v !== null && v !== undefined)) as Record<string, unknown>;
  const cal = calidadEmpresaDe(ref);
  const val = valuacionDe(ref);
  const ent = entradaPcpDe(ref);
  const sal = saludFinancieraDe(ref);
  const div = dividendoPmpDe(ref);
  return etiquetaWatchlist({
    decision, portafolio,
    tamano: cal?.tamano_regla ?? null, historial: cal?.historial_regla ?? null, p3: cal?.fcf_consistente ?? null,
    salud_resumen: sal?.resumen ?? null, dividendo_estado: div?.estado ?? null,
    per_relacion: val?.per?.relacion ?? null, ganancia_pct: val?.ganancia_anualizada_pct ?? null,
    entrada: ent ? { confirmada: ent.confirmada, minimas: ent.senales_minimas, cumplidas: ent.cumplidas.length } : null,
  });
}
