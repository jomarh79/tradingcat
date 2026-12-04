import { describe, it, expect } from 'vitest';
import { itemsDesdeIncomeStatement } from './datos-fundamental';

const anual = (fy: number, fin: string, rev: number) => ({ fiscalYear: fy, endDate: fin, currency: 'USD', revenue: rev, grossProfit: rev / 2, operatingIncome: rev / 4, netIncome: rev / 5 });

describe('income statement con dos cierres del mismo año fiscal', () => {
  it('conserva el más reciente, avisa y no repite ids', () => {
    const r = itemsDesdeIncomeStatement({ success: true, annual: [anual(2025, '2025-01-31', 100), anual(2026, '2026-01-31', 120), anual(2026, '2026-06-30', 130)], ttm: null }, { generado_en: '2026-12-03T12:00:00Z' });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const ids = r.items.map(i => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(r.items.find(i => i.id === 'ingresos_fy2026')?.valor).toBe(130);
    expect(r.avisos.join(' ')).toContain('comparten el año fiscal');
  });
});
