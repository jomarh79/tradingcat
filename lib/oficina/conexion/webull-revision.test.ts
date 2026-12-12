import { describe, it, expect } from 'vitest';
import { filaBalanceDeWebull, itemsRevisionDesdeWebull } from './webull-revision';
import { datosFundamentalesDeItems } from './revision-pmp-datos';

const flujo = { success: true, annual: [
  { fiscalYear: 2024, endDate: '2024-12-31', currency: 'USD', fcf: 100 }, { fiscalYear: 2025, endDate: '2025-12-31', currency: 'USD', fcf: 150 },
] };
const bal = { success: true, annual: [
  { fiscalYear: 2024, endDate: '2024-12-31', currency: 'USD', totalAssets: 1000, longTermDebt: 300, currentDebt: 20 },
  { fiscalYear: 2025, endDate: '2025-12-31', currency: 'USD', totalAssets: 1100, longTermDebt: 310, currentDebt: 25 },
] };

describe('webull-revision', () => {
  it('mapea campos con distintos nombres y descarta filas no anuales', () => {
    expect(filaBalanceDeWebull({ fiscal_year: 2025, fiscal_period: 0, end_date: '2025-12-31', currency: 'USD', total_assets: '1100', long_term_debt: '310', short_term_debt: '25' }))
      .toMatchObject({ fiscalYear: 2025, totalAssets: 1100, longTermDebt: 310, currentDebt: 25 });
    expect(filaBalanceDeWebull({ fiscal_year: 2025, fiscal_period: 2, total_assets: '1' })).toBeNull();
    expect(filaBalanceDeWebull({ nada: 1 })).toBeNull();
  });
  it('completa lo que falta y la revisión ya puede evaluar flujo, deuda y activos', () => {
    const r = itemsRevisionDesdeWebull(bal, flujo, []);
    const f = datosFundamentalesDeItems([...r.items, { id: 'i25', campo: 'ingresos_fy2025', valor: 10, unidad: 'USD', fuente: 'x', fecha_dato: '2025-12-31' }, { id: 'i24', campo: 'ingresos_fy2024', valor: 9, unidad: 'USD', fuente: 'x', fecha_dato: '2024-12-31' }]);
    expect(f.datos.fcf_anuales).toEqual([100, 150]);
    expect(f.datos.deuda_total).toBe(335); expect(f.datos.deuda_total_previa).toBe(320);
    expect(f.datos.activos_totales).toBe(1100);
  });
  it('no pisa lo que ya existe y no rellena con cero', () => {
    const ex = [{ id: 'a', campo: 'flujo_caja_libre_fy2025', valor: 999, unidad: 'USD', fuente: 'finnhub', fecha_dato: '' }];
    const r = itemsRevisionDesdeWebull({ success: true, annual: [{ fiscalYear: 2025, currency: 'USD', totalAssets: null, longTermDebt: null, currentDebt: null }], campos: ['foo', 'bar'] }, flujo, ex);
    expect(r.items.some(i => i.campo === 'flujo_caja_libre_fy2025')).toBe(false);
    expect(r.items.some(i => i.campo.startsWith('deuda') || i.campo === 'activos_totales')).toBe(false);
    expect(r.avisos.join(' ')).toContain('campos recibidos: foo, bar');
  });
});

describe('v172 (caso NVO): empresa que reporta solo en su moneda', () => {
  it('toma el flujo y el balance en DKK cuando no hay fila en USD; si hay las dos, usa la de USD', () => {
    const flujoDkk = { success: true, annual: [{ fiscalYear: 2024, endDate: '2024-12-31', currency: 'DKK', fcf: 69.7e9 }, { fiscalYear: 2025, endDate: '2025-12-31', currency: 'DKK', fcf: 29e9 }] };
    const balDkk = { success: true, annual: [{ fiscalYear: 2025, endDate: '2025-12-31', currency: 'DKK', totalAssets: 500, longTermDebt: 100, currentDebt: 20 }] };
    const r = itemsRevisionDesdeWebull(balDkk, flujoDkk, []);
    expect(r.items.find(i => i.campo === 'flujo_caja_libre_fy2025')?.valor).toBe(29e9);
    expect(r.items.find(i => i.campo === 'activos_totales_fy2025')?.valor).toBe(500);
    const doble = { success: true, annual: [{ fiscalYear: 2025, endDate: '2025-12-31', currency: 'EUR', fcf: 10 }, { fiscalYear: 2025, endDate: '2025-12-31', currency: 'USD', fcf: 11 }] };
    expect(itemsRevisionDesdeWebull(null, doble, []).items.find(i => i.campo === 'flujo_caja_libre_fy2025')?.valor).toBe(11);
  });
});
