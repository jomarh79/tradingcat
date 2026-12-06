import { describe, expect, it } from 'vitest';
import { decidir } from './motor';
import type { EntradaMotor } from './motor';
import { condicionRecompraPMP } from './motor/recompra-pmp';
import { calcularCondicionRecompraPmp } from './conexion/condicion-recompra-pmp';

describe('v0.135: condición de recompra de PMP (pérdida o ventas parciales con ganancia)', () => {
  const c = (x: Partial<Parameters<typeof condicionRecompraPMP>[0]> = {}) => condicionRecompraPMP({ cantidad: '10', invertido: '1000', cierre: '90', ganancia_realizada: '0', ...x });
  it('en pérdida: se permite (valor 900 < invertido 1000)', () => {
    expect(c()).toMatchObject({ en_perdida: true, venta_parcial_con_ganancia: false, permitida: true });
  });
  it('con ganancia y sin ventas parciales con ganancia: no se permite', () => {
    expect(c({ cierre: '110' })).toMatchObject({ en_perdida: false, venta_parcial_con_ganancia: false, permitida: false });
  });
  it('con ganancia pero con ventas parciales con ganancia (NVDA): se permite', () => {
    expect(c({ cierre: '110', ganancia_realizada: '250.5' })).toMatchObject({ en_perdida: false, venta_parcial_con_ganancia: true, permitida: true });
  });
  it('ganancia realizada negativa o cero no cuenta como venta con ganancia', () => {
    expect(c({ cierre: '110', ganancia_realizada: '-5' }).permitida).toBe(false);
  });
  it('exactamente en el costo promedio no es pérdida', () => {
    expect(c({ cierre: '100' })).toMatchObject({ en_perdida: false, permitida: false });
  });
  it('sin cierre y sin ventas con ganancia: no evaluable; con ventas con ganancia: se permite', () => {
    expect(c({ cierre: null }).permitida).toBeNull();
    expect(c({ cierre: null, ganancia_realizada: '10' }).permitida).toBe(true);
  });
  it('sin ganancia realizada legible y sin pérdida: no evaluable; en pérdida: se permite', () => {
    expect(c({ cierre: '110', ganancia_realizada: null }).permitida).toBeNull();
    expect(c({ ganancia_realizada: null }).permitida).toBe(true);
  });
});

describe('v0.135: el Motor aplica la condición en la recompra de PMP', () => {
  const entrada = (x: Partial<EntradaMotor> = {}): EntradaMotor => ({
    corrida_id: 'c', ticker: 'X', portafolio_codigo: 'PMP', tipo_evaluacion: 'recompra', ruta: 'analitica', fecha_evaluacion: '2026-12-04',
    reglas_versiones_ids: [], parametros_versiones: [], snapshot_id: 's', agentes_requeridos: [], resultados_agentes: {},
    auditoria: { veredicto: 'CUMPLE', reglas_revisadas: [] } as never, director: { estado: 'ok' }, datos_vencidos: [], datos_faltantes: [], posicion_confirmada: true,
    capital: { efectivo_disponible: '40', monto_requerido: '10', veredicto_riesgo: 'VIABLE' }, tesis_estado: 'intacta', monto_operacion: '10', momento: { detonante_confirmado: true },
    limite_posicion: { posicion_actual: '0.00', portafolio_total: '100.00', tope: '10.00', posicion_despues: '10.00', excede: false },
    condicion_recompra: { en_perdida: true, venta_parcial_con_ganancia: false, permitida: true, detalle: 'x' }, ...x,
  });
  it('permitida: sigue el flujo normal (RECOMPRAR)', () => { expect(decidir(entrada()).decision).toBe('RECOMPRAR'); });
  it('no permitida: NO_RECOMPRAR recompra_sin_perdida_ni_venta', () => {
    const r = decidir(entrada({ condicion_recompra: { en_perdida: false, venta_parcial_con_ganancia: false, permitida: false, detalle: 'sin pérdida ni ventas' } }));
    expect(r.decision).toBe('NO_RECOMPRAR');
    expect(JSON.stringify(r)).toContain('recompra_sin_perdida_ni_venta');
  });
  it('sin el dato o no evaluable: NO_EVALUABLE', () => {
    const { condicion_recompra: _omit, ...sin } = entrada();
    expect(decidir(sin as EntradaMotor).decision).toBe('NO_EVALUABLE');
    expect(decidir(entrada({ condicion_recompra: { en_perdida: null, venta_parcial_con_ganancia: null, permitida: null, detalle: 'n/d' } })).decision).toBe('NO_EVALUABLE');
  });
  it('no aplica a PCP', () => {
    expect(decidir(entrada({ portafolio_codigo: 'PCP', limite_posicion: undefined, condicion_recompra: { en_perdida: false, venta_parcial_con_ganancia: false, permitida: false, detalle: 'x' } })).decision).toBe('RECOMPRAR');
  });
  it('la Valuación CARA sigue bloqueando aunque la condición se cumpla', () => {
    const r = decidir(entrada({ resultados_agentes: { valuacion: { estado: 'ok', veredicto: 'CARA' } } as never }));
    expect(r.decision).toBe('ESPERAR');
  });
});

describe('v0.135: lectura de la condición desde la base', () => {
  const lector = (fila: Record<string, unknown>[] | { error: string }) => async () => (Array.isArray(fila) ? { filas: fila } : fila);
  it('calcula con cantidad, invertido y ganancia realizada del trade', async () => {
    const r = await calcularCondicionRecompraPmp(lector([{ id: 't', quantity: 10, total_invested: 1000, realized_pnl: 0 }]), { trade_id: 't', cierre: '90' });
    expect(r.ok && r.condicion.permitida).toBe(true);
  });
  it('error de lectura o trade no único: error (no se supone)', async () => {
    expect((await calcularCondicionRecompraPmp(lector({ error: 'boom' }), { trade_id: 't', cierre: '90' })).ok).toBe(false);
    expect((await calcularCondicionRecompraPmp(lector([]), { trade_id: 't', cierre: '90' })).ok).toBe(false);
  });
  it('realized_pnl nulo con trade en ganancia: no evaluable', async () => {
    const r = await calcularCondicionRecompraPmp(lector([{ id: 't', quantity: 10, total_invested: 1000, realized_pnl: null }]), { trade_id: 't', cierre: '110' });
    expect(r.ok && r.condicion.permitida).toBeNull();
  });
});
