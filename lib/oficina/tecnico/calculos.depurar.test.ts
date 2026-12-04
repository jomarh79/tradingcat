import { describe, it, expect } from 'vitest';
import { depurarVelasIncoherentes, validarVelas } from './calculos';
import type { Candle } from './tipos';

const vela = (i: number, extra: Partial<Candle> = {}): Candle => ({ time: 1_600_000_000 + i * 86400, open: 10, high: 11, low: 9, close: 10, volume: 100, ...extra });
const serie = (n: number) => Array.from({ length: n }, (_, i) => vela(i));

describe('depurarVelasIncoherentes', () => {
  it('quita una vela antigua incoherente y la declara', () => {
    const v = serie(100); v[20] = vela(20, { high: 8 });
    const r = depurarVelasIncoherentes(v);
    expect(r.velas).toHaveLength(99);
    expect(r.descartadas).toHaveLength(1);
    expect(validarVelas(r.velas)).toBeNull();
  });
  it('no toca la serie si la vela mala es reciente', () => {
    const v = serie(100); v[95] = vela(95, { high: 8 });
    expect(depurarVelasIncoherentes(v).velas).toHaveLength(100);
  });
  it('no toca la serie si hay más de 3 malas', () => {
    const v = serie(100); for (const i of [5, 6, 7, 8]) v[i] = vela(i, { high: 8 });
    expect(depurarVelasIncoherentes(v).descartadas).toHaveLength(0);
  });
  it('serie sana queda igual', () => {
    expect(depurarVelasIncoherentes(serie(50)).descartadas).toHaveLength(0);
  });
});
