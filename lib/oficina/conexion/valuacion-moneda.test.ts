import { describe, it, expect } from 'vitest';
import { leerEntradaValuacion, calcularValuacion } from './valuacion-modelos';
import type { DepsDatosReales } from '../agentes-ia/datos-reales';

// v166 (caso NVO): el EPS de Webull viene en DKK y el precio en USD.
const cierres = [{ date: '2023-12-29', close: 30 }, { date: '2024-12-31', close: 35 }, { date: '2025-12-31', close: 40 }, { date: '2026-12-08', close: 41.5 }];
const fundamentals = { pe: 11, ownHistory: [
  { year: 2023, endDate: '2023-12-31', eps: 1.8 }, { year: 2024, endDate: '2024-12-31', eps: 2.5 }, { year: 2025, endDate: '2025-12-31', eps: 3.4 },
] };
const deps = (currency: string): DepsDatosReales => ({
  origen: 'http://x', authorization: 'Bearer t', finnhub_key: 'k',
  fetchFn: (async (url: string) => {
    const j = url.includes('/api/fundamentals') ? fundamentals
      : url.includes('income-statement') ? { ttm: { dilutedEps: 25.5, currency }, forwardEps: { eps: 24 }, annual: [] }
      : { dailyCloses: cierres };
    return { ok: true, status: 200, json: async () => j };
  }) as never,
});

describe('v166: EPS en otra moneda se convierte a USD', () => {
  it('DKK con tasa 0.15: EPS TTM 25.5 DKK → 3.825 USD y avisa', async () => {
    const r = await leerEntradaValuacion(deps('DKK'), 'NVO', async (m) => (m === 'DKK' ? 0.15 : null), '2026-12-09');
    expect(r.entrada.eps_ttm).toBeCloseTo(3.825, 6);
    expect(r.entrada.eps_forward).toBeCloseTo(3.6, 6);
    expect(r.avisos.join(' ')).toContain('DKK');
    const m = calcularValuacion({ ...r.entrada, precio: 41.5, anios: 3 });
    expect(m.ganancia_anualizada_pct!).toBeLessThan(60); // antes: ~197 % al año
  });
  it('sin tipo de cambio no se usa el EPS (no se inventa)', async () => {
    const r = await leerEntradaValuacion(deps('DKK'), 'NVO', async () => null, '2026-12-09');
    expect(r.entrada.eps_ttm).toBeNull();
    expect(r.entrada.eps_forward).toBeNull();
    expect(r.avisos.join(' ')).toContain('no hay tipo de cambio');
  });
  it('USD no cambia nada', async () => {
    const r = await leerEntradaValuacion(deps('USD'), 'ABT', async () => { throw new Error('no debe llamarse'); }, '2026-12-09');
    expect(r.entrada.eps_ttm).toBe(25.5);
  });
});

describe('v171: sin proyección con menos de 3 años de EPS positivo (caso BA)', () => {
  const base = { eps_ttm: 5, eps_forward: null, pe_actual: 20, cierres: [{ date: '2025-12-31', close: 100 }], precio: 100, anios: 3 };
  it('con 1 año y el aviso activo no proyecta; sin el aviso (cálculo suelto) sí', () => {
    const h = [{ year: 2025, endDate: '2025-12-31', eps: 1.14 }];
    const r = calcularValuacion({ ...base, historial: h, exigir_anios_per: true });
    expect(r.ganancia_anualizada_pct).toBeNull();
    expect(r.motivo).toContain('proyección no confiable');
    expect(calcularValuacion({ ...base, historial: h }).ganancia_anualizada_pct).not.toBeNull();
  });
});
