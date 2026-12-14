import { describe, it, expect } from 'vitest';
import { razonesEntrada, etiquetaWatchlist } from './razones-entrada';
import { edadCorrida } from './edad-corrida';
import { etiquetaDeCorrida } from './watchlist-motivo';

describe('razones de entrada', () => {
  it('PMP: valuación cara y rinde poco → NO_COMPRAR con motivo principal y +1', () => {
    const e = { decision: 'NO_COMPRAR', portafolio: 'PMP', per_relacion: 'por_encima', ganancia_pct: -3.6, minimo: 10 };
    expect(razonesEntrada(e).map(r => r.corto)).toEqual(['Valuación cara', 'Rinde -4% (mín. 10%)']);
    expect(etiquetaWatchlist(e)).toBe('Valuación cara +1');
  });
  it('PCP: la valuación no bloquea; sí el tamaño y el flujo; ESPERAR dice cuántas señales hay', () => {
    expect(razonesEntrada({ decision: 'NO_COMPRAR', portafolio: 'PCP', per_relacion: 'por_encima' })).toEqual([]);
    expect(etiquetaWatchlist({ decision: 'NO_COMPRAR', portafolio: 'PCP', tamano: { estado: 'incumple' }, p3: { estado: 'incumple' } })).toBe('Empresa pequeña +1');
    expect(etiquetaWatchlist({ decision: 'ESPERAR', portafolio: 'PCP', entrada: { confirmada: false, minimas: 2, cumplidas: 1 } })).toBe('1 de 2 señales');
  });
  it('PMP ESPERAR sin otra razón: sin señal de entrada; COMPRAR y NO_EVALUABLE sin etiqueta; NO_COMPRAR sin causa conocida: regla obligatoria', () => {
    expect(etiquetaWatchlist({ decision: 'ESPERAR', portafolio: 'PMP' })).toBe('Sin señal de entrada');
    expect(etiquetaWatchlist({ decision: 'COMPRAR', portafolio: 'PCP' })).toBeNull();
    expect(etiquetaWatchlist({ decision: 'NO_EVALUABLE', portafolio: 'PCP' })).toBeNull();
    expect(etiquetaWatchlist({ decision: 'NO_COMPRAR', portafolio: 'PCP' })).toBe('Regla obligatoria');
  });
  it('salud PMP con una medida negativa bloquea; en PCP no', () => {
    expect(etiquetaWatchlist({ decision: 'NO_COMPRAR', portafolio: 'PMP', salud_resumen: 'mixta' })).toBe('Sin ganancias o flujo');
    expect(razonesEntrada({ decision: 'ESPERAR', portafolio: 'PCP', salud_resumen: 'mixta' })).toEqual([]);
  });
  it('lee los pedazos guardados de la corrida', () => {
    const cal = { tamano: 'pequena', tamano_regla: { estado: 'incumple', texto: 'x' }, historial_regla: { estado: 'cumple', texto: 'y' }, fcf_consistente: { estado: 'cumple', texto: 'z', anios: [], positivos: 5, ttm: 1, metrica: 'fcf' }, autofinanciado: { estado: 'cumple', texto: '' }, avisos: [] };
    expect(etiquetaDeCorrida('NO_COMPRAR', 'PCP', { calidad_empresa: cal })).toBe('Empresa pequeña');
    expect(etiquetaDeCorrida('ESPERAR', 'PCP', { entrada_pcp: { confirmada: false, senales_minimas: 2, cumplidas: [{ id: 'NIVEL_PASADO', detalle: '' }] } })).toBe('1 de 2 señales');
  });
});

describe('antigüedad de la corrida', () => {
  const ahora = Date.parse('2026-12-11T12:00:00Z');
  const hace = (d: number) => new Date(ahora - d * 86_400_000).toISOString();
  it('colores por días', () => {
    expect(edadCorrida(hace(0), ahora)).toEqual({ texto: 'hoy', nivel: 'normal' });
    expect(edadCorrida(hace(7), ahora)?.nivel).toBe('normal');
    expect(edadCorrida(hace(8), ahora)?.nivel).toBe('blanco');
    expect(edadCorrida(hace(14), ahora)?.nivel).toBe('blanco');
    expect(edadCorrida(hace(15), ahora)?.nivel).toBe('amarillo');
    expect(edadCorrida(hace(30), ahora)?.nivel).toBe('amarillo');
    expect(edadCorrida(hace(31), ahora)).toEqual({ texto: 'hace 31 d', nivel: 'rojo' });
    expect(edadCorrida(null, ahora)).toBeNull();
  });
});

import { chipRendimiento } from './rendimiento-chip';
import { calcularDividendoAnual } from './conexion/dividendo-anual';

describe('v174: rendimiento con dividendos', () => {
  it('PCP solo precio; PMP los dos; PLP un solo total', () => {
    expect(chipRendimiento('PCP', 8.04, 3)?.texto).toBe('8%');
    expect(chipRendimiento('PMP', 7, 4)?.texto).toBe('7% · 11% c/div');
    expect(chipRendimiento('PMP', 7, 4)?.verde).toBe(false);      // el mínimo se mide solo con el precio
    expect(chipRendimiento('PMP', 12, 4)?.verde).toBe(true);
    expect(chipRendimiento('PLP', 7, 4)?.texto).toBe('11% c/div');
    expect(chipRendimiento('PLP', 7, null)?.texto).toBe('7% sin div.');
    expect(chipRendimiento('PMP', null, 4)).toBeNull();
    expect(chipRendimiento('ETF', 7, 4)).toBeNull();
  });
  it('dividendo de 12 meses: suma de los pagos de los últimos 365 días entre el cierre', () => {
    const ahora = '2026-12-11T12:00:00.000Z';
    const r = calcularDividendoAnual({ ahora, precio: 100, dividendos: [{ date: '2025-12-20', amount: 1 }, { date: '2026-03-20', amount: 1 }, { date: '2026-06-20', amount: 1 }, { date: '2026-09-20', amount: 1 }, { date: '2025-09-01', amount: 5 }] });
    expect(r.estado).toBe('ok'); expect(r.pagos_12m).toBe(4); expect(r.pct).toBeCloseTo(4, 6);
    expect(calcularDividendoAnual({ ahora, precio: 100, dividendos: [{ date: '2024-01-01', amount: 1 }] }).estado).toBe('sin_dividendos');
    expect(calcularDividendoAnual({ ahora, precio: 100, dividendos: null }).estado).toBe('sin_datos');
    expect(calcularDividendoAnual({ ahora, precio: null, dividendos: [] }).estado).toBe('sin_datos');
  });
});
