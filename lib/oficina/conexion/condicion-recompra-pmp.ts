// Lee de la base lo necesario para la condición de recompra de PMP (v0.135): cantidad e invertido del trade (costo promedio de lo que queda) y su ganancia realizada.
// Solo lectura. Un dato ilegible no se rellena: queda null y el Motor deja la recompra NO_EVALUABLE (salvo que la otra condición ya la permita).
import { aDec, textoDec } from '../auditor/numeros';
import { condicionRecompraPMP } from '../motor/recompra-pmp';
import type { CondicionRecompraPMP } from '../motor/recompra-pmp';
import type { LectorFilas } from './limite-posicion-pmp';

export const COLUMNAS_CONDICION_RECOMPRA = 'id,quantity,total_invested,realized_pnl,take_profit_1,take_profit_2,take_profit_3';

const texto = (v: unknown): string | null => {
  const d = aDec(typeof v === 'number' ? String(v) : v);
  return d === null ? null : textoDec(d);
};

export async function calcularCondicionRecompraPmp(
  leer: LectorFilas, o: { trade_id: string; cierre: string | null },
): Promise<{ ok: true; condicion: CondicionRecompraPMP } | { ok: false; error: string }> {
  const tr = await leer('trades', COLUMNAS_CONDICION_RECOMPRA, [['id', o.trade_id]]);
  if ('error' in tr) return { ok: false, error: tr.error };
  if (tr.filas.length !== 1) return { ok: false, error: `trades: se esperaba 1 trade y hay ${tr.filas.length}` };
  const f = tr.filas[0]!;
  return {
    ok: true,
    condicion: condicionRecompraPMP({ cantidad: texto(f['quantity']), invertido: texto(f['total_invested']), cierre: o.cierre, ganancia_realizada: texto(f['realized_pnl']), tp: [texto(f['take_profit_1']), texto(f['take_profit_2']), texto(f['take_profit_3'])] }),
  };
}
