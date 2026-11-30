import { describe, it, expect } from 'vitest';
import { incumplenPreguntasSalida } from './calidad-empresa';

const ok = { fcf_consistente: { estado: 'cumple', texto: '' }, autofinanciado: { estado: 'cumple', texto: '' } };
const neg = { como_gana_dinero: { estado: 'cumple', texto: '' }, ventaja_competitiva: { estado: 'cumple', existe: 'si', texto: '' } };

describe('v0.106 incumplenPreguntasSalida', () => {
  it('todo cumple o sin datos: lista vacía', () => {
    expect(incumplenPreguntasSalida(ok, neg)).toEqual([]);
    expect(incumplenPreguntasSalida(undefined, undefined)).toEqual([]);
    expect(incumplenPreguntasSalida({ fcf_consistente: { estado: 'sin_datos' }, autofinanciado: { estado: 'sin_datos' } }, { como_gana_dinero: { estado: 'sin_datos' } })).toEqual([]);
  });
  it('cada NO claro suma una línea numerada', () => {
    const r = incumplenPreguntasSalida(
      { fcf_consistente: { estado: 'incumple', texto: 'a' }, autofinanciado: { estado: 'advertencia', texto: 'b' } },
      { como_gana_dinero: { estado: 'advertencia', texto: 'c' }, ventaja_competitiva: { estado: 'advertencia', existe: 'no', texto: 'd' } });
    expect(r.map(x => x[0])).toEqual(['1', '2', '3', '4']);
  });
  it('ventaja «dudosa» no cuenta como NO claro; no aplica (financieras) tampoco', () => {
    expect(incumplenPreguntasSalida({ fcf_consistente: { estado: 'no_aplica' }, autofinanciado: { estado: 'no_aplica' } }, { ventaja_competitiva: { estado: 'advertencia', existe: 'dudosa', texto: '' } })).toEqual([]);
  });
});
