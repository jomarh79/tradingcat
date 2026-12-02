import { describe, expect, it } from 'vitest';
import { borrarCorridasDeTicker } from './corridas-borrado';
import type { ClienteBorrado } from './corridas-borrado';

const cli = (data: unknown, error: { message: string; code?: string } | null = null) => {
  const llamadas: Array<{ nombre: string; args: Record<string, unknown> }> = [];
  const cliente: ClienteBorrado = { rpc: (nombre, args) => { llamadas.push({ nombre, args }); return Promise.resolve({ data, error }); } };
  return { cliente, llamadas };
};

describe('v0.121 borrar las corridas de un ticker (por la función de BD)', () => {
  it('llama a la función con el ticker en mayúsculas y devuelve los conteos', async () => {
    const { cliente, llamadas } = cli({ borrado: true, corridas: 2, analisis: 3 });
    expect(await borrarCorridasDeTicker(cliente, ' mdb ')).toEqual({ ok: true, borrado: true, corridas: 2, analisis: 3 });
    expect(llamadas).toEqual([{ nombre: 'oficina_borrar_corridas_ticker', args: { p_ticker: 'MDB' } }]);
  });
  it('posición abierta y sin corridas no son errores', async () => {
    expect(await borrarCorridasDeTicker(cli({ borrado: false, motivo: 'posicion_abierta' }).cliente, 'META')).toEqual({ ok: true, borrado: false, motivo: 'posicion_abierta' });
    expect(await borrarCorridasDeTicker(cli({ borrado: false, motivo: 'sin_corridas' }).cliente, 'META')).toEqual({ ok: true, borrado: false, motivo: 'sin_corridas' });
  });
  it('si la función no existe, dice cuál SQL ejecutar', async () => {
    const r = await borrarCorridasDeTicker(cli(null, { message: 'Could not find the function public.oficina_borrar_corridas_ticker', code: 'PGRST202' }).cliente, 'MDB');
    expect(r).toMatchObject({ ok: false });
    expect((r as { error: string }).error).toContain('borrar-corridas-ticker-v121.sql');
  });
  it('un error de la BD o una respuesta rara se informan sin suponer que se borró', async () => {
    expect((await borrarCorridasDeTicker(cli(null, { message: 'boom' }).cliente, 'MDB')).ok).toBe(false);
    expect((await borrarCorridasDeTicker(cli('raro').cliente, 'MDB')).ok).toBe(false);
    expect((await borrarCorridasDeTicker(cli({ borrado: 'quizá' }).cliente, 'MDB')).ok).toBe(false);
  });
  it('rechaza tickers inválidos sin llamar a la BD', async () => {
    const { cliente, llamadas } = cli({ borrado: true });
    for (const x of [null, '', 'A B', "X'; drop", 'ABCDEFGHIJKLM', 5]) expect((await borrarCorridasDeTicker(cliente, x)).ok).toBe(false);
    expect(llamadas).toEqual([]);
  });
});
