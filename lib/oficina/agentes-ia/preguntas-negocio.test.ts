import { describe, expect, it } from 'vitest';
import { responderPreguntasNegocio, validarRespuestasNegocio } from './preguntas-negocio';
import type { PerfilNegocio } from './preguntas-negocio';
import type { LlamadaModelo } from './cliente-openai';

const perfil: PerfilNegocio = { ticker: 'MSFT', nombre: 'Microsoft', industria: 'Technology', pais: 'US', notas: null, margen_operativo_pct: 47, margen_neto_pct: 41.2 };
const buena = { como_gana_dinero: { puede_explicarlo: true, frases: ['Empresas y personas pagan por software y la nube.', 'Pagan porque sus operaciones dependen de ello.', 'Pagan cada mes o cada año y el margen operativo ronda 47%.'] }, ventaja_competitiva: { existe: 'si', cual: 'Costos de cambio muy altos en software empresarial.' } };
const falsa = (...jsons: unknown[]): LlamadaModelo => { let i = 0; return async () => { const j = jsons[Math.min(i++, jsons.length - 1)]; return { ok: true, texto: JSON.stringify(j), json: j, modelo: 'm' }; }; };

describe('v0.100: preguntas 1 y 2 (IA)', () => {
  it('respuesta buena: ambas cumplen', async () => {
    const r = await responderPreguntasNegocio(falsa(buena), 'm', perfil);
    expect(r.como_gana_dinero.estado).toBe('cumple');
    expect(r.como_gana_dinero.frases).toHaveLength(3);
    expect(r.ventaja_competitiva).toMatchObject({ estado: 'cumple', existe: 'si' });
    expect(r.no_verificada).toBe(true);
  });
  it('no puede explicarlo o sin ventaja = advertencia (no bloquea)', async () => {
    const r = await responderPreguntasNegocio(falsa({ como_gana_dinero: { puede_explicarlo: false, frases: [] }, ventaja_competitiva: { existe: 'no', cual: null } }), 'm', perfil);
    expect(r.como_gana_dinero.estado).toBe('advertencia');
    expect(r.ventaja_competitiva).toMatchObject({ estado: 'advertencia', existe: 'no' });
    expect((await responderPreguntasNegocio(falsa({ ...buena, ventaja_competitiva: { existe: 'dudosa', cual: null } }), 'm', perfil)).ventaja_competitiva.estado).toBe('advertencia');
  });
  it('rechaza frases que no son 3, cifras inventadas y «si» sin explicar; reintenta una vez', async () => {
    expect(validarRespuestasNegocio({ ...buena, como_gana_dinero: { puede_explicarlo: true, frases: ['a', 'b'] } }, perfil).ok).toBe(false);
    expect(validarRespuestasNegocio({ ...buena, como_gana_dinero: { puede_explicarlo: true, frases: ['a', 'b', 'Su margen es 63%.'] } }, perfil).ok).toBe(false);
    expect(validarRespuestasNegocio({ ...buena, ventaja_competitiva: { existe: 'si', cual: null } }, perfil).ok).toBe(false);
    expect(validarRespuestasNegocio(buena, perfil).ok).toBe(true);
    const mala = { ...buena, como_gana_dinero: { puede_explicarlo: true, frases: ['a'] } };
    const r = await responderPreguntasNegocio(falsa(mala, buena), 'm', perfil);
    expect(r.como_gana_dinero.estado).toBe('cumple');
  });
  it('si la IA falla o nunca valida: sin datos con aviso, sin lanzar', async () => {
    const caida: LlamadaModelo = async () => ({ ok: false, error: 'timeout' });
    const r = await responderPreguntasNegocio(caida, 'm', perfil);
    expect(r.como_gana_dinero.estado).toBe('sin_datos');
    expect(r.avisos[0]).toContain('timeout');
    const rota: LlamadaModelo = async () => { throw new Error('boom'); };
    expect((await responderPreguntasNegocio(rota, 'm', perfil)).avisos[0]).toContain('boom');
    expect((await responderPreguntasNegocio(falsa({ x: 1 }), 'm', perfil)).ventaja_competitiva.estado).toBe('sin_datos');
  });
});

describe('v0.101: margen negativo y años', () => {
  it('un margen negativo del perfil puede escribirse sin signo; un año es válido', () => {
    const p = { ...perfil, margen_operativo_pct: -0.5, margen_neto_pct: 2.1 };
    const b = { ...buena, como_gana_dinero: { puede_explicarlo: true, frases: ['Cobra por uso de su base de datos.', 'Fundada en 2007, sus clientes pagan por no gestionarla.', 'Cobra cada mes y su margen operativo es de 0.5% negativo.'] } };
    expect(validarRespuestasNegocio(b, p).ok).toBe(true);
  });
});
