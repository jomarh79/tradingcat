import { describe, it, expect } from 'vitest';
import { revisionPmp11De } from './corridas-lectura';

describe('revisionPmp11De', () => {
  it('lee lo guardado en referencias', () => {
    const r = revisionPmp11De({ revision_pmp11: { resultado: 'revisar_venta_100', motivos: ['x'], anios: 3, anualizado_pct: -5.27, minimo_pct: 10, fundamentales: { estado: 'no_pierde', deterioros: 0, sin_datos: 1, criterios: [{ codigo: 'flujo_caja_libre', estado: 'no_evaluable', detalle: 'sin datos' }] }, avisos: ['a'] } });
    expect(r).toMatchObject({ resultado: 'revisar_venta_100', anios: 3, anualizado_pct: -5.27, sin_datos: 1 });
    expect(r?.criterios[0]?.codigo).toBe('flujo_caja_libre');
  });
  it('sin revisión devuelve null', () => { expect(revisionPmp11De({})).toBeNull(); });
});
