import { NextResponse } from 'next/server'
import { isOwnerRequest } from '@/lib/api-auth'
import { getWebullAccessToken } from '@/lib/webull-auth'
import { WebullError, webullConfigurado, webullGet } from '../webull/webull-get'
import { MONEDA_PRECIO, monedaDeFila, unaFilaPorAnio } from '@/lib/oficina/conexion/moneda-anual'
import { aUsd, crearTasaAUsd } from '@/lib/oficina/conexion/conversion-usd'

// GET /api/fundamentals?symbol=AAPL
// Trae P/E, P/S, Payout Ratio y Dividend Yield desde Finnhub (plan gratuito) — valores actuales (TTM),
// más el promedio de esos mismos ratios entre las empresas comparables de su sector (peers).
// También trae el historial propio (últimos 5 años de 10-K) incluyendo flujo de caja operativo y
// capital contable, usado en el chart page para construir las series diarias de P/E, P/S, P/CF y P/B.
// v0.128: el historial propio usa Webull PRIMERO (estado de resultados y flujo de caja anuales, solo si la petición trae la sesión del dueño) y Finnhub
// completa lo que Webull no trae (capital contable, dividendos) o lo reemplaza si Webull falla. Para empresas con varias clases de acciones
// (GOOG/GOOGL) el 10-K de Finnhub se pide con el símbolo de la clase que presenta el reporte.

const FINNHUB_URL = 'https://finnhub.io/api/v1'
const FETCH_TIMEOUT_MS = 10_000
const MAX_PEERS = 6

// Los fundamentales cambian poco: se reutilizan horas, no segundos (el plan gratuito permite ~60 llamadas/min)
const TTL_OK_MS = 6 * 60 * 60 * 1000
const TTL_EMPTY_MS = 30 * 60 * 1000   // símbolo sin datos (ETF, ticker inválido)
const TTL_PARTIAL_MS = 2 * 60 * 1000  // algo falló (peers, historial): se reintenta pronto
const MAX_METRICS = 300
const MAX_RESPONSES = 80

// Acepta AAPL, BRK.B, BF-B, etc.
const SYMBOL_RE = /^[A-Z0-9][A-Z0-9.\-]{0,11}$/

// Preferimos una variable privada; NEXT_PUBLIC_ queda como respaldo para no romper el despliegue actual.
// (Una variable NEXT_PUBLIC_ se incrusta en el JavaScript del navegador.)
const getApiKey = () => process.env.FINNHUB_API_KEY || process.env.NEXT_PUBLIC_FINNHUB_KEY

/* ─────────────────────────────────────────────────────────────
   CLIENTE FINNHUB + CACHÉ
───────────────────────────────────────────────────────────── */

class FinnhubError extends Error {
  status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

// La clave va en un header (no en la URL) para que no quede en logs ni en mensajes de error
async function finnhubGet(path: string, params: Record<string, string>, apiKey: string): Promise<any> {
  const res = await fetch(`${FINNHUB_URL}${path}?${new URLSearchParams(params)}`, {
    headers: { 'X-Finnhub-Token': apiKey },
    cache: 'no-store',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  })
  if (res.status === 429) throw new FinnhubError('Límite de peticiones de Finnhub alcanzado, intenta en un minuto', 429)
  if (!res.ok) throw new FinnhubError(`Finnhub respondió HTTP ${res.status}`, 502)
  try {
    return await res.json()
  } catch {
    throw new FinnhubError('Finnhub devolvió una respuesta inválida', 502)
  }
}

type Entry<T> = { expires: number; data: T }

// Caché con TTL decidido por el resultado (ttl 0 = no guardar) + deduplicación de peticiones en vuelo
async function memo<T>(
  store: Map<string, Entry<T>>,
  inflight: Map<string, Promise<T>>,
  max: number,
  key: string,
  load: () => Promise<{ data: T; ttl: number }>
): Promise<T> {
  const hit = store.get(key)
  if (hit && hit.expires > Date.now()) return hit.data

  const pending = inflight.get(key)
  if (pending) return pending

  const p = load()
    .then(({ data, ttl }) => {
      if (ttl > 0) {
        store.set(key, { expires: Date.now() + ttl, data })
        while (store.size > max) store.delete(store.keys().next().value as string)
      }
      return data
    })
    .finally(() => inflight.delete(key))

  inflight.set(key, p)
  return p
}

/* ─────────────────────────────────────────────────────────────
   RATIOS
───────────────────────────────────────────────────────────── */

function extractRatios(m: Record<string, any>) {
  const payoutDirect = m.payoutRatioTTM ?? m.payoutRatio ?? m.payoutRatioAnnual ?? null
  let payoutRatio: number | null = typeof payoutDirect === 'number' ? payoutDirect : null
  if (payoutRatio == null && typeof m.dividendPerShareAnnual === 'number' && typeof m.epsTTM === 'number' && m.epsTTM > 0) {
    payoutRatio = (m.dividendPerShareAnnual / m.epsTTM) * 100
  }
  const dividendYield = m.currentDividendYieldTTM ?? m.dividendYieldIndicatedAnnual ?? null

  return {
    pe: typeof m.peTTM === 'number' ? m.peTTM : null,
    ps: typeof m.psTTM === 'number' ? m.psTTM : null,
    payoutRatio,
    dividendYield: typeof dividendYield === 'number' ? dividendYield : null,
  }
}

type Ratios = ReturnType<typeof extractRatios>

const metricStore = new Map<string, Entry<Record<string, any> | null>>()
const metricInflight = new Map<string, Promise<Record<string, any> | null>>()

// Compartida entre el símbolo pedido y los peers: si un peer ya se consultó, no se vuelve a pedir
function fetchMetric(symbol: string, apiKey: string) {
  return memo(metricStore, metricInflight, MAX_METRICS, symbol, async () => {
    const data = await finnhubGet('/stock/metric', { symbol, metric: 'all' }, apiKey)
    const metric = data?.metric && Object.keys(data.metric).length > 0 ? data.metric : null
    return { data: metric, ttl: metric ? TTL_OK_MS : TTL_EMPTY_MS }
  })
}

/* ─────────────────────────────────────────────────────────────
   HISTORIAL PROPIO (10-K)
───────────────────────────────────────────────────────────── */

// Nombres XBRL alternativos — varían de empresa a empresa, se prueban en orden hasta encontrar uno
const CONCEPT_CANDIDATES = {
  eps: ['us-gaap_EarningsPerShareDiluted', 'us-gaap_EarningsPerShareBasicAndDiluted', 'us-gaap_EarningsPerShareBasic'],
  revenue: [
    'us-gaap_RevenueFromContractWithCustomerExcludingAssessedTax',
    'us-gaap_RevenueFromContractWithCustomerIncludingAssessedTax',
    'us-gaap_Revenues',
    'us-gaap_SalesRevenueNet',
  ],
  shares: [
    'us-gaap_WeightedAverageNumberOfDilutedSharesOutstanding',
    'us-gaap_WeightedAverageNumberOfShareOutstandingBasicAndDiluted',
    'us-gaap_WeightedAverageNumberOfSharesOutstandingBasic',
  ],
  dividendPerShare: ['us-gaap_CommonStockDividendsPerShareDeclared', 'us-gaap_CommonStockDividendsPerShareCashPaid'],
  operatingCashFlow: [
    'us-gaap_NetCashProvidedByUsedInOperatingActivities',
    'us-gaap_NetCashProvidedByUsedInOperatingActivitiesContinuingOperations',
  ],
  stockholdersEquity: [
    'us-gaap_StockholdersEquity',
    'us-gaap_StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest',
  ],
  depreciationAmortization: [
    'us-gaap_DepreciationDepletionAndAmortization',
    'us-gaap_DepreciationAmortizationAndAccretionNet',
    'us-gaap_DepreciationAndAmortization',
  ],
  capitalExpenditures: [
    'us-gaap_PaymentsToAcquirePropertyPlantAndEquipment',
    'us-gaap_PaymentsToAcquireProductiveAssets',
    'us-gaap_PaymentsForCapitalImprovements',
  ],
}

// Misma empresa, otra clase de acciones: Finnhub guarda los 10-K recientes bajo el símbolo de la clase que los presenta (GOOG devolvía solo reportes de 2011-2015 vacíos).
const SIMBOLO_10K: Record<string, string> = { GOOG: 'GOOGL' }

const SECTIONS = ['ic', 'bs', 'cf'] as const // income statement, balance sheet, cash flow

// Un índice por reporte (concepto → valor, primera aparición) en vez de recorrer las listas por cada búsqueda.
// Mantiene la misma prioridad de antes: primero el candidato, y dentro de él ic → bs → cf.
function indexReport(report: any): Record<(typeof SECTIONS)[number], Map<string, any>> {
  const idx = { ic: new Map<string, any>(), bs: new Map<string, any>(), cf: new Map<string, any>() }
  for (const section of SECTIONS) {
    const items = report?.[section]
    if (!Array.isArray(items)) continue
    for (const it of items) {
      if (typeof it?.concept === 'string' && !idx[section].has(it.concept)) idx[section].set(it.concept, it.value)
    }
  }
  return idx
}

function findConcept(idx: ReturnType<typeof indexReport>, candidates: string[]): number | null {
  for (const candidate of candidates) {
    for (const section of SECTIONS) {
      const value = idx[section].get(candidate)
      if (typeof value === 'number') return value
    }
  }
  return null
}

// ok=false → falló la petición (no se guarda en caché); ok=true con lista vacía → ETF/extranjero sin 10-K
async function fetchOwnHistory(symbol: string, apiKey: string): Promise<{ rows: any[]; ok: boolean }> {
  try {
    const data = await finnhubGet('/stock/financials-reported', { symbol: SIMBOLO_10K[symbol] ?? symbol, freq: 'annual' }, apiKey)
    const reports: any[] = Array.isArray(data?.data) ? data.data : []

    // Solo 10-K, un reporte por año (el más reciente si hay duplicados/enmiendas), últimos 5 años
    const byYear = new Map<number, any>()
    reports
      .filter((r) => r.form === '10-K' && r.year)
      .forEach((r) => {
        const existing = byYear.get(r.year)
        if (!existing || new Date(r.filedDate) > new Date(existing.filedDate)) byYear.set(r.year, r)
      })

    const lastFive = Array.from(byYear.values())
      .sort((a, b) => b.year - a.year)
      .slice(0, 5)

    const rows = lastFive.map((r) => {
      const idx = indexReport(r.report)
      return {
        year: r.year,
        endDate: r.endDate,
        // Fecha real de presentación ante la SEC — el mercado no "sabe" el número hasta este día,
        // no hasta el cierre del año fiscal (endDate). Se usa para las series diarias de ratios.
        filedDate: r.filedDate ?? null,
        eps: findConcept(idx, CONCEPT_CANDIDATES.eps),
        revenue: findConcept(idx, CONCEPT_CANDIDATES.revenue),
        sharesOutstanding: findConcept(idx, CONCEPT_CANDIDATES.shares),
        dividendPerShare: findConcept(idx, CONCEPT_CANDIDATES.dividendPerShare),
        operatingCashFlow: findConcept(idx, CONCEPT_CANDIDATES.operatingCashFlow),
        stockholdersEquity: findConcept(idx, CONCEPT_CANDIDATES.stockholdersEquity),
        depreciationAmortization: findConcept(idx, CONCEPT_CANDIDATES.depreciationAmortization),
        capitalExpenditures: findConcept(idx, CONCEPT_CANDIDATES.capitalExpenditures),
      }
    })
    return { rows, ok: true }
  } catch {
    return { rows: [], ok: false }
  }
}

/* ─────────────────────────────────────────────────────────────
   HISTORIAL PROPIO DESDE WEBULL (primero) + FINNHUB (lo que falte)
───────────────────────────────────────────────────────────── */

const numero = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null)
const DIAS_PRESENTACION_ESTIMADA = 60 // Webull no trae la fecha de presentación del 10-K: se estima 60 días tras el cierre (plazo de las grandes empresas)

// Llamada DIRECTA a Webull (misma firma que las rutas /api/webull/*). Antes esta ruta se llamaba a sí misma por HTTP y en el servidor esa dirección interna no responde
// (motivo `error_de_red` en ASML), así que el historial caía siempre a Finnhub. motivo: por qué no hay datos (se devuelve en `webull` para diagnosticar).
const aNumero = (v: unknown): number | null => {
  if (v == null || v === '') return null
  const n = typeof v === 'number' ? v : parseFloat(String(v))
  return Number.isFinite(n) ? n : null
}

async function webullFilas(path: string, symbol: string, tipo: 'ANNUAL', token: string): Promise<{ filas: any[] | null; motivo: string }> {
  try {
    const data = await webullGet(path, { symbol, category: 'US_STOCK', type: tipo, count: '10' }, token)
    return Array.isArray(data) && data.length > 0 ? { filas: data, motivo: 'ok' } : { filas: null, motivo: 'sin_datos' }
  } catch (e) {
    return { filas: null, motivo: e instanceof WebullError ? `webull_${e.status}` : 'error_de_red' }
  }
}

/** Últimos 5 años fiscales de Webull; null si Webull no trae estado de resultados. El capital contable y los dividendos se completan con las filas de Finnhub del mismo año. */
async function fetchWebullHistory(symbol: string, finnhubRows: any[]): Promise<{ rows: any[] | null; motivo: string }> {
  if (!webullConfigurado()) return { rows: null, motivo: 'webull_sin_configurar' }
  let token: string
  try {
    const auth = await getWebullAccessToken()
    if (auth.status !== 'NORMAL') return { rows: null, motivo: `token_${auth.status}` }
    token = auth.token
  } catch {
    return { rows: null, motivo: 'token_error' }
  }
  const [ri, rf] = await Promise.all([
    webullFilas('/market-data/fundamentals/income-statements/get', symbol, 'ANNUAL', token),
    webullFilas('/market-data/fundamentals/cash-flows/get', symbol, 'ANNUAL', token),
  ])
  // Mismas columnas que entrega /api/webull/income-statement (crudas de Webull: texto → número)
  const anual: any[] = (ri.filas ?? []).map((e) => ({
    fiscalYear: e.fiscal_year,
    endDate: e.end_date,
    currency: e.currency,
    revenue: aNumero(e.revenue ?? e.total_revenue),
    dilutedAvgShares: aNumero(e.diluted_avg_shares),
    dilutedEps: aNumero(e.diluted_eps_incl_extra ?? e.diluted_eps_excl_extra),
  }))
  // Una fila por año fiscal y en USD (Webull manda ASML en EUR y en USD): el precio es en dólares, mezclar monedas daría ratios falsos.
  const filas = unaFilaPorAnio(
    anual.filter((e) => numero(e?.fiscalYear) !== null && typeof e?.endDate === 'string' && (numero(e?.revenue) !== null || numero(e?.dilutedEps) !== null)),
  )
    .sort((a, b) => b.fiscalYear - a.fiscalYear)
    .slice(0, 5)
  if (filas.length === 0) return { rows: null, motivo: ri.filas === null ? `estado_de_resultados_${ri.motivo}` : 'sin_filas' }
  const tasaAUsd = crearTasaAUsd()
  const cfAnual: any[] = unaFilaPorAnio(
    (rf.filas ?? []).filter((r) => Number(r.fiscal_period) === 0).map((r) => ({
      fiscalYear: r.fiscal_year, currency: r.currency, cfo: aNumero(r.cfo), dna: aNumero(r.dna), capex: aNumero(r.capex),
    })),
  )
  // v145: los años en otra moneda (ZTO/CNY, PBR/BRL) se convierten a USD con el tipo de cambio de la fecha de cierre; sin tasa, el año se omite.
  const rows: any[] = []
  const sinTasa = new Set<string>()
  for (const e of filas) {
    const moneda = monedaDeFila(e)
    const tasa = moneda === MONEDA_PRECIO ? 1 : await tasaAUsd(moneda, String(e.endDate).slice(0, 10))
    if (tasa === null) { sinTasa.add(moneda); continue }
    const convertida = moneda !== MONEDA_PRECIO
    const f = convertida ? undefined : finnhubRows.find((r) => r.year === e.fiscalYear) // Finnhub no se mezcla con montos convertidos
    const cf = cfAnual.find((c) => c?.fiscalYear === e.fiscalYear)
    const tasaCf = cf === undefined ? tasa : monedaDeFila(cf) === moneda ? tasa : monedaDeFila(cf) === MONEDA_PRECIO ? 1 : await tasaAUsd(monedaDeFila(cf), String(e.endDate).slice(0, 10))
    const fin = new Date(String(e.endDate).slice(0, 10) + 'T00:00:00Z')
    fin.setUTCDate(fin.getUTCDate() + DIAS_PRESENTACION_ESTIMADA)
    const cfo = tasaCf === null ? null : aUsd(numero(cf?.cfo), tasaCf)
    const dna = tasaCf === null ? null : aUsd(numero(cf?.dna), tasaCf)
    const capex = tasaCf === null ? null : aUsd(numero(cf?.capex), tasaCf)
    rows.push({
      year: e.fiscalYear,
      endDate: e.endDate,
      filedDate: f?.filedDate ?? (Number.isNaN(fin.getTime()) ? null : fin.toISOString().slice(0, 10)),
      eps: aUsd(numero(e.dilutedEps), tasa) ?? f?.eps ?? null,
      revenue: aUsd(numero(e.revenue), tasa) ?? f?.revenue ?? null,
      sharesOutstanding: numero(e.dilutedAvgShares) ?? f?.sharesOutstanding ?? null,
      dividendPerShare: f?.dividendPerShare ?? null,
      operatingCashFlow: cfo ?? f?.operatingCashFlow ?? null,
      stockholdersEquity: f?.stockholdersEquity ?? null,
      depreciationAmortization: dna ?? f?.depreciationAmortization ?? null,
      capitalExpenditures: capex !== null ? Math.abs(capex) : f?.capitalExpenditures ?? null,
      ...(convertida ? { monedaOriginal: moneda } : {}),
    })
  }
  if (rows.length === 0) return { rows: null, motivo: sinTasa.size > 0 ? `sin_tipo_de_cambio_${[...sinTasa].join('_')}` : 'sin_filas' }
  return { rows, motivo: 'ok' }
}

/* ─────────────────────────────────────────────────────────────
   SECTOR (PEERS)
───────────────────────────────────────────────────────────── */

async function fetchSectorAvg(
  symbol: string,
  apiKey: string
): Promise<{ sectorAvg: Ratios | null; peerCount: number; ok: boolean }> {
  try {
    const peersList = await finnhubGet('/stock/peers', { symbol, grouping: 'sector' }, apiKey)
    const peers: string[] = (Array.isArray(peersList) ? peersList : [])
      .filter((p: any): p is string => typeof p === 'string' && p.toUpperCase() !== symbol)
      .slice(0, MAX_PEERS)

    // En paralelo (antes eran 6 peticiones una tras otra); cada peer reutiliza la caché de métricas
    const settled = await Promise.allSettled(peers.map((p) => fetchMetric(p, apiKey)))

    let ok = true
    const peerRatios: Ratios[] = []
    for (const s of settled) {
      if (s.status === 'rejected') ok = false
      else if (s.value) peerRatios.push(extractRatios(s.value))
    }
    if (peerRatios.length === 0) return { sectorAvg: null, peerCount: 0, ok }

    const avgOf = (key: keyof Ratios) => {
      const vals = peerRatios.map((p) => p[key]).filter((v): v is number => typeof v === 'number')
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : null
    }
    return {
      sectorAvg: { pe: avgOf('pe'), ps: avgOf('ps'), payoutRatio: avgOf('payoutRatio'), dividendYield: avgOf('dividendYield') },
      peerCount: peerRatios.length,
      ok,
    }
  } catch {
    // si falla el sector, seguimos devolviendo al menos los valores propios
    return { sectorAvg: null, peerCount: 0, ok: false }
  }
}

/* ─────────────────────────────────────────────────────────────
   GET
───────────────────────────────────────────────────────────── */

type Result = { status: number; body: any }
const responseStore = new Map<string, Entry<Result>>()
const responseInflight = new Map<string, Promise<Result>>()

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url)
  const symbol = searchParams.get('symbol')?.trim().toUpperCase()

  if (!symbol) {
    return NextResponse.json({ error: 'Falta el parámetro symbol' }, { status: 400 })
  }
  if (!SYMBOL_RE.test(symbol)) {
    return NextResponse.json({ error: 'Símbolo inválido' }, { status: 400 })
  }

  const apiKey = getApiKey()
  if (!apiKey) {
    return NextResponse.json({ error: 'Falta la variable de entorno FINNHUB_API_KEY (o NEXT_PUBLIC_FINNHUB_KEY) en este proyecto' }, { status: 500 })
  }

  // Webull solo con la sesión del dueño (esta ruta no exigía sesión y no debe abrir los datos de Webull a cualquiera).
  const authorization = request.headers.get('authorization')
  const conWebull = authorization !== null && (await isOwnerRequest(request))
  const cacheKey = `${symbol}|${conWebull ? 'w' : 'f'}`
  try {
    const { status, body } = await memo(responseStore, responseInflight, MAX_RESPONSES, cacheKey, async () => {
      const ownMetric = await fetchMetric(symbol, apiKey) // si falla (429, red) se propaga y no se guarda nada
      if (!ownMetric) {
        return { data: { status: 502, body: { error: `Sin datos fundamentales para ${symbol}` } }, ttl: TTL_EMPTY_MS }
      }

      // Solo si el símbolo tiene datos se gastan las llamadas de sector e historial, y van en paralelo
      const [sector, history] = await Promise.all([fetchSectorAvg(symbol, apiKey), fetchOwnHistory(symbol, apiKey)])
      let ownHistory = history.rows
      let webullFallo = false
      let webull = conWebull ? 'ok' : 'sin_sesion_del_dueno'
      if (conWebull && authorization) {
        const w = await fetchWebullHistory(symbol, history.rows)
        if (w.rows !== null) ownHistory = w.rows
        else { webullFallo = true; webull = w.motivo }
      }

      return {
        data: {
          status: 200,
          body: {
            symbol,
            ...extractRatios(ownMetric),
            sectorAvg: sector.sectorAvg,
            peerCount: sector.peerCount,
            ownHistory,
            webull, // 'ok' | 'sin_sesion_del_dueno' | motivo del fallo de Webull (diagnóstico)
          },
        },
        ttl: sector.ok && history.ok && !webullFallo ? TTL_OK_MS : TTL_PARTIAL_MS,
      }
    })

    return NextResponse.json(body, { status })
  } catch (err: any) {
    const status = err instanceof FinnhubError ? err.status : 500
    return NextResponse.json({ error: err?.message ?? String(err) }, { status })
  }
}