import { describe, it, expect } from 'vitest';
import { valuacionDe } from './corridas-lectura';

describe('valuacionDe (v142)', () => {
  const modelo = { modelo: { anios: 3, pe_objetivo: 29.1, eps: 3.03, precio_objetivo: 88.26, ganancia_anualizada_pct: -5.27 } };
  it('lee la valuación informativa de una posición abierta', () => {
    expect(valuacionDe({ valuacion_informativa: modelo })?.pe_objetivo).toBe(29.1);
  });
  it('la de la corrida de compra tiene prioridad', () => {
    expect(valuacionDe({ valuacion_modelo: modelo, valuacion_informativa: { modelo: { pe_objetivo: 1 } } })?.pe_objetivo).toBe(29.1);
  });
  it('sin ninguna devuelve null', () => { expect(valuacionDe({})).toBeNull(); });
});
