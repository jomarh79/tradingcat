import { describe, it, expect } from 'vitest';
import { razonesEntrada } from './razones-entrada';

describe('razones de entrada', () => {
  it('PMP: valuación cara y rinde poco', () => {
    const e = { decision: 'NO_COMPRAR', portafolio: 'PMP', per_relacion: 'por_encima', ganancia_pct: -3.6, minimo: 10 };
    expect(razonesEntrada(e).map(r => r.corto)).toEqual(['Valuación cara', 'Rinde -4% (mín. 10%)']);
  });
  it('PCP: la valuación no bloquea; sí el tamaño y el flujo; ESPERAR cuenta las señales', () => {
    expect(razonesEntrada({ decision: 'NO_COMPRAR', portafolio: 'PCP', per_relacion: 'por_encima' })).toEqual([]);
    expect(razonesEntrada({ decision: 'NO_COMPRAR', portafolio: 'PCP', tamano: { estado: 'incumple' }, p3: { estado: 'incumple' } }).map(r => r.corto)).toEqual(['Empresa pequeña', 'Flujo de caja (P3)']);
    expect(razonesEntrada({ decision: 'ESPERAR', portafolio: 'PCP', entrada: { confirmada: false, minimas: 2, cumplidas: 1 } })[0]?.corto).toBe('1 de 2 señales');
  });
  it('PMP ESPERAR sin otra razón: sin señal de entrada; la salud PMP bloquea y en PCP no', () => {
    expect(razonesEntrada({ decision: 'ESPERAR', portafolio: 'PMP' })[0]?.corto).toBe('Sin señal de entrada');
    expect(razonesEntrada({ decision: 'NO_COMPRAR', portafolio: 'PMP', salud_resumen: 'mixta' })[0]?.corto).toBe('Sin ganancias o flujo');
    expect(razonesEntrada({ decision: 'ESPERAR', portafolio: 'PCP', salud_resumen: 'mixta' })).toEqual([]);
  });
});

import { calcularDividendoAnual } from './conexion/dividendo-anual';

describe('v174: rendimiento con dividendos', () => {
  it('dividendo de 12 meses: suma de los pagos de los últimos 365 días entre el cierre', () => {
    const ahora = '2026-12-11T12:00:00.000Z';
    const r = calcularDividendoAnual({ ahora, precio: 100, dividendos: [{ date: '2025-12-20', amount: 1 }, { date: '2026-03-20', amount: 1 }, { date: '2026-06-20', amount: 1 }, { date: '2026-09-20', amount: 1 }, { date: '2025-09-01', amount: 5 }] });
    expect(r.estado).toBe('ok'); expect(r.pagos_12m).toBe(4); expect(r.pct).toBeCloseTo(4, 6);
    expect(calcularDividendoAnual({ ahora, precio: 100, dividendos: [{ date: '2024-01-01', amount: 1 }] }).estado).toBe('sin_dividendos');
    expect(calcularDividendoAnual({ ahora, precio: 100, dividendos: null }).estado).toBe('sin_datos');
    expect(calcularDividendoAnual({ ahora, precio: null, dividendos: [] }).estado).toBe('sin_datos');
  });
});
