import { describe, expect, it } from 'vitest';
import { aniosDesde, bloqueosCalidad, clasificarTamano, evaluarCalidadEmpresa } from './calidad-empresa';
import { decidir } from '../motor';
import type { EntradaMotor } from '../motor';

const AHORA = '2026-11-28T12:00:00.000Z';
const cf = (concepto: string, value: number) => ({ concept: concepto, unit: 'usd', value });
const anual = (year: number, operativo: number, capex: number, financiamiento: number) => ({
  year, quarter: 0, form: '10-K', endDate: `${year}-12-31 00:00:00`, filedDate: `${year + 1}-02-15 00:00:00`,
  report: { bs: [], cf: [cf('us-gaap_NetCashProvidedByUsedInOperatingActivities', operativo), cf('us-gaap_PaymentsToAcquirePropertyPlantAndEquipment', capex), cf('us-gaap_NetCashProvidedByUsedInFinancingActivities', financiamiento)] },
});
const reportado = (...a: ReturnType<typeof anual>[]) => ({ data: a });
const perfil = (cap: number, ipo = '2010-01-01') => ({ marketCapitalization: cap, ipo });
const cincoBuenos = reportado(anual(2025, 100, 40, -20), anual(2024, 90, 40, -20), anual(2023, 80, 40, -10), anual(2022, 70, 40, -10), anual(2021, 60, 40, -10));

describe('v0.99: tamaño', () => {
  it('umbrales en millones de USD', () => {
    expect(clasificarTamano(250_000)).toBe('mega');
    expect(clasificarTamano(10_000)).toBe('grande');
    expect(clasificarTamano(9_999)).toBe('mediana');
    expect(clasificarTamano(2_000)).toBe('mediana');
    expect(clasificarTamano(1_999)).toBe('pequena');
    expect(clasificarTamano(299)).toBe('micro');
    expect(clasificarTamano(49)).toBe('nano');
    expect(clasificarTamano(null)).toBe('sin_datos');
  });
});

describe('v0.99: filtro de calidad', () => {
  const eval1 = (x: Partial<Parameters<typeof evaluarCalidadEmpresa>[0]>) => evaluarCalidadEmpresa({ perfil: perfil(50_000), finnhub_reportado: cincoBuenos, fcf_ttm: 10, industria: 'Technology', ahora: AHORA, ...x });
  it('empresa grande, vieja, con FCF positivo 5 de 5: todo cumple', () => {
    const c = eval1({});
    expect(c.tamano_regla.estado).toBe('cumple');
    expect(c.historial_regla.estado).toBe('cumple');
    expect(c.fcf_consistente).toMatchObject({ estado: 'cumple', positivos: 5 });
    expect(c.autofinanciado.estado).toBe('cumple');
    expect(bloqueosCalidad(c)).toEqual({ incumple: [], sin_datos: [] });
  });
  it('mediana = advertencia (no bloquea); pequeña = incumple', () => {
    expect(eval1({ perfil: perfil(5_000) }).tamano_regla.estado).toBe('advertencia');
    expect(bloqueosCalidad(eval1({ perfil: perfil(5_000) })).incumple).toEqual([]);
    expect(bloqueosCalidad(eval1({ perfil: perfil(800) })).incumple[0]).toContain('tamaño');
  });
  it('menos de 5 años en bolsa incumple; sin fecha usa las velas; sin ninguno = sin datos', () => {
    expect(eval1({ perfil: perfil(50_000, '2023-06-01') }).historial_regla.estado).toBe('incumple');
    expect(eval1({ perfil: { marketCapitalization: 50_000 }, historial_velas_anios: 7 }).historial_regla.estado).toBe('cumple');
    const sd = eval1({ perfil: { marketCapitalization: 50_000 } });
    expect(sd.historial_regla.estado).toBe('sin_datos');
    expect(bloqueosCalidad(sd).sin_datos).toEqual(['historial']);
  });
  it('FCF: 4 de 5 años positivos y TTM positivo cumple; 3 de 5 incumple; TTM negativo incumple', () => {
    const cuatro = reportado(anual(2025, 100, 40, 0), anual(2024, 90, 40, 0), anual(2023, 10, 40, 0), anual(2022, 70, 40, 0), anual(2021, 60, 40, 0));
    expect(eval1({ finnhub_reportado: cuatro }).fcf_consistente).toMatchObject({ estado: 'cumple', positivos: 4 });
    const tres = reportado(anual(2025, 100, 40, 0), anual(2024, 10, 40, 0), anual(2023, 10, 40, 0), anual(2022, 70, 40, 0), anual(2021, 60, 40, 0));
    expect(eval1({ finnhub_reportado: tres }).fcf_consistente.estado).toBe('incumple');
    expect(eval1({ fcf_ttm: -5 }).fcf_consistente.estado).toBe('incumple');
  });
  it('con menos de 5 años de datos: no se supone; solo incumple si ya es imposible llegar a 4', () => {
    const dos = reportado(anual(2025, 100, 40, 0), anual(2024, 90, 40, 0));
    expect(eval1({ finnhub_reportado: dos }).fcf_consistente.estado).toBe('sin_datos');
    const malos = reportado(anual(2025, 10, 40, 0), anual(2024, 10, 40, 0));
    expect(eval1({ finnhub_reportado: malos }).fcf_consistente.estado).toBe('incumple');
    // FCF sin datos NO bloquea
    expect(bloqueosCalidad(eval1({ finnhub_reportado: dos })).sin_datos).toEqual([]);
  });
  it('financiera: ya no usa el flujo de caja (v0.112 usa la utilidad neta); sin estado de resultados queda sin datos', () => {
    expect(eval1({ industria: 'Banking', fcf_ttm: -9 }).fcf_consistente.estado).toBe('sin_datos');
  });
  it('crecimiento financiado con deuda/acciones = advertencia (no bloquea)', () => {
    const fin = reportado(anual(2025, 100, 40, 50), anual(2024, 90, 40, 60), anual(2023, 80, 40, 70), anual(2022, 70, 40, 0), anual(2021, 60, 40, 0));
    const c = eval1({ finnhub_reportado: fin });
    expect(c.autofinanciado.estado).toBe('advertencia');
    expect(bloqueosCalidad(c).incumple).toEqual([]);
  });
  it('años desde una fecha', () => { expect(aniosDesde('2021-11-28', AHORA)).toBeCloseTo(5, 1); expect(aniosDesde('x', AHORA)).toBeNull(); });
});

describe('v0.99: el Motor aplica el filtro de calidad (PCP y PMP al abrir)', () => {
  const entrada = (portafolio: 'PCP' | 'PMP', x: Partial<EntradaMotor> = {}): EntradaMotor => ({
    corrida_id: 'c', ticker: 'X', portafolio_codigo: portafolio, tipo_evaluacion: 'nueva_posicion', ruta: 'analitica', fecha_evaluacion: '2026-11-28',
    reglas_versiones_ids: [], parametros_versiones: [], snapshot_id: 's', agentes_requeridos: [], resultados_agentes: {},
    auditoria: { veredicto: 'CUMPLE', reglas_revisadas: [] } as never, director: { estado: 'ok' }, datos_vencidos: [], datos_faltantes: [], posicion_confirmada: true,
    capital: { efectivo_disponible: '100', monto_requerido: '25', veredicto_riesgo: 'VIABLE' }, tesis_estado: 'intacta', momento: { detonante_confirmado: true }, ...x,
  });
  for (const p of ['PCP', 'PMP'] as const) {
    it(`${p}: empresa pequeña = NO_COMPRAR`, () => {
      const r = decidir(entrada(p, { calidad: { incumple: ['tamaño: pequeña'], sin_datos: [], advertencias: [] } }));
      expect(r.decision).toBe('NO_COMPRAR');
      expect(r.motivos.map(m => m.codigo)).toContain('CALIDAD_EMPRESA');
    });
    it(`${p}: tamaño sin datos = NO_EVALUABLE`, () => {
      expect(decidir(entrada(p, { calidad: { incumple: [], sin_datos: ['tamaño'], advertencias: [] } })).decision).toBe('NO_EVALUABLE');
    });
  }
  it('una recompra no pasa por el filtro', () => {
    const r = decidir(entrada('PCP', { tipo_evaluacion: 'recompra', calidad: { incumple: ['tamaño: pequeña'], sin_datos: [], advertencias: [] } }));
    expect(r.motivos.map(m => m.codigo)).not.toContain('CALIDAD_EMPRESA');
  });
  it('con advertencias pero sin incumplimientos no bloquea', () => {
    const r = decidir(entrada('PCP', { calidad: { incumple: [], sin_datos: [], advertencias: ['mediana'] } }));
    expect(r.motivos.find(m => m.codigo === 'CALIDAD_EMPRESA')).toMatchObject({ resultado: 'cumple' });
    expect(r.decision).not.toBe('NO_COMPRAR');
  });
});

describe('v0.101: ventana de 5 años seguidos', () => {
  it('un año que falta en la fuente no se salta: cuenta como dato faltante', () => {
    const conHueco = reportado(anual(2025, 100, 40, 0), anual(2024, 90, 40, 0), anual(2022, 70, 40, 0), anual(2021, 60, 40, 0), anual(2020, 60, 40, 0));
    const c = evaluarCalidadEmpresa({ perfil: perfil(50_000), finnhub_reportado: conHueco, fcf_ttm: 10, industria: 'Technology', ahora: AHORA });
    expect(c.fcf_consistente.anios.map(a => a.fy)).toEqual(['fy2025', 'fy2024', 'fy2022', 'fy2021']);
    expect(c.fcf_consistente.estado).toBe('sin_datos');   // 4 positivos + 1 año sin dato: no se puede confirmar ni negar
  });
});

describe('v0.102: flujo de caja de Webull primero (datos reales de MDB)', () => {
  const fila = (fiscalYear: number, cfo: number, capex: number, stock: number, debt: number) => ({ fiscalYear, fcf: cfo + capex, netStockIssRet: stock, netDebtIssRet: debt, cff: stock + debt });
  const mdb = { success: true, annual: [
    fila(2021, -42673000, -11773000, 35512000, -4633000), fila(2022, 6980000, -8072000, 924058000, -33166000), fila(2023, -12970000, -7244000, 34710000, -4510000),
    fila(2024, 121477000, -6074000, 43724000, -5483000), fila(2025, 150191000, -29550000, 38016000, -6179000), fila(2026, 505148000, -4960000, -356326000, -7539000),
  ] };
  it('MDB: 3 de 5 años positivos pero con tendencia clara (v0.110) = aprobada con advertencia; 2023 ya no falta', () => {
    const c = evaluarCalidadEmpresa({ perfil: perfil(25_788), webull_cash_flow: mdb, finnhub_reportado: cincoBuenos, fcf_ttm: 400_000_000, industria: 'Technology', ahora: AHORA });
    expect(c.fuente_flujo).toBe('webull');
    expect(c.fcf_consistente.anios.map(a => a.fy)).toEqual(['fy2026', 'fy2025', 'fy2024', 'fy2023', 'fy2022']);
    expect(c.fcf_consistente).toMatchObject({ estado: 'advertencia', positivos: 3 });   // v0.110: antes 'incumple'
    expect(c.fcf_consistente.texto).toContain('tendencia clara');
  });
  it('v159: entrada neta de dinero pequeña frente al FCF (MDB: ~30%) ya no cuenta = cumple', () => {
    const c = evaluarCalidadEmpresa({ perfil: perfil(25_788), webull_cash_flow: mdb, fcf_ttm: 400_000_000, industria: 'Technology', ahora: AHORA });
    expect(c.autofinanciado.estado).toBe('cumple');
  });
  it('v159: JNJ (deuda +4.8B y +8.8B con FCF ~20B) cumple; entrada neta mayor que la mitad del FCF en 2 de 3 años = advertencia', () => {
    const jnj = { success: true, annual: [fila(2023, 20e9, -1.7e9, -5e9, -1e9), fila(2024, 21e9, -1.2e9, -6e9, 4.8e9), fila(2025, 21e9, -1.3e9, -6e9, 8.8e9)] };
    expect(evaluarCalidadEmpresa({ perfil: perfil(400_000), webull_cash_flow: jnj, fcf_ttm: 19e9, industria: 'Healthcare', ahora: AHORA }).autofinanciado.estado).toBe('cumple');
    const levanta = { success: true, annual: [fila(2023, 2e9, -1e9, 1.5e9, 0), fila(2024, 2e9, -1e9, 0, 2e9), fila(2025, 2e9, -1e9, 0, 0.1e9)] };
    expect(evaluarCalidadEmpresa({ perfil: perfil(400_000), webull_cash_flow: levanta, fcf_ttm: 1e9, industria: 'Technology', ahora: AHORA }).autofinanciado.estado).toBe('advertencia');
  });
  it('sin datos de Webull usa Finnhub', () => {
    const c = evaluarCalidadEmpresa({ perfil: perfil(50_000), webull_cash_flow: null, finnhub_reportado: cincoBuenos, fcf_ttm: 10, industria: 'Technology', ahora: AHORA });
    expect(c.fuente_flujo).toBe('finnhub');
    expect(c.fcf_consistente.estado).toBe('cumple');
  });
});

describe('v0.103: sin dato de los últimos 12 meses no bloquea; la salud usa Webull', () => {
  it('5 de 5 años positivos y sin TTM del proveedor: cumple con el aviso en el texto', () => {
    const c = evaluarCalidadEmpresa({ perfil: perfil(3_000_000), finnhub_reportado: cincoBuenos, fcf_ttm: null, industria: 'Technology', ahora: AHORA });
    expect(c.fcf_consistente.estado).toBe('cumple');
    expect(c.fcf_consistente.texto).toContain('12 meses');
  });
  it('con TTM negativo sigue incumpliendo aunque falte el dato de otros años', () => {
    expect(evaluarCalidadEmpresa({ perfil: perfil(50_000), finnhub_reportado: cincoBuenos, fcf_ttm: -1, industria: 'Technology', ahora: AHORA }).fcf_consistente.estado).toBe('incumple');
  });
  it('salud financiera: sin flujo de Finnhub, el último año sale del flujo de caja de Webull', async () => {
    const { evaluarSaludFinanciera } = await import('./salud-financiera');
    const s = evaluarSaludFinanciera({ income_statement: { ttm: { netIncome: 5 }, annual: [{ fiscalYear: 2025, netIncome: 4 }] }, webull_cash_flow: { annual: [{ fiscalYear: 2024, fcf: 3 }, { fiscalYear: 2025, fcf: 7 }] } });
    expect(s.flujo_caja).toMatchObject({ estado: 'positivo', anual: 7, fy: 'fy2025' });
    expect(s.resumen).toBe('solida');
  });
});

import { tendenciaFcfClara } from './calidad-empresa';
describe('v0.110: tendencia clara del flujo de caja libre', () => {
  const a = (...v: number[]) => v.map((valor, i) => ({ fy: `fy${2026 - i}`, valor }));   // de más reciente a más antiguo
  it('3 últimos positivos y crecientes con pérdidas anteriores pequeñas: sí', () => {
    expect(tendenciaFcfClara(a(500, 121, 115, -25, -7))).toBe(true);
  });
  it('v171 (caso SE): ya no importa el peso de las pérdidas anteriores', () => {
    expect(tendenciaFcfClara(a(4500, 3000, 1800, -2000, -600))).toBe(true);
  });
  it('v171 (caso STLA): el deterioro reciente no es tendencia clara', () => {
    expect(tendenciaFcfClara(a(-13500, -9600, 12100, 10900, 8600))).toBe(false);
  });
  it('los 3 últimos no crecen o alguno no es positivo: no', () => {
    expect(tendenciaFcfClara(a(500, 100, 115, -25, -7))).toBe(false);
    expect(tendenciaFcfClara(a(500, 121, -5, -25, -7))).toBe(false);
  });
  it('menos de 5 años: no', () => { expect(tendenciaFcfClara(a(500, 121, 115, -25))).toBe(false); });
  it('v0.115: sin TTM del proveedor la tendencia clara igual se aprueba con advertencia (y lo dice)', () => {
    const c = evaluarCalidadEmpresa({ perfil: perfil(25_788), webull_cash_flow: { success: true, annual: [2022, 2023, 2024, 2025, 2026].map((y, i) => ({ fiscalYear: y, fcf: [-7, -25, 115, 121, 500][i]! * 1e6, netStockIssRet: 0, netDebtIssRet: 0, cff: 0 })) }, fcf_ttm: null, industria: 'Technology', ahora: AHORA });
    expect(c.fcf_consistente.estado).toBe('advertencia');
    expect(c.fcf_consistente.texto).toContain('No hay dato de los últimos 12 meses');
  });
});

import { esReit } from './calidad-empresa';
describe('v0.111: REIT — la pregunta 4 no aplica', () => {
  it('reconoce REIT por lista, industria de Finnhub o industrias de Webull', () => {
    expect(esReit('VICI', 'Real Estate')).toBe(true);
    expect(esReit('XYZ', 'Equity Real Estate Investment Trusts (REITs)')).toBe(true);
    expect(esReit('XYZ', 'Real Estate', ['Specialized REITs'])).toBe(true);
    expect(esReit('CBRE', 'Real Estate')).toBe(false);
  });
  it('un REIT que crece con deuda: pregunta 4 = no_aplica (no advertencia); la 3 se evalúa normal', () => {
    const wb = { success: true, annual: [2022, 2023, 2024, 2025, 2026].map(y => ({ fiscalYear: y, fcf: 100e6, netStockIssRet: 500e6, netDebtIssRet: 800e6, cff: 1300e6 })) };
    const c = evaluarCalidadEmpresa({ ticker: 'AMT', perfil: perfil(90_000), webull_cash_flow: wb, fcf_ttm: 100e6, industria: 'Real Estate', ahora: AHORA });
    expect(c.autofinanciado.estado).toBe('no_aplica');
    expect(c.fcf_consistente.estado).toBe('cumple');
    const nr = evaluarCalidadEmpresa({ ticker: 'XYZ', perfil: perfil(90_000), webull_cash_flow: wb, fcf_ttm: 100e6, industria: 'Technology', ahora: AHORA });
    expect(nr.autofinanciado.estado).toBe('advertencia');
  });
});

describe('v0.112: bancos — la pregunta 3 se mide con la utilidad neta', () => {
  const inc = (anuales: number[], ttm: number | null) => ({ annual: anuales.map((n, i) => ({ fiscalYear: 2022 + i, netIncome: n * 1e6 })), ttm: ttm === null ? {} : { netIncome: ttm * 1e6 } });
  const banco = (anuales: number[], ttm: number | null) => evaluarCalidadEmpresa({ ticker: 'JPM', perfil: perfil(600_000), income_statement: inc(anuales, ttm), fcf_ttm: -50e9, industria: 'Banking', ahora: AHORA });
  it('utilidad neta positiva 5 de 5 años y 12 meses: cumple aunque el flujo de caja sea negativo', () => {
    const c = banco([37000, 48000, 50000, 58000, 54000], 55000);
    expect(c.fcf_consistente).toMatchObject({ estado: 'cumple', metrica: 'utilidad_neta', positivos: 5 });
    expect(c.fcf_consistente.texto).toContain('Utilidad neta positiva');
    expect(c.fcf_consistente.texto).toContain('CET1');
    expect(c.fuente_flujo).toBe('estado_resultados');
  });
  it('utilidad neta con pérdidas repetidas: no hay compra', () => {
    expect(banco([-1000, -500, 400, 300, 200], 450).fcf_consistente.estado).toBe('incumple');
  });
  it('utilidad neta de los últimos 12 meses negativa: no hay compra', () => {
    expect(banco([10, 11, 12, 13, 14], -5).fcf_consistente.estado).toBe('incumple');
  });
  it('la pregunta 4 sigue sin aplicar en bancos y una empresa normal sigue con flujo de caja', () => {
    expect(banco([10, 11, 12, 13, 14], 15).autofinanciado.estado).toBe('no_aplica');
    expect(evaluarCalidadEmpresa({ perfil: perfil(600_000), finnhub_reportado: cincoBuenos, fcf_ttm: 5, industria: 'Technology', ahora: AHORA }).fcf_consistente.metrica).toBe('fcf');
  });
});

describe('v160: REIT (flujo operativo en la pregunta 3) y eléctricas (pregunta 4 no aplica)', () => {
  const filaO = (fiscalYear: number, cfo: number, capex: number) => ({ fiscalYear, cfo, fcf: cfo + capex, netStockIssRet: 2e9, netDebtIssRet: 3e9, cff: 5e9 });
  const o = { success: true, annual: [filaO(2021, 1.9e9, -6.9e9), filaO(2022, 2.2e9, -8.6e9), filaO(2023, 3.0e9, -8.2e9), filaO(2024, 3.6e9, -3.4e9), filaO(2025, 4.0e9, -4.8e9)] };
  it('O: con flujo de caja libre negativo en 4 de 5 años, el REIT cumple con el flujo operativo', () => {
    const c = evaluarCalidadEmpresa({ ticker: 'O', perfil: perfil(56_000), webull_cash_flow: o, fcf_ttm: -1e9, industria: 'Real Estate', ahora: AHORA });
    expect(c.fcf_consistente.metrica).toBe('flujo_operativo');
    expect(c.fcf_consistente.estado).toBe('cumple');
    expect(c.fcf_consistente.positivos).toBe(5);
    expect(c.fcf_consistente.texto).toContain('flujo operativo');
    expect(c.autofinanciado.estado).toBe('no_aplica');
  });
  it('un REIT con flujo operativo negativo sigue incumpliendo', () => {
    const malo = { success: true, annual: [filaO(2021, -1e9, -1e9), filaO(2022, -1e9, -1e9), filaO(2023, 1e9, -1e9), filaO(2024, -1e9, -1e9), filaO(2025, -1e9, -1e9)] };
    expect(evaluarCalidadEmpresa({ ticker: 'O', perfil: perfil(56_000), webull_cash_flow: malo, fcf_ttm: null, industria: 'Real Estate', ahora: AHORA }).fcf_consistente.estado).toBe('incumple');
  });
  it('NEE: eléctrica con deuda creciente = pregunta 4 no aplica; la 3 sigue con el flujo de caja libre', () => {
    const f = (fy: number, fcf: number, debt: number) => ({ fiscalYear: fy, cfo: fcf + 1e10, fcf, netStockIssRet: 0, netDebtIssRet: debt, cff: debt });
    const nee = { success: true, annual: [f(2021, 5e8, 8e9), f(2022, -1.5e9, 4e9), f(2023, 1.75e9, 6e9), f(2024, 4.75e9, 11e9), f(2025, 3.2e9, 17e9)] };
    const c = evaluarCalidadEmpresa({ ticker: 'NEE', perfil: perfil(150_000), webull_cash_flow: nee, fcf_ttm: 3e9, industria: 'Utilities', ahora: AHORA });
    expect(c.autofinanciado.estado).toBe('no_aplica');
    expect(c.fcf_consistente.metrica).toBe('fcf');
  });
  it('una empresa que no es eléctrica con la misma deuda sigue en advertencia', () => {
    const f = (fy: number, fcf: number, debt: number) => ({ fiscalYear: fy, cfo: fcf + 1e10, fcf, netStockIssRet: 0, netDebtIssRet: debt, cff: debt });
    const x = { success: true, annual: [f(2021, 5e8, 8e9), f(2022, 1e9, 4e9), f(2023, 1.75e9, 6e9), f(2024, 4.75e9, 11e9), f(2025, 3.2e9, 17e9)] };
    expect(evaluarCalidadEmpresa({ ticker: 'XYZ', perfil: perfil(150_000), webull_cash_flow: x, fcf_ttm: 3e9, industria: 'Technology', ahora: AHORA }).autofinanciado.estado).toBe('advertencia');
  });
});

describe('v171 (caso PCAR): empresas con brazo financiero propio', () => {
  it('la pregunta 4 no aplica a PCAR aunque entre deuda; a otra empresa sí le aplica', () => {
    const wb = { success: true, annual: [2022, 2023, 2024, 2025, 2026].map(y => ({ fiscalYear: y, fcf: 100e6, netStockIssRet: 0, netDebtIssRet: 800e6, cff: 800e6 })) };
    const pcar = evaluarCalidadEmpresa({ ticker: 'PCAR', perfil: perfil(56_000), webull_cash_flow: wb, fcf_ttm: 100e6, industria: 'Machinery', ahora: AHORA });
    expect(pcar.autofinanciado.estado).toBe('no_aplica');
    const otra = evaluarCalidadEmpresa({ ticker: 'XYZ', perfil: perfil(56_000), webull_cash_flow: wb, fcf_ttm: 100e6, industria: 'Machinery', ahora: AHORA });
    expect(otra.autofinanciado.estado).toBe('advertencia');
  });
});

describe('v172: moneda del flujo de caja', () => {
  it('toma la moneda de Webull (STLA en EUR) y por omisión USD', () => {
    const wb = (cur: string | undefined) => ({ success: true, annual: [2022, 2023, 2024, 2025, 2026].map(y => ({ fiscalYear: y, ...(cur ? { currency: cur } : {}), fcf: 100e6, netStockIssRet: 0, netDebtIssRet: 0, cff: 0 })) });
    expect(evaluarCalidadEmpresa({ ticker: 'XYZ', perfil: perfil(56_000), webull_cash_flow: wb('EUR'), fcf_ttm: 1, industria: 'Technology', ahora: AHORA }).fcf_consistente.moneda).toBe('EUR');
    expect(evaluarCalidadEmpresa({ ticker: 'XYZ', perfil: perfil(56_000), webull_cash_flow: wb(undefined), fcf_ttm: 1, industria: 'Technology', ahora: AHORA }).fcf_consistente.moneda).toBe('USD');
  });
});
