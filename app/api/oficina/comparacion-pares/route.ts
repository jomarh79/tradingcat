import { NextResponse } from 'next/server'
import { isOwnerRequest } from '@/lib/api-auth'
import { leerConfigDatos } from '@/lib/oficina/agentes-ia'
import { leer } from '@/lib/oficina/agentes-ia/datos-reales'
import { FINNHUB_CABECERA_CLAVE, FINNHUB_URL_BASE } from '@/lib/oficina/agentes-ia/constantes'
import { obtenerComparacionPares } from '@/lib/oficina/conexion/comparacion-pares'
import { esIndustriaFinanciera } from '@/lib/oficina/conexion/salud-financiera'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'
export const maxDuration = 120

/**
 * POST /api/oficina/comparacion-pares
 * Cabecera: Authorization: Bearer <access_token de la sesión de Supabase>
 * Body: { "ticker": "WM", "competidores": "RSG, WCN, GFL, CLH" }
 *
 * v0.127: la misma comparación con competidores que hace la Oficina (Webull primero, Finnhub para lo demás), pero sola, desde la watchlist.
 * Solo calcula y devuelve: no guarda nada, no crea corridas, no llama a ningún modelo de IA y no opera.
 */

let lastCall = 0
const MIN_ESPERA_MS = 3_000
const TICKER_RE = /^[A-Z0-9.-]{1,12}$/

export async function POST(request: Request) {
  if (!(await isOwnerRequest(request))) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })
  const authorization = request.headers.get('authorization')
  if (!authorization) return NextResponse.json({ error: 'No autorizado' }, { status: 401 })

  const datos = leerConfigDatos(process.env)
  if (!datos.ok) {
    console.error('oficina/comparacion-pares: falta configuración de datos')
    return NextResponse.json({ ok: false, error: `Servidor sin configurar. Faltan: ${datos.faltan.join(', ')}` }, { status: 500 })
  }

  const body: unknown = await request.json().catch(() => null)
  const b = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : null
  const ticker = typeof b?.['ticker'] === 'string' ? b['ticker'].trim().toUpperCase() : ''
  const competidores = typeof b?.['competidores'] === 'string' ? b['competidores'].slice(0, 200) : ''
  if (!TICKER_RE.test(ticker)) return NextResponse.json({ ok: false, error: 'ticker inválido' }, { status: 400 })
  if (competidores.trim() === '') return NextResponse.json({ ok: false, error: 'Agrega al menos un competidor en la fila antes de comparar' }, { status: 400 })

  const now = Date.now()
  if (now - lastCall < MIN_ESPERA_MS) return NextResponse.json({ ok: false, error: 'Demasiado pronto, espera unos segundos' }, { status: 429 })
  lastCall = now

  try {
    const deps = { fetchFn: fetch, origen: datos.base_url ?? new URL(request.url).origin, authorization, finnhub_key: datos.finnhub_key }
    // Industria (solo para decidir si es financiera y qué métricas rankean); si no se puede leer, regla general.
    let financiera = false
    const pf = await leer(deps, `${FINNHUB_URL_BASE}/stock/profile2?symbol=${encodeURIComponent(ticker)}`, { Accept: 'application/json', [FINNHUB_CABECERA_CLAVE]: deps.finnhub_key })
    const ind = pf.ok && typeof pf.json === 'object' && pf.json !== null ? (pf.json as Record<string, unknown>)['finnhubIndustry'] : undefined
    if (typeof ind === 'string' && ind.trim() !== '') financiera = esIndustriaFinanciera(ind.trim())
    const comparacion = await obtenerComparacionPares(deps, ticker, competidores, { financiera })
    if (comparacion === null) return NextResponse.json({ ok: false, error: 'No hay competidores válidos para comparar' }, { status: 422 })
    return NextResponse.json({ ok: true, ticker, comparacion })
  } catch (e) {
    console.error('oficina/comparacion-pares: error inesperado', e instanceof Error ? e.name : 'desconocido')
    return NextResponse.json({ ok: false, error: 'Error inesperado' }, { status: 500 })
  }
}
