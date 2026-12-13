// v173: antigüedad de la última corrida de la Watchlist: gris hasta 7 días, blanco hasta 14, amarillo hasta 30, rojo después.
export type NivelEdad = 'normal' | 'blanco' | 'amarillo' | 'rojo';
export const COLOR_EDAD: Record<NivelEdad, string> = { normal: '#666', blanco: '#fff', amarillo: '#eab308', rojo: '#ef4444' };

export function edadCorrida(iniciada_at: string | null | undefined, ahora: number = Date.now()): { texto: string; nivel: NivelEdad } | null {
  const t = iniciada_at ? Date.parse(iniciada_at) : NaN;
  if (!Number.isFinite(t)) return null;
  const dias = Math.max(0, Math.floor((ahora - t) / 86_400_000));
  const nivel: NivelEdad = dias <= 7 ? 'normal' : dias <= 14 ? 'blanco' : dias <= 30 ? 'amarillo' : 'rojo';
  return { texto: dias === 0 ? 'hoy' : `hace ${dias} d`, nivel };
}
