import { describe, it, expect } from 'vitest';
import { crearTasaAUsd, aUsd } from './conversion-usd';

const resp = (rates: unknown, ok = true) => async () => ({ ok, json: async () => ({ rates }) });

describe('conversion-usd', () => {
  it('USD vale 1 sin llamar a nadie', async () => {
    let n = 0; const t = crearTasaAUsd((async () => { n++; return { ok: true, json: async () => ({}) }; }) as never);
    expect(await t('USD', '2024-12-31')).toBe(1); expect(n).toBe(0);
  });
  it('lee la tasa y la guarda en caché', async () => {
    let n = 0; const t = crearTasaAUsd((async () => { n++; return { ok: true, json: async () => ({ rates: { USD: 0.137 } }) }; }) as never);
    expect(await t('CNY', '2024-12-31')).toBe(0.137); expect(await t('cny', '2024-12-31')).toBe(0.137); expect(n).toBe(1);
  });
  it('sin tasa válida devuelve null y no se guarda el fallo', async () => {
    let n = 0; const t = crearTasaAUsd((async () => { n++; return n === 1 ? { ok: false, json: async () => ({}) } : { ok: true, json: async () => ({ rates: { USD: 0.2 } }) }; }) as never);
    expect(await t('BRL', '2024-12-31')).toBeNull(); expect(await t('BRL', '2024-12-31')).toBe(0.2);
  });
  it('rechaza monedas o fechas raras', async () => {
    const t = crearTasaAUsd(resp({ USD: 1 }) as never);
    expect(await t('../x', '2024-12-31')).toBeNull(); expect(await t('CNY', 'ayer')).toBeNull();
  });
  it('aUsd conserva null', () => { expect(aUsd(null, 2)).toBeNull(); expect(aUsd(10, 0.5)).toBe(5); });
});
