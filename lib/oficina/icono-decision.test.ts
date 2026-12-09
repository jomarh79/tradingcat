import { describe, it, expect } from 'vitest';
import { iconoDeDecision, iconosPorTicker, portafolioSinIconos, iconoWatchlist } from './icono-decision';

describe('icono-decision', () => {
  it('mapea decisiones', () => {
    expect(iconoDeDecision('COMPRAR')).toBe('check_verde');
    expect(iconoDeDecision('RECOMPRAR')).toBe('check_verde');
    expect(iconoDeDecision('MANTENER')).toBe('check_amarillo');
    expect(iconoDeDecision('MANTENER_BAJO_VIGILANCIA')).toBe('triangulo');
    expect(iconoDeDecision('NO_RECOMPRAR')).toBe('candado');
    expect(iconoDeDecision('VENDER')).toBe('tacha');
    expect(iconoDeDecision('ESPERAR')).toBeNull();
    expect(iconoDeDecision(null)).toBeNull();
  });
  it('toma la corrida más reciente con icono por ticker', () => {
    const r = iconosPorTicker([
      { ticker: 'ABT', decision: 'MANTENER', iniciada_at: '2026-12-01' },
      { ticker: 'ABT', decision: 'MANTENER_BAJO_VIGILANCIA', iniciada_at: '2026-12-05', corrida_id: 'c5' },
      { ticker: 'ABT', decision: 'ESPERAR', iniciada_at: '2026-12-07', tipo_evaluacion: 'recompra' },
      { ticker: 'CAT', decision: 'NO_RECOMPRAR', iniciada_at: '2026-12-02' },
    ]);
    expect(r.ABT!.icono).toBe('triangulo');
    expect(r.ABT!.corrida_id).toBe('c5');
    expect(r.CAT!.icono).toBe('candado');
  });
  it('ETF, semilla y spin off no llevan icono', () => {
    expect(portafolioSinIconos('ETF')).toBe(true);
    expect(portafolioSinIconos('Semilla')).toBe(true);
    expect(portafolioSinIconos('Spin Off')).toBe(true);
    expect(portafolioSinIconos('PMP')).toBe(false);
    expect(portafolioSinIconos(undefined)).toBe(false);
  });
  it('ignora corridas de ETF y aportes', () => {
    const r = iconosPorTicker([
      { ticker: 'XLK', decision: 'NO_COMPRAR', iniciada_at: '2026-10-29', portafolio_codigo: 'ETF', tipo_evaluacion: 'aporte_periodico' },
      { ticker: 'XLY', decision: 'NO_COMPRAR', iniciada_at: '2026-10-29', portafolio_codigo: null, tipo_evaluacion: 'aporte_periodico' },
    ]);
    expect(r.XLK).toBeUndefined();
    expect(r.XLY).toBeUndefined();
  });
  it('GS: un ESPERAR más reciente borra el icono viejo (NO_COMPRAR del 26-nov)', () => {
    const r = iconosPorTicker([
      { ticker: 'GS', decision: 'NO_COMPRAR', iniciada_at: '2026-11-26', tipo_evaluacion: 'nueva_posicion' },
      { ticker: 'GS', decision: 'ESPERAR', iniciada_at: '2026-12-09T15:32', tipo_evaluacion: 'nueva_posicion' },
      { ticker: 'GS', decision: 'ESPERAR', iniciada_at: '2026-12-09T15:34', tipo_evaluacion: 'nueva_posicion' },
    ]);
    expect(r.GS).toBeUndefined();
  });
  it('watchlist: solo COMPRAR verde, ESPERAR amarillo y NO_COMPRAR tacha', () => {
    expect(iconoWatchlist('COMPRAR')).toBe('check_verde');
    expect(iconoWatchlist('ESPERAR')).toBe('check_amarillo');
    expect(iconoWatchlist('NO_COMPRAR')).toBe('tacha');
    expect(iconoWatchlist('NO_EVALUABLE')).toBe('interrogacion');
    expect(iconoWatchlist('BLOQUEADO')).toBe('tacha');
    expect(iconoWatchlist('VIGILAR')).toBe('check_amarillo');
    expect(iconoWatchlist('MANTENER')).toBeNull();
    const r = iconosPorTicker([
      { ticker: 'GS', decision: 'NO_COMPRAR', iniciada_at: '2026-11-26' },
      { ticker: 'GS', decision: 'ESPERAR', iniciada_at: '2026-12-09' },
    ], 'watchlist');
    expect(r.GS!.icono).toBe('check_amarillo');
  });
});
