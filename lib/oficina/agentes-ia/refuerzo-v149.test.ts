import { describe, it, expect } from 'vitest';
import { marcaVigilanciaTp, condicionRecompraPMP } from '../motor/recompra-pmp';
import { resumenSimple } from '../resumen-simple';

describe('v149 marca de vigilancia por TP iguales', () => {
  it('solo con los tres llenos y positivos (iguales o distintos)', () => {
    expect(marcaVigilanciaTp(['116.5', '116.5', '116.5'])).toBe(true);
    expect(marcaVigilanciaTp(['116.5', '130', '150'])).toBe(true);
    expect(marcaVigilanciaTp(['116.5', '130', null])).toBe(false);
    expect(marcaVigilanciaTp(['116.5', '116.5', null])).toBe(false);
    expect(marcaVigilanciaTp(['0', '0', '0'])).toBe(false);
  });
  it('la condición de recompra lo trae', () => {
    const c = condicionRecompraPMP({ cantidad: '1', invertido: '100', cierre: '90', ganancia_realizada: '0', tp: ['120', '120', '120'] });
    expect(c.vigilancia_tp).toBe(true);
    expect(condicionRecompraPMP({ cantidad: '1', invertido: '100', cierre: '90', ganancia_realizada: '0' }).vigilancia_tp).toBe(false);
  });
  it('el resumen avisa y no repite la regla normal', () => {
    const r = resumenSimple({ decision: 'NO_RECOMPRAR', tipo_evaluacion: 'recompra', recompra: { disparada: true, senales: [], condicion: { permitida: true, en_perdida: true, vigilancia_tp: true } } });
    expect(r.lineas.some(l => l.titulo === 'Marca de vigilancia')).toBe(true);
    expect(r.lineas.some(l => l.titulo === 'Tu regla')).toBe(false);
  });
});
