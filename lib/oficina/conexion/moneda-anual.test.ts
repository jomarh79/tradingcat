import { describe, it, expect } from 'vitest';
import { unaFilaPorAnio, monedaDeFila } from './moneda-anual';

describe('unaFilaPorAnio', () => {
  it('elige la fila USD por año, sin importar el orden (caso ASML)', () => {
    const f = [
      { fiscalYear: 2024, currency: 'EUR', v: 28.26 }, { fiscalYear: 2024, currency: 'USD', v: 33.1 },
      { fiscalYear: 2025, currency: 'USD', v: 38.26 }, { fiscalYear: 2025, currency: 'EUR', v: 32.67 },
    ];
    expect(unaFilaPorAnio(f).map(x => x.v)).toEqual([33.1, 38.26]);
  });
  it('sin USD conserva la primera; un solo registro queda igual', () => {
    expect(unaFilaPorAnio([{ fiscalYear: 2024, currency: 'EUR', v: 1 }, { fiscalYear: 2024, currency: 'GBP', v: 2 }]).map(x => x.v)).toEqual([1]);
    expect(unaFilaPorAnio([{ fiscalYear: 2024, v: 5 }]).map(x => x.v)).toEqual([5]);
  });
  it('moneda ausente cuenta como USD', () => {
    expect(monedaDeFila({})).toBe('USD');
    expect(monedaDeFila({ currency: 'eur' })).toBe('EUR');
  });
});
