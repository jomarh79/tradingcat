import { describe, it, expect } from 'vitest';
import { resumenSimple, motivoProyeccion, avisoProyeccion } from './resumen-simple';

describe('resumenSimple', () => {
  it('ABT: recompra permitida pero valuación cara => ESPERAR explicado', () => {
    const r = resumenSimple({
      decision: 'ESPERAR', tipo_evaluacion: 'recompra', fundamental: { veredicto: 'ACEPTABLE', puntaje: 70 }, salud_resumen: 'solida',
      dividendo: { estado: 'paga_verde', actual: 0.607, promedio: 0.49 },
      recompra: { disparada: true, senales: ['NIVEL_PASADO'], condicion: { permitida: true, en_perdida: false } },
      per: { actual: 38.2, promedio: 29.1, relacion: 'por_encima' }, ganancia_anualizada_pct: -5.27,
    });
    const t = r.lineas.map(l => `${l.titulo}: ${l.texto}`).join('\n');
    expect(t).toContain('gana dinero y le sobra efectivo (calificación 70 de 100)');
    expect(t).toContain('38.2 veces');
    expect(t).toContain('perderías un 5.3% al año');
    expect(t).toContain('ya vendiste una parte con ganancia');
    expect(t).toContain('la valuación sigue frenando');
    expect(r.resultado).toContain('ESPERAR. Todo lo demás');
  });
  it('sin datos no inventa líneas', () => {
    expect(resumenSimple({ decision: null, tipo_evaluacion: null }).lineas).toEqual([]);
  });
  it('no permitida', () => {
    const r = resumenSimple({ decision: 'NO_RECOMPRAR', tipo_evaluacion: 'recompra', recompra: { disparada: false, senales: [], condicion: { permitida: false, en_perdida: false } } });
    expect(r.lineas.some(l => l.texto.includes('no se recompra'))).toBe(true);
  });
});

describe('resumenSimple NO_EVALUABLE', () => {
  it('explica por qué', () => {
    const r = resumenSimple({ decision: 'NO_EVALUABLE', tipo_evaluacion: 'recompra', faltantes: ['condicion_recompra'], motivos: [] });
    expect(r.lineas.find(l => l.titulo === 'Por qué no se pudo evaluar')?.texto).toContain('condicion_recompra');
  });
});

describe('resumenSimple proyección no calculable', () => {
  it('dice por qué', () => {
    const r = resumenSimple({ decision: 'ESPERAR', tipo_evaluacion: 'nueva_posicion', ganancia_anualizada_pct: null, proyeccion_motivo: 'sin EPS proyectado' });
    expect(r.lineas.find(l => l.titulo === 'Proyección')?.texto).toContain('sin EPS proyectado');
  });
});

describe('resumenSimple plan de salida', () => {
  it('CAT: mantener con plan de salida', () => {
    const r = resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', salida: { hechas: 0, total: 2, siguiente: 1, nivel: '772', distancia: 'faltan +31.6% para llegar al nivel', exigida: null } });
    expect(r.lineas.find(l => l.titulo === 'Plan de salida')?.texto).toContain('0 de 2 salidas');
    expect(r.lineas.find(l => l.titulo === 'Plan de salida')?.texto).toContain('772');
  });
});

describe('resumenSimple revisión semestral', () => {
  it('revisar venta 100%', () => {
    const r = resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', revision: { resultado: 'revisar_venta_100', anualizado_pct: -5.27, minimo_pct: 10, deterioros: 0, sin_datos: 0, motivos: ['Rendimiento anualizado -5.27% por debajo de 10%'] } });
    const t = r.lineas.find(l => l.titulo === 'Revisión semestral')!.texto;
    expect(t).toContain('REVISAR LA VENTA DEL 100%'); expect(t).toContain('nunca es automática'); expect(t).toContain('-5.27%');
  });
  it('mantener y no evaluable', () => {
    expect(resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', revision: { resultado: 'mantener', anualizado_pct: 19.5, minimo_pct: 10, deterioros: 0, sin_datos: 0, motivos: [] } }).lineas[0]!.texto).toContain('todo en orden: rinde 19.5%');
    expect(resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', revision: { resultado: 'no_evaluable', anualizado_pct: 19.5, minimo_pct: 10, deterioros: 0, sin_datos: 3, motivos: ['Fundamentales no evaluables'] } }).lineas[0]!.texto).toContain('3 de 4 revisiones');
  });
});

describe('v167: «Por qué se vende»', () => {
  const base = { decision: 'VENDER', tipo_evaluacion: 'posicion_abierta' } as const;
  it('pregunta 4: dice que las ganancias se las come la deuda con los años', () => {
    const r = resumenSimple({ ...base, calidad: { p3: { estado: 'cumple', texto: 'ok' }, p4: { estado: 'advertencia', texto: 'En los últimos 3 años: 0 con flujo de caja libre negativo y 2 con entrada neta grande de dinero por deuda o acciones (más del 50% de su flujo de caja libre).' } } });
    const l = r.lineas.find(x => x.titulo === 'Por qué se vende');
    expect(l?.texto).toContain('pregunta 4');
    expect(l?.texto).toContain('en 2 de los últimos 3 años');
    expect(l?.texto).toContain('no solo por el negocio');   // v171: con flujo positivo no se dice «las ganancias se las come la deuda»
    expect(l?.texto).not.toContain('se las come la deuda');
    expect(l?.texto).not.toContain('salió negativo');
  });
  it('v171: con ganancias y flujo negativo (BA) sí dice que se las come la deuda; sin ganancias (ATEC) no lo dice', () => {
    const p4 = { estado: 'advertencia', texto: 'En los últimos 3 años: 2 con flujo de caja libre negativo y 1 con entrada neta grande de dinero por deuda o acciones (más del 50% de su flujo de caja libre).' };
    const ba = resumenSimple({ ...base, salud_resumen: 'mixta', calidad: { p3: { estado: 'cumple', texto: '' }, p4 } }).lineas.find(x => x.titulo === 'Por qué se vende')?.texto;
    expect(ba).toContain('se las come la deuda');
    const atec = resumenSimple({ ...base, salud_resumen: 'debil', calidad: { p3: { estado: 'cumple', texto: '' }, p4 } }).lineas.find(x => x.titulo === 'Por qué se vende')?.texto;
    expect(atec).not.toContain('se las come la deuda');
    expect(atec).toContain('No genera ganancias ni efectivo');
  });
  it('v171: la señal concreta y la consulta agotada se dicen claro', () => {
    expect(motivoProyeccion({ motivo: 'sin P/E', avisos: ['Valuación: /api/fundamentals tiempo agotado'] })).toContain('se agotó');
    expect(motivoProyeccion({ motivo: 'sin P/E', avisos: [] })).toBe('sin P/E');
    expect(avisoProyeccion({ pe_objetivo: 118, origen_pe: 'histórico', per: { per_actual: 25 } })).toContain('más del triple');
    expect(avisoProyeccion({ pe_objetivo: 30, origen_pe: 'histórico', per: { per_actual: 25 } })).toBeNull();
  });
  it('pregunta 3 incumple: la nombra; sin problemas no aparece; en una compra tampoco', () => {
    expect(resumenSimple({ ...base, calidad: { p3: { estado: 'incumple', texto: 'positivo en 1 de 5 años' }, p4: null } }).lineas.find(x => x.titulo === 'Por qué se vende')?.texto).toContain('pregunta 3');
    expect(resumenSimple({ ...base, calidad: { p3: { estado: 'cumple', texto: '' }, p4: { estado: 'cumple', texto: '' } } }).lineas.find(x => x.titulo === 'Por qué se vende')).toBeUndefined();
    expect(resumenSimple({ decision: 'ESPERAR', tipo_evaluacion: 'nueva_posicion', calidad: { p4: { estado: 'advertencia', texto: '' } } }).lineas.find(x => x.titulo === 'Por qué se vende')).toBeUndefined();
  });
});

describe('v168: «por qué» en vender, mantener, recomprar y bajo vigilancia', () => {
  const ci = { decision: 'VENDER', tipo_evaluacion: 'posicion_abierta', salida_pcp: { motivo: 'senal_salida', nivel: null, exigida: { decision: 'VENDER', porcentaje: 100 }, senal_salida: true },
    calidad: { p3: { estado: 'cumple', texto: '' }, p4: { estado: 'cumple', texto: '' } } } as const;
  const linea = (e: Parameters<typeof resumenSimple>[0], t: string) => resumenSimple(e).lineas.find(x => x.titulo === t)?.texto;
  it('CI (PCP): la venta se explica por la señal de salida, aunque las preguntas de calidad estén bien', () => {
    const t = linea(ci as never, 'Por qué se vende');
    expect(t).toContain('señal de salida técnica');
    expect(t).toContain('solo tienes una compra');
    expect(t).toContain('la Oficina nunca vende sola');
    expect(t).not.toContain('pregunta 4');
  });
  it('venta por nivel de salida, stop y por calidad juntas', () => {
    expect(linea({ ...ci, salida_pcp: { ...ci.salida_pcp, motivo: 'nivel_planeado', nivel: 'TP1 = 316' } } as never, 'Por qué se vende')).toContain('TP1 = 316');
    expect(linea({ ...ci, salida_pcp: { ...ci.salida_pcp, motivo: 'stop' } } as never, 'Por qué se vende')).toContain('tocó tu stop');
    const t = linea({ ...ci, calidad: { p3: { estado: 'incumple', texto: 'positivo en 2 de 5 años.' }, p4: { estado: 'cumple', texto: '' } } } as never, 'Por qué se vende');
    expect(t).toContain('También: no genera efectivo');
  });
  it('PMP: usa el detalle de la salida exigida', () => {
    const t = linea({ decision: 'VENDER', tipo_evaluacion: 'posicion_abierta', salida: { hechas: 0, total: 2, siguiente: 1, nivel: '63', distancia: null, exigida: 'VENDER 25%', exigida_detalle: 'El precio llegó al nivel 63' } } as never, 'Por qué se vende');
    expect(t).toContain('El precio llegó al nivel 63');
  });
  it('MANTENER explica que no hay condición de salida ni problema de calidad', () => {
    const t = linea({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', salida_pcp: { motivo: null, nivel: null, exigida: null, senal_salida: false }, calidad: { p3: { estado: 'cumple', texto: '' }, p4: null } } as never, 'Por qué se mantiene');
    expect(t).toContain('ninguna condición para vender');
    expect(t).toContain('no hay señal de salida');
    expect(t).toContain('no falla ninguna pregunta de calidad');
  });
  it('RECOMPRAR junta señales, tu regla, valuación y proyección', () => {
    const t = linea({ decision: 'RECOMPRAR', tipo_evaluacion: 'recompra', recompra: { disparada: true, senales: ['RSI_SOBREVENTA'], condicion: { permitida: true, en_perdida: true, venta_parcial_con_ganancia: false } }, per: { actual: 10, promedio: 15, relacion: 'por_debajo' }, ganancia_anualizada_pct: 20 } as never, 'Por qué se recompra');
    expect(t).toContain('sobreventa');
    expect(t).toContain('va perdiendo');
    expect(t).toContain('barata');
    expect(t).toContain('Tú autorizas');
  });
  it('MANTENER_BAJO_VIGILANCIA cita la revisión semestral', () => {
    const t = linea({ decision: 'MANTENER_BAJO_VIGILANCIA', tipo_evaluacion: 'posicion_abierta', revision: { resultado: 'revisar_venta_100', anualizado_pct: -5, minimo_pct: 10, deterioros: 0, sin_datos: 0, motivos: ['rinde -5% al año, menos del 10%'] } } as never, 'Por qué bajo vigilancia');
    expect(t).toContain('revisión semestral');
    expect(t).toContain('primeras en venderse');
  });
});

describe('v169: nivel ignorado por estar en pérdida', () => {
  it('MANTENER explica que un nivel solo da venta con ganancia', () => {
    const t = resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', salida_pcp: { motivo: null, nivel: null, exigida: null, senal_salida: true, nivel_ignorado: true, costo: '270.62', precio: '268.19' } }).lineas.find(x => x.titulo === 'Por qué se mantiene')?.texto;
    expect(t).toContain('un nivel solo da venta con ganancia');
    expect(t).toContain('270.62');
  });
});

describe('v170: señal concreta y recompra por nivel', () => {
  it('VENDER nombra la señal concreta', () => {
    const t = resumenSimple({ decision: 'VENDER', tipo_evaluacion: 'posicion_abierta', salida_pcp: { motivo: 'senal_salida', nivel: null, exigida: { decision: 'VENDER', porcentaje: 100 }, senal_salida: true, senales: ['RSI_SOBRECOMPRA: RSI 78'] } }).lineas.find(x => x.titulo === 'Por qué se vende')?.texto;
    expect(t).toContain('RSI_SOBRECOMPRA: RSI 78');
  });
  it('MANTENER con nivel y pérdida ≥10% sugiere recompra', () => {
    const t = resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', salida_pcp: { motivo: null, nivel: null, exigida: null, senal_salida: true, nivel_ignorado: true, nivel_recompra: true, costo: '270', precio: '240' } }).lineas.find(x => x.titulo === 'Por qué se mantiene')?.texto;
    expect(t).toContain('recompra');
  });
});

describe('v172: señal de recompra con marca de vigilancia', () => {
  it('dice que no se recompra aunque haya señal', () => {
    const r = resumenSimple({ decision: 'VENDER', tipo_evaluacion: 'posicion_abierta', recompra: { disparada: true, senales: ['KONCORDE_BAJO_CERO'], condicion: { permitida: true, en_perdida: true, vigilancia_tp: true } } });
    expect(r.lineas.find(x => x.titulo === 'Precio y señal técnica')?.texto).toContain('no se recompra');
  });
});

describe('v173: «Por qué» en decisiones de entrada', () => {
  const linea = (e: Record<string, unknown>, t: string) => resumenSimple({ tipo_evaluacion: 'nueva_posicion', ...(e as Record<string, unknown>) } as never).lineas.find(x => x.titulo === t)?.texto;
  it('NO_COMPRAR dice las razones que bloquean', () => {
    const t = linea({ decision: 'NO_COMPRAR', portafolio: 'PMP', per: { actual: 20.8, promedio: 15.3, relacion: 'por_encima' }, ganancia_anualizada_pct: -3.6 }, 'Por qué no se compra');
    expect(t).toContain('cara frente a su promedio');
    expect(t).toContain('También:');
  });
  it('ESPERAR en PCP dice cuántas señales hay; COMPRAR dice que se cumplen las reglas', () => {
    expect(linea({ decision: 'ESPERAR', portafolio: 'PCP', entrada: { confirmada: false, minimas: 2, cumplidas: 1 } }, 'Por qué espera')).toContain('hay 1 y se piden 2');
    expect(linea({ decision: 'COMPRAR', portafolio: 'PCP', entrada: { confirmada: true, minimas: 2, cumplidas: 3 } }, 'Por qué se compra')).toContain('3 señal(es)');
  });
  it('no agrega nada en una posición abierta', () => {
    const r = resumenSimple({ decision: 'ESPERAR', tipo_evaluacion: 'recompra', portafolio: 'PCP', entrada: { confirmada: false, minimas: 2, cumplidas: 1 } });
    expect(r.lineas.find(x => x.titulo === 'Por qué espera')).toBeUndefined();
  });
});

describe('v174: línea «Con dividendos»', () => {
  const l = (p: string) => resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', portafolio: p, ganancia_anualizada_pct: 7, dividendo_anual_pct: 4 }).lineas.find(x => x.titulo === 'Con dividendos')?.texto;
  it('PMP la muestra; PLP y PCP no', () => {
    expect(l('PMP')).toContain('11% al año');
    expect(l('PMP')).toContain('solo con el precio');
    expect(l('PLP')).toBeUndefined();   // v175: en PLP no hay línea aparte: la Proyección ya trae un solo porcentaje (precio + dividendos)
    expect(l('PCP')).toBeUndefined();
  });
});

describe('v175: PLP un solo porcentaje', () => {
  const t = (p: string) => resumenSimple({ decision: 'MANTENER', tipo_evaluacion: 'posicion_abierta', portafolio: p, ganancia_anualizada_pct: 7, dividendo_anual_pct: 4 }).lineas.find(x => x.titulo === 'Proyección')?.texto;
  it('PLP suma precio y dividendos en la Proyección y no habla del mínimo; PMP y PCP siguen con el precio', () => {
    expect(t('PLP')).toContain('ganarías un 11% al año');
    expect(t('PLP')).not.toContain('mínimo');
    expect(t('PMP')).toContain('ganarías un 7% al año');
    expect(t('PCP')).toContain('ganarías un 7% al año');
  });
});
