import { describe, it, expect } from 'vitest';
import { colorFechaApertura as c, tipoPortafolioFecha, COLOR_FECHA_NORMAL as N, COLOR_FECHA_BLANCO as B, COLOR_FECHA_AMARILLO as Y, COLOR_FECHA_ROJO as R } from './color-fecha-apertura';

const hoy = new Date(2026, 11, 9); // 9-dic-2026
describe('color de la fecha de apertura', () => {
  it('con ganancia o en cero no cambia, sea cual sea la antigüedad', () => {
    expect(c('2020-01-01', 5, 'PCP', hoy)).toBe(N);
    expect(c('2020-01-01', 0, 'PMP', hoy)).toBe(N);
  });
  it('PCP en pérdida: tramos de 6, 12 y 18 meses', () => {
    expect(c('2026-06-09', -1, 'PCP', hoy)).toBe(N);   // exactamente 6 meses: sigue igual
    expect(c('2026-06-08', -1, 'PCP', hoy)).toBe(B);   // 6 meses + 1 día
    expect(c('2025-12-09', -1, 'PCP', hoy)).toBe(B);   // exactamente 1 año
    expect(c('2025-12-08', -1, 'PCP', hoy)).toBe(Y);
    expect(c('2025-06-09', -1, 'PCP', hoy)).toBe(Y);   // exactamente 1.5 años
    expect(c('2025-06-08', -1, 'PCP', hoy)).toBe(R);
  });
  it('PMP en pérdida: tramos de 1, 2 y 3 años', () => {
    expect(c('2025-12-09', -1, 'PMP', hoy)).toBe(N);
    expect(c('2025-12-08', -1, 'PMP', hoy)).toBe(B);
    expect(c('2024-12-09', -1, 'PMP', hoy)).toBe(B);
    expect(c('2024-12-08', -1, 'PMP', hoy)).toBe(Y);
    expect(c('2023-12-09', -1, 'PMP', hoy)).toBe(Y);
    expect(c('2023-12-08', -1, 'PMP', hoy)).toBe(R);
  });
  it('otros portafolios o fecha ilegible no cambian', () => {
    expect(c('2020-01-01', -1, 'ETF', hoy)).toBe(N);
    expect(c('2020-01-01', -1, undefined, hoy)).toBe(N);
    expect(c(null, -1, 'PMP', hoy)).toBe(N);
    expect(c('2020-01-01T00:00:00', -1, 'PMP', hoy)).toBe(R);
  });
  it('reconoce el portafolio por código o plazo', () => {
    expect(tipoPortafolioFecha('Corto plazo')).toBe('PCP');
    expect(tipoPortafolioFecha('PMP')).toBe('PMP');
    expect(tipoPortafolioFecha('Mediano plazo')).toBe('PMP');
    expect(tipoPortafolioFecha('PLP')).toBeNull();
  });
});
