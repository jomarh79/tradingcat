import { describe, it, expect } from 'vitest';
import { resumenSimple } from './resumen-simple';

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
