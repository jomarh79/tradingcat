import { describe, expect, it } from 'vitest';
import { borrarCorridasDeTicker } from './corridas-borrado';
import type { ClienteBorrado, ConsultaBorrable } from './corridas-borrado';

const U1 = '11111111-1111-4111-8111-111111111111', U2 = '22222222-2222-4222-8222-222222222222', U3 = '33333333-3333-4333-8333-333333333333';

/** BD de mentira: tablas en memoria; `permitirBorrar` simula un RLS que filtra el delete sin error. */
function bd(opts: { posiciones?: string[]; permitirBorrar?: boolean; errorEn?: string } = {}) {
  const t: Record<string, Record<string, unknown>[]> = {
    oficina_v_posiciones: (opts.posiciones ?? []).map(ticker => ({ ticker })),
    oficina_corridas_historial: [
      { id: 'c1', ticker: 'MDB', resultados_agentes: [{ analisis_id: U1 }], auditoria_analisis_id: U2, director_analisis_id: null },
      { id: 'c2', ticker: 'MDB', resultados_agentes: [], auditoria_analisis_id: null, director_analisis_id: U3 },
      { id: 'c3', ticker: 'GOOG', resultados_agentes: [], auditoria_analisis_id: null, director_analisis_id: null },
    ],
    oficina_analisis: [{ id: U1 }, { id: U2 }, { id: U3 }, { id: '99999999-9999-4999-8999-999999999999' }],
  };
  const llamadas: string[] = [];
  const consulta = (tabla: string, modo: 'select' | 'delete'): ConsultaBorrable => {
    const filtros: Array<(f: Record<string, unknown>) => boolean> = [];
    const q = {
      eq: (c: string, v: string) => { filtros.push(f => f[c] === v); return q; },
      in: (c: string, vs: string[]) => { filtros.push(f => vs.includes(f[c] as string)); return q; },
      select: () => q,
      then: (ok: (r: { data: unknown[] | null; error: { message: string } | null }) => unknown) => {
        if (opts.errorEn === tabla + ':' + modo) return Promise.resolve({ data: null, error: { message: 'boom' } }).then(ok);
        const coinciden = (t[tabla] ?? []).filter(f => filtros.every(g => g(f)));
        if (modo === 'delete') {
          llamadas.push(`delete ${tabla}`);
          if (opts.permitirBorrar !== false) t[tabla] = (t[tabla] ?? []).filter(f => !coinciden.includes(f));
          return Promise.resolve({ data: [], error: null }).then(ok);
        }
        return Promise.resolve({ data: coinciden, error: null }).then(ok);
      },
    };
    return q as unknown as ConsultaBorrable;
  };
  const cliente = { from: (tabla: string) => ({ select: () => consulta(tabla, 'select'), delete: () => consulta(tabla, 'delete') }) } as unknown as ClienteBorrado;
  return { cliente, t, llamadas };
}

describe('v0.120 borrar las corridas de un ticker al quitarlo de la watchlist', () => {
  it('borra sus corridas y los análisis que citan; no toca otros tickers ni otros análisis', async () => {
    const { cliente, t } = bd();
    const r = await borrarCorridasDeTicker(cliente, 'mdb');
    expect(r).toEqual({ ok: true, borrado: true, corridas: 2, analisis: 3 });
    expect(t['oficina_corridas_historial']!.map(f => f['ticker'])).toEqual(['GOOG']);
    expect(t['oficina_analisis']!.map(f => f['id'])).toEqual(['99999999-9999-4999-8999-999999999999']);
  });
  it('con una posición abierta no borra nada', async () => {
    const { cliente, t, llamadas } = bd({ posiciones: ['MDB'] });
    expect(await borrarCorridasDeTicker(cliente, 'MDB')).toEqual({ ok: true, borrado: false, motivo: 'posicion_abierta' });
    expect(llamadas).toEqual([]);
    expect(t['oficina_corridas_historial']!.length).toBe(3);
  });
  it('sin corridas no hace nada', async () => {
    expect(await borrarCorridasDeTicker(bd().cliente, 'ZZZ')).toEqual({ ok: true, borrado: false, motivo: 'sin_corridas' });
  });
  it('si la BD filtra el borrado sin error (permisos), lo informa y no sigue con los análisis', async () => {
    const { cliente, t } = bd({ permitirBorrar: false });
    const r = await borrarCorridasDeTicker(cliente, 'MDB');
    expect(r.ok).toBe(false);
    expect((r as { error: string }).error).toContain('no permitió borrar');
    expect(t['oficina_analisis']!.length).toBe(4);
  });
  it('si no puede comprobar las posiciones, no borra (no se supone que no hay)', async () => {
    const { cliente, llamadas } = bd({ errorEn: 'oficina_v_posiciones:select' });
    const r = await borrarCorridasDeTicker(cliente, 'MDB');
    expect(r.ok).toBe(false);
    expect(llamadas).toEqual([]);
  });
  it('rechaza tickers inválidos', async () => {
    for (const x of [null, '', 'A B', "X'; drop", 'ABCDEFGHIJKLM', 5]) expect((await borrarCorridasDeTicker(bd().cliente, x)).ok).toBe(false);
  });
});
