// v0.100 (decisión de Jaime, 28-nov): las dos primeras preguntas del informe de PCP y PMP las responde la IA con una llamada aparte (el Fundamental valida cada cifra
// de su texto y no sirve para prosa sobre el negocio):
//   1. ¿Cómo gana dinero esta empresa? En tres frases: quién paga, por qué paga, cada cuánto paga y qué margen queda. Si no puede, advertencia.
//   2. ¿Tiene una ventaja competitiva real? Si sí, cuál. Si no, advertencia.
// La IA solo ve el perfil (nombre, sector, país, tus notas de la watchlist) y dos márgenes calculados por código; responde con su conocimiento general del negocio,
// por eso la respuesta se marca «no verificada con datos». Nunca bloquea la compra: solo advierte. Si la llamada falla, queda «sin datos» (no se rellena).
import type { LlamadaModelo } from './cliente-openai';

export const VERSION_PROMPT_NEGOCIO = 'negocio.p1';
export const ESQUEMA_NOMBRE_NEGOCIO = 'respuestas_negocio_v1';
const MAX_CARACTERES_FRASE = 400;

export interface PerfilNegocio {
  ticker: string; nombre: string | null; industria: string | null; pais: string | null;
  /** Descripción del negocio y industrias de Webull (company-profile); null si no vino. */
  descripcion?: string | null; industrias?: string[];
  /** Tu campo Notas de la watchlist (lo que tú sabes del negocio). */
  notas: string | null;
  /** Márgenes TTM calculados por código (porcentaje); null si no hay dato. */
  margen_operativo_pct: number | null; margen_neto_pct: number | null;
}

export const ESQUEMA_NEGOCIO: Record<string, unknown> = {
  type: 'object', additionalProperties: false, required: ['como_gana_dinero', 'ventaja_competitiva'],
  properties: {
    como_gana_dinero: {
      type: 'object', additionalProperties: false, required: ['puede_explicarlo', 'frases'],
      properties: { puede_explicarlo: { type: 'boolean' }, frases: { type: 'array', items: { type: 'string' } } },
    },
    ventaja_competitiva: {
      type: 'object', additionalProperties: false, required: ['existe', 'cual'],
      properties: { existe: { type: 'string', enum: ['si', 'no', 'dudosa'] }, cual: { anyOf: [{ type: 'string' }, { type: 'null' }] } },
    },
  },
};

export const PROMPT_NEGOCIO = `Eres un analista de negocio que responde DOS preguntas sobre una empresa cotizada para un inversionista de largo plazo.
Recibes un objeto JSON con el perfil de la empresa (ticker, nombre, sector, país, descripción oficial del negocio, industrias, notas del inversionista y, si existen, el margen operativo y el margen neto de los últimos 12 meses). Apóyate primero en la descripción y en las notas.
1) como_gana_dinero: en EXACTAMENTE tres frases cortas y concretas explica de dónde sale el dinero: quién paga, por qué paga, cada cuánto paga (suscripción, compra única, recurrente...) y qué margen queda. Si no puedes explicarlo con claridad en tres frases (porque no conoces el negocio o es poco claro), pon puede_explicarlo en false y frases vacía.
2) ventaja_competitiva: ¿tiene una ventaja competitiva REAL y duradera (efectos de red, costos de cambio, escala, marca, patentes, activos difíciles de copiar...)? existe: «si», «no» o «dudosa». Si es «si», en cual escribe en una frase cuál es; si es «no» o «dudosa», cual puede explicar por qué o ir null. Sé crítico: una buena empresa no siempre tiene ventaja real.
Reglas: usa la descripción y las notas recibidas y, para completar, tu conocimiento general del negocio; no inventes cifras. Si mencionas un margen, usa EXACTAMENTE los que vienen en el perfil (si es negativo dilo con palabras, por ejemplo «margen operativo ligeramente negativo»). No escribas ninguna otra cifra, porcentaje ni monto. No hagas recomendaciones de compra ni venta. Responde en español. Responde solo con el objeto JSON pedido.`;

export type EstadoRespuesta = 'cumple' | 'advertencia' | 'sin_datos';
export interface RespuestasNegocio {
  como_gana_dinero: { estado: EstadoRespuesta; frases: string[]; texto: string };
  ventaja_competitiva: { estado: EstadoRespuesta; existe: 'si' | 'no' | 'dudosa' | null; cual: string | null; texto: string };
  modelo: string | null;
  /** Siempre true: la respuesta sale del conocimiento general del modelo, no de datos verificados. */
  no_verificada: true;
  avisos: string[];
}

const NUMERO_RE = /\d+(?:[.,]\d+)?/g;
const esTexto = (v: unknown): v is string => typeof v === 'string' && v.trim() !== '';
const esObjeto = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Valida la salida del modelo. Las cifras del texto solo pueden ser los márgenes recibidos (o números de una cifra como «tres»); lo demás se rechaza. */
export function validarRespuestasNegocio(json: unknown, perfil: PerfilNegocio): { ok: true; valor: { puede: boolean; frases: string[]; existe: 'si' | 'no' | 'dudosa'; cual: string | null } } | { ok: false; errores: string[] } {
  const e: string[] = [];
  if (!esObjeto(json)) return { ok: false, errores: ['la salida no es un objeto'] };
  const g = json['como_gana_dinero']; const v = json['ventaja_competitiva'];
  if (!esObjeto(g) || typeof g['puede_explicarlo'] !== 'boolean' || !Array.isArray(g['frases']) || !g['frases'].every(esTexto)) e.push('como_gana_dinero inválido (puede_explicarlo booleano y frases lista de textos)');
  if (!esObjeto(v) || !(v['existe'] === 'si' || v['existe'] === 'no' || v['existe'] === 'dudosa') || !(v['cual'] === null || esTexto(v['cual']))) e.push('ventaja_competitiva inválida (existe si/no/dudosa; cual texto o null)');
  if (e.length > 0) return { ok: false, errores: e };
  const go = g as Record<string, unknown>; const vo = v as Record<string, unknown>;
  const frases = (go['frases'] as string[]).map(f => f.trim());
  const puede = go['puede_explicarlo'] as boolean;
  if (puede && frases.length !== 3) e.push(`si puede_explicarlo es true, frases debe traer EXACTAMENTE 3 (trae ${frases.length})`);
  if (!puede && frases.length > 0) e.push('si puede_explicarlo es false, frases debe ir vacía');
  if (frases.some(f => f.length > MAX_CARACTERES_FRASE)) e.push(`cada frase debe tener como máximo ${MAX_CARACTERES_FRASE} caracteres`);
  if (vo['existe'] === 'si' && !esTexto(vo['cual'])) e.push('si existe es «si», cual debe explicar cuál es');
  // cifras: solo los márgenes del perfil (en 0 o 1 decimal) y números de una sola cifra
  const permitidos = new Set<string>();
  for (const m of [perfil.margen_operativo_pct, perfil.margen_neto_pct]) if (m !== null) for (const d of [0, 1]) permitidos.add(Math.abs(m).toFixed(d));   // sin signo: «-0.5%» se escribe como «0.5%» o «margen negativo de 0.5%»
  const textos = [...frases, typeof vo['cual'] === 'string' ? (vo['cual'] as string) : ''];
  for (const t of textos) for (const n of t.match(NUMERO_RE) ?? []) {
    const norm = n.replace(',', '.');
    if (/^\d$/.test(norm) || permitidos.has(norm) || /^(19|20)\d{2}$/.test(norm)) continue;   // una cifra, un margen del perfil o un año (fundación, etc.)
    e.push(`la cifra «${n}» no viene en los datos recibidos; no inventes cifras (solo puedes usar los márgenes del perfil)`);
  }
  if (e.length > 0) return { ok: false, errores: e };
  return { ok: true, valor: { puede, frases, existe: vo['existe'] as 'si' | 'no' | 'dudosa', cual: esTexto(vo['cual']) ? (vo['cual'] as string).trim() : null } };
}

const INTENTOS = 2;

export async function responderPreguntasNegocio(llamar: LlamadaModelo, modelo: string, perfil: PerfilNegocio): Promise<RespuestasNegocio> {
  const vacia = (aviso: string): RespuestasNegocio => ({
    como_gana_dinero: { estado: 'sin_datos', frases: [], texto: 'No se pudo obtener la respuesta de la IA.' },
    ventaja_competitiva: { estado: 'sin_datos', existe: null, cual: null, texto: 'No se pudo obtener la respuesta de la IA.' },
    modelo: null, no_verificada: true, avisos: [aviso],
  });
  const mensajes: { role: 'system' | 'user' | 'assistant'; content: string }[] = [{ role: 'system', content: PROMPT_NEGOCIO }, { role: 'user', content: JSON.stringify(perfil) }];
  let ultimos: string[] = [];
  try {
    for (let i = 1; i <= INTENTOS; i++) {
      const r = await llamar({ modelo, mensajes, esquema_nombre: ESQUEMA_NOMBRE_NEGOCIO, esquema: ESQUEMA_NEGOCIO } as Parameters<LlamadaModelo>[0]);
      if (!r.ok) return vacia(`preguntas 1 y 2: la IA no respondió (${r.error.slice(0, 160)})`);
      const v = validarRespuestasNegocio(r.json, perfil);
      if (v.ok) {
        const { puede, frases, existe, cual } = v.valor;
        const p1 = puede ? { estado: 'cumple' as const, frases, texto: frases.join(' ') }
          : { estado: 'advertencia' as const, frases: [], texto: 'La IA no pudo explicar en tres frases de dónde sale el dinero de esta empresa: no estás en condiciones de comprar sin entender el negocio.' };
        const p2 = existe === 'si' ? { estado: 'cumple' as const, existe, cual, texto: `Sí: ${cual ?? ''}` }
          : { estado: 'advertencia' as const, existe, cual, texto: `${existe === 'no' ? 'No tiene una ventaja competitiva real.' : 'La ventaja competitiva es dudosa.'}${cual !== null ? ` ${cual}` : ''}` };
        return { como_gana_dinero: p1, ventaja_competitiva: p2, modelo: r.modelo, no_verificada: true, avisos: [] };
      }
      ultimos = v.errores;
      mensajes.push({ role: 'assistant', content: r.texto });
      mensajes.push({ role: 'user', content: `Tu respuesta fue rechazada: ${ultimos.join('; ')}. Corrige SOLO eso y responde de nuevo el objeto JSON completo.` });
    }
    return vacia(`preguntas 1 y 2: la respuesta de la IA no pasó la validación (${ultimos.join('; ').slice(0, 200)})`);
  } catch (err) {
    return vacia(`preguntas 1 y 2: error al llamar a la IA (${err instanceof Error ? err.message.slice(0, 160) : 'desconocido'})`);
  }
}
