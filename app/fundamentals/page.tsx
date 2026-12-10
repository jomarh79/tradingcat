'use client'

import { Suspense, useEffect, useState, Fragment } from 'react'
import { useSearchParams } from 'next/navigation'
import AppShell from '../AppShell'
import { BarChart2 } from 'lucide-react'
import { useIsMobile } from '@/lib/useIsMobile'
import { authedFetch } from "@/lib/authed-fetch";
import { unaFilaPorAnio } from '@/lib/oficina/conexion/moneda-anual'

interface IncomeEntry {
  fiscalYear: number
  fiscalPeriod: number
  endDate: string
  currency: string
  revenue: number | null
  costOfRevenue: number | null
  grossProfit: number | null
  opex: number | null
  sgaExp: number | null
  rndExp: number | null
  opIncome: number | null
  otherNetIncome: number | null
  ebt: number | null
  incomeTax: number | null
  netIncome: number | null
  dilutedAvgShares: number | null
  dilutedEps: number | null
}

interface IncomeApiResponse {
  success: boolean
  symbol?: string
  annual?: IncomeEntry[]
  ttm?: IncomeEntry | null
  forwardEps?: { fiscalYear: number; eps: number; quartersCovered: number } | null
  error?: string
}

interface OwnHistoryEntry {
  year: number
  endDate: string
  depreciationAmortization: number | null
}

interface FundamentalsApiResponse {
  ownHistory?: OwnHistoryEntry[]
  error?: string
}

interface CashFlowEntry {
  fiscalYear: number
  endDate: string
  fcf: number | null
}

interface BalanceEntry {
  fiscalYear: number
  endDate: string
  longTermDebt: number | null
  currentDebt: number | null
}

interface BalanceApiResponse {
  success: boolean
  annual?: BalanceEntry[]
  campos?: string[]
  error?: string
}

interface CashFlowApiResponse {
  success: boolean
  annual?: CashFlowEntry[]
  error?: string
}

// Columna genérica — año real, TTM o forward (estimado)
type Column = { key: string; label: string; entry: IncomeEntry | null; isForward?: boolean }

type RowKey = keyof Omit<IncomeEntry, 'fiscalYear' | 'fiscalPeriod' | 'endDate' | 'currency'> | 'ebitda' | 'fcf' | 'deuda'

interface RowDef {
  label: string
  key: RowKey
  growth?: boolean
  invertGrowth?: boolean // crecer es malo (más acciones = dilución): el color se invierte
  ratioOf?: RowKey
  decimals?: number
  isCurrency?: boolean
}

interface Section {
  title: string
  tint?: boolean // fondo ligeramente distinto para destacar la sección
  rows: RowDef[]
}

const SECTIONS: Section[] = [
  {
    title: 'Ingresos',
    rows: [
      { label: 'Ingresos / Ventas (Revenue)', key: 'revenue', growth: true, isCurrency: true },
      { label: 'Costo de Ventas (Cost of Revenue)', key: 'costOfRevenue', isCurrency: true },
      { label: 'Utilidad Bruta (Gross Profit)', key: 'grossProfit', isCurrency: true },
      { label: 'Margen Bruto (Gross Profit Ratio)', key: 'grossProfit', ratioOf: 'revenue' },
    ],
  },
  {
    title: 'Utilidad Neta',
    rows: [
      { label: 'Utilidad Neta (Net Income)', key: 'netIncome', growth: true, isCurrency: true },
      { label: 'Margen Neto (Net Income Ratio)', key: 'netIncome', ratioOf: 'revenue' },
    ],
  },
  {
    title: 'EPS',
    rows: [
      { label: 'EPS Diluido (Diluted EPS)', key: 'dilutedEps', growth: true, decimals: 2 },
    ],
  },
  {
    title: 'EBITDA',
    rows: [
      { label: 'EBITDA (Ingreso Operativo + D&A)', key: 'ebitda', growth: true, isCurrency: true },
      { label: 'Margen EBITDA (EBITDA Ratio)', key: 'ebitda', ratioOf: 'revenue' },
    ],
  },
  {
    title: 'Flujo de caja',
    rows: [
      { label: 'Flujo de Caja Libre anual (Free Cash Flow)', key: 'fcf', growth: true, isCurrency: true },
      { label: 'Margen FCF (FCF / Ingresos)', key: 'fcf', ratioOf: 'revenue' },
    ],
  },
  {
    title: 'Acciones',
    rows: [
      { label: 'Promedio de Acciones Diluidas (Diluted Shares)', key: 'dilutedAvgShares', growth: true, invertGrowth: true, isCurrency: true },
    ],
  },
  {
    title: 'Deuda',
    rows: [
      { label: 'Deuda total (Total Debt)', key: 'deuda', growth: true, invertGrowth: true, isCurrency: true },
    ],
  },
  {
    title: 'Gastos e Ingresos Operativos',
    rows: [
      { label: 'Gastos SG&A (Ventas y Admin.)', key: 'sgaExp', isCurrency: true },
      { label: 'Gastos I+D (Research & Development)', key: 'rndExp', isCurrency: true },
      { label: 'Gastos Operativos (OpEx)', key: 'opex', isCurrency: true },
      { label: 'Ingreso Operativo (Operating Income)', key: 'opIncome', isCurrency: true },
      { label: 'Margen Operativo (Operating Income Ratio)', key: 'opIncome', ratioOf: 'revenue' },
    ],
  },
  {
    title: 'Resultado Final',
    rows: [
      { label: 'Otros Ingresos Netos (Other Net Income)', key: 'otherNetIncome', isCurrency: true },
      { label: 'Utilidad Antes de Impuestos (EBT)', key: 'ebt', isCurrency: true },
      { label: 'Gasto por Impuestos (Income Tax)', key: 'incomeTax', isCurrency: true },
    ],
  },
]

/* ─────────────────────────────────────────────────────────────
   FORMATO
───────────────────────────────────────────────────────────── */

// Escala con sufijo (K/M/B) y signo delante del símbolo: -$1.20B, no $-1.20B
function scaled(v: number, prefix: string, plainDecimals: number): string {
  const abs = Math.abs(v)
  const sign = v < 0 ? '-' : ''
  if (abs >= 1e9) return `${sign}${prefix}${(abs / 1e9).toFixed(2)}B`
  if (abs >= 1e6) return `${sign}${prefix}${(abs / 1e6).toFixed(2)}M`
  if (abs >= 1e3) return `${sign}${prefix}${(abs / 1e3).toFixed(2)}K`
  return `${sign}${prefix}${abs.toFixed(plainDecimals)}`
}
const fmtCurrency = (v: number | null) => (v == null ? '—' : scaled(v, '$', 2))
const fmtShares = (v: number | null) => (v == null ? '—' : scaled(v, '', 0))
const fmtEps = (v: number | null, decimals: number) =>
  v == null ? '—' : `${v < 0 ? '-' : ''}$${Math.abs(v).toFixed(decimals)}`
const fmtPercent = (v: number | null) => (v == null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`)

/* ─────────────────────────────────────────────────────────────
   D&A (Finnhub) ↔ año de Webull
   Los dos proveedores no siempre numeran igual el año fiscal, así que se cruzan primero por la fecha de
   cierre del ejercicio (±45 días) y, solo si no hay coincidencia, por el número de año.
───────────────────────────────────────────────────────────── */

const dayMs = (d: string) => Date.parse(String(d || '').split('T')[0].split(' ')[0] + 'T00:00:00Z')
const MATCH_WINDOW_MS = 45 * 86400000

type DaIndex = { byDate: { ms: number; da: number }[]; byYear: Map<number, number> }
const EMPTY_DA: DaIndex = { byDate: [], byYear: new Map() }

function buildDaIndex(history: OwnHistoryEntry[] | undefined): DaIndex {
  const byDate: DaIndex['byDate'] = []
  const byYear = new Map<number, number>()
  history?.forEach((h) => {
    if (h.depreciationAmortization == null) return
    byYear.set(h.year, h.depreciationAmortization)
    const ms = dayMs(h.endDate)
    if (!Number.isNaN(ms)) byDate.push({ ms, da: h.depreciationAmortization })
  })
  return { byDate, byYear }
}

// Busca el dato del mismo ejercicio: primero por fecha de cierre (±45 días) y, si no, por año fiscal (sirve para D&A y para FCF)
function findByPeriod(index: DaIndex, entry: IncomeEntry): number | null {
  const target = dayMs(entry.endDate)
  if (!Number.isNaN(target)) {
    let best: { diff: number; da: number } | null = null
    for (const h of index.byDate) {
      const diff = Math.abs(h.ms - target)
      if (diff <= MATCH_WINDOW_MS && (!best || diff < best.diff)) best = { diff, da: h.da }
    }
    if (best) return best.da
  }
  return index.byYear.get(entry.fiscalYear) ?? null
}

// Flujo de caja libre anual (Webull: flujo operativo + capex) con la misma forma de índice que el D&A
function buildFcfIndex(cf: CashFlowApiResponse | null): DaIndex {
  const byDate: DaIndex['byDate'] = []
  const byYear = new Map<number, number>()
  cf?.annual?.forEach((h) => {
    if (h.fcf == null) return
    byYear.set(h.fiscalYear, h.fcf)
    const ms = dayMs(h.endDate)
    if (!Number.isNaN(ms)) byDate.push({ ms, da: h.fcf })
  })
  return { byDate, byYear }
}

// Deuda total anual (Webull, balance): deuda de largo plazo + deuda corriente. Si solo viene una de las dos se usa esa; si no viene ninguna, el año queda vacío (no se supone cero).
function buildDebtIndex(bs: BalanceApiResponse | null): DaIndex {
  const byDate: DaIndex['byDate'] = []
  const byYear = new Map<number, number>()
  bs?.annual?.forEach((h) => {
    if (h.longTermDebt == null && h.currentDebt == null) return
    const total = (h.longTermDebt ?? 0) + (h.currentDebt ?? 0)
    byYear.set(h.fiscalYear, total)
    const ms = dayMs(h.endDate)
    if (!Number.isNaN(ms)) byDate.push({ ms, da: total })
  })
  return { byDate, byYear }
}

/* ─────────────────────────────────────────────────────────────
   GRÁFICA PEQUEÑA (una barra por año; verde = positivo, rojo = negativo)
───────────────────────────────────────────────────────────── */

function Spark({ values, labels, format, onOpen }: { values: (number | null)[]; labels: string[]; format: (v: number) => string; onOpen?: () => void }) {
  const W = 88, H = 28
  const nums = values.filter((v): v is number => v != null && Number.isFinite(v))
  if (nums.length < 2) return <span style={{ color: '#333' }}>—</span>
  const max = Math.max(0, ...nums)
  const min = Math.min(0, ...nums)
  const range = max - min || 1
  const zeroY = (max / range) * H // altura de la línea del cero
  const slot = W / values.length
  const bw = Math.max(2, slot - 2)
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} style={{ display: 'block', margin: '0 auto', cursor: onOpen ? 'zoom-in' : undefined }}
      onClick={onOpen} role={onOpen ? 'button' : undefined} aria-label={onOpen ? 'Ampliar gráfica' : undefined}>
      {values.map((v, i) => {
        if (v == null || !Number.isFinite(v)) return null
        const h = Math.max(1, (Math.abs(v) / range) * H)
        const y = v >= 0 ? zeroY - h : zeroY
        return (
          <rect key={i} x={i * slot + (slot - bw) / 2} y={y} width={bw} height={h} rx={0.5} fill={v >= 0 ? '#22c55e' : '#f43f5e'}>
            <title>{`${labels[i]}: ${format(v)}`}</title>
          </rect>
        )
      })}
    </svg>
  )
}

/* ─────────────────────────────────────────────────────────────
   GRÁFICA AMPLIADA (clic en una gráfica pequeña): mismas barras, con ejes, valor sobre cada barra y detalle al pasar el cursor
───────────────────────────────────────────────────────────── */

interface Ampliada { titulo: string; values: (number | null)[]; labels: string[]; format: (v: number) => string }

function GraficaAmpliada({ g, onClose }: { g: Ampliada; onClose: () => void }) {
  const [hover, setHover] = useState<number | null>(null)
    const isMobile = useIsMobile()
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const W = 920, H = 380, L = 78, R = 16, T = 28, B = 34
  const nums = g.values.filter((v): v is number => v != null && Number.isFinite(v))
  const max = Math.max(0, ...nums)
  const min = Math.min(0, ...nums)
  const range = max - min || 1
  const plotH = H - T - B
  const yOf = (v: number) => T + ((max - v) / range) * plotH
  const zeroY = yOf(0)
  const slot = (W - L - R) / Math.max(1, g.values.length)
  const bw = Math.min(64, Math.max(6, slot * 0.62))
  const ticks = Array.from({ length: 5 }, (_, i) => min + (range * i) / 4)
  // variación contra la barra anterior (solo si ambas existen y la anterior no es cero)
  const cambio = (i: number): number | null => {
    const a = g.values[i], b = g.values[i - 1]
    return i > 0 && a != null && b != null && b !== 0 ? ((a - b) / Math.abs(b)) * 100 : null
  }

  return (
    <div onClick={onClose} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
      <div onClick={(e) => e.stopPropagation()} style={{ background: '#080808', border: '1px solid #1a1a1a', borderRadius: 12, width: '100%', maxWidth: 1000, padding: 16 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
          <div style={{ fontWeight: 900, fontSize: 15, color: '#00bfff' }}>{g.titulo}</div>
          <button onClick={onClose} aria-label="Cerrar" style={{ background: 'none', border: 'none', color: '#888', fontSize: 24, cursor: 'pointer', lineHeight: 1 }}>×</button>
        </div>
          <div style={{ overflowX: 'auto' }}>
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: '100%', minWidth: isMobile ? 640 : undefined, height: 'auto', display: 'block' }}>
          {ticks.map((t, i) => (
            <g key={i}>
              <line x1={L} x2={W - R} y1={yOf(t)} y2={yOf(t)} stroke="#1a1a1a" />
              <text x={L - 8} y={yOf(t) + 4} textAnchor="end" fontSize={11} fill="#777">{g.format(t)}</text>
            </g>
          ))}
          <line x1={L} x2={W - R} y1={zeroY} y2={zeroY} stroke="#444" />
          {g.values.map((v, i) => {
            const cx = L + slot * i + slot / 2
            const activa = hover === i
            return (
                <g key={i} onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} onClick={() => setHover(i)}>
                <rect x={cx - slot / 2} y={T} width={slot} height={plotH} fill={activa ? 'rgba(255,255,255,0.05)' : 'transparent'} />
                {v != null && Number.isFinite(v) && (
                  <>
                    <rect x={cx - bw / 2} y={v >= 0 ? yOf(v) : zeroY} width={bw} height={Math.max(1, Math.abs(yOf(v) - zeroY))} rx={2} fill={v >= 0 ? '#22c55e' : '#f43f5e'} opacity={activa || hover === null ? 1 : 0.55} />
                    <text x={cx} y={v >= 0 ? yOf(v) - 6 : yOf(v) + 14} textAnchor="middle" fontSize={11} fontWeight={activa ? 800 : 600} fill="#ddd">{g.format(v)}</text>
                  </>
                )}
                <text x={cx} y={H - 12} textAnchor="middle" fontSize={11} fill={activa ? '#fff' : '#888'}>{g.labels[i]}</text>
              </g>
            )
          })}
        </svg>
                </div>
        <div style={{ minHeight: 18, marginTop: 6, fontSize: 12, color: '#aaa', textAlign: 'center' }}>
                    {hover !== null && g.values[hover] != null
            ? <>{g.labels[hover]}: <b style={{ color: '#fff' }}>{g.format(g.values[hover] as number)}</b>{cambio(hover) !== null && <> · vs año anterior <b style={{ color: (cambio(hover) as number) >= 0 ? '#22c55e' : '#f43f5e' }}>{fmtPercent(cambio(hover))}</b></>}</>
            : isMobile ? 'Toca una barra para ver el detalle · toca fuera para cerrar' : 'Pasa el cursor sobre una barra para ver el detalle · Esc o clic fuera para cerrar'}
        </div>
      </div>
    </div>
  )
}

/* ─────────────────────────────────────────────────────────────
   PAGE
───────────────────────────────────────────────────────────── */

function FundamentalsPageInner() {
  const searchParams = useSearchParams()
  const ticker = (searchParams.get('ticker') || '').toUpperCase()

  const isMobile = useIsMobile()
  // Columna de nombres más angosta en celular para dejar más espacio a los números
  const labelCell: React.CSSProperties = { ...tdLabelStyle, ...(isMobile ? { minWidth: 104, maxWidth: 112, fontSize: 10, padding: '4px 5px' } : {}) }

  const [incomeData, setIncomeData] = useState<IncomeApiResponse | null>(null)
  const [daIndex, setDaIndex] = useState<DaIndex>(EMPTY_DA)
  const [daLoading, setDaLoading] = useState(false)
  const [fcfIndex, setFcfIndex] = useState<DaIndex>(EMPTY_DA)
  const [cfLoading, setCfLoading] = useState(false)
  const [debtIndex, setDebtIndex] = useState<DaIndex>(EMPTY_DA)
  const [debtInfo, setDebtInfo] = useState<{ cargado: boolean; campos: string[]; error: string | null }>({ cargado: false, campos: [], error: null })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [ampliada, setAmpliada] = useState<Ampliada | null>(null)

  useEffect(() => {
    setIncomeData(null)
    setDaIndex(EMPTY_DA)
    setFcfIndex(EMPTY_DA)
    setDebtIndex(EMPTY_DA)
    setDebtInfo({ cargado: false, campos: [], error: null })
    setError(null)
    if (!ticker) { setLoading(false); setDaLoading(false); setCfLoading(false); return }

    let cancelled = false
    setLoading(true)
    setDaLoading(true)
    setCfLoading(true)

    // El estado de resultados se muestra en cuanto llega; el D&A (más lento) solo completa el EBITDA después
    authedFetch(`/api/webull/income-statement?symbol=${encodeURIComponent(ticker)}`)
      .then((r) => r.json())
      .then((income: IncomeApiResponse) => {
        if (cancelled) return
        if (!income.success) setError(income.error || 'Error desconocido')
        else setIncomeData(income)
      })
      .catch((e) => { if (!cancelled) setError(String(e?.message ?? e)) })
      .finally(() => { if (!cancelled) setLoading(false) })

    fetch(`/api/fundamentals?symbol=${encodeURIComponent(ticker)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((fund: FundamentalsApiResponse | null) => {
        if (!cancelled) setDaIndex(buildDaIndex(fund?.ownHistory))
      })
      .finally(() => { if (!cancelled) setDaLoading(false) })

    // Flujo de caja libre (Webull): llega aparte, igual que el D&A
    authedFetch(`/api/webull/cash-flow?symbol=${encodeURIComponent(ticker)}`)
      .then((r) => (r.ok ? r.json() : null))
      .catch(() => null)
      .then((cf: CashFlowApiResponse | null) => {
        if (!cancelled) setFcfIndex(buildFcfIndex(cf))
      })
      .finally(() => { if (!cancelled) setCfLoading(false) })

    // Deuda (Webull, balance anual): llega aparte
    authedFetch(`/api/webull/balance-sheet?symbol=${encodeURIComponent(ticker)}`)
      .then((r) => r.json().catch(() => null))
      .catch(() => null)
      .then((bs: BalanceApiResponse | null) => {
        if (cancelled) return
        setDebtIndex(buildDebtIndex(bs))
        setDebtInfo({ cargado: true, campos: bs?.campos ?? [], error: bs && !bs.success ? (bs.error ?? 'sin datos') : bs ? null : 'no se pudo leer' })
      })

    return () => { cancelled = true }
  }, [ticker])

  const annual = unaFilaPorAnio(incomeData?.annual || []) // Webull a veces manda el mismo año en dos monedas (ASML): se muestra una sola, en USD
  const last10 = annual.slice(-10)

  const columns: Column[] = [
    ...last10.map((e) => ({ key: String(e.fiscalYear), label: String(e.fiscalYear), entry: e })),
    { key: 'ttm', label: 'TTM', entry: incomeData?.ttm ?? null },
    ...(incomeData?.forwardEps
      ? [{ key: 'fwd', label: `${incomeData.forwardEps.fiscalYear}E`, entry: null, isForward: true }]
      : []),
  ]

  const getValue = (col: Column, key: RowKey): number | null => {
    if (key === 'ebitda') {
      if (col.isForward || !col.entry) return null // sin D&A no hay EBITDA para TTM/forward
      const opIncome = col.entry.opIncome
      const da = col.key === 'ttm' ? null : findByPeriod(daIndex, col.entry)
      if (opIncome == null || da == null) return null
      return opIncome + da
    }
    if (key === 'fcf') {
      if (col.isForward || !col.entry || col.key === 'ttm') return null // el flujo de caja de Webull es anual
      return findByPeriod(fcfIndex, col.entry)
    }
    if (key === 'deuda') {
      if (col.isForward || !col.entry || col.key === 'ttm') return null // el balance de Webull es anual
      return findByPeriod(debtIndex, col.entry)
    }
    if (col.isForward) {
      return key === 'dilutedEps' ? (incomeData?.forwardEps?.eps ?? null) : null
    }
    return col.entry ? (col.entry[key as keyof IncomeEntry] as number | null) : null
  }

  const getGrowth = (colIdx: number, key: RowKey): number | null => {
    if (colIdx === 0) return null
    const curr = getValue(columns[colIdx], key)
    const prev = getValue(columns[colIdx - 1], key)
    if (curr == null || prev == null || prev === 0) return null
    return ((curr - prev) / Math.abs(prev)) * 100
  }

  const formatValue = (row: RowDef, col: Column): string => {
    if (row.ratioOf) {
      const numV = getValue(col, row.key)
      const den = getValue(col, row.ratioOf)
      if (numV == null || den == null || den === 0) return '—'
      return `${((numV / den) * 100).toFixed(2)}%`
    }
    const v = getValue(col, row.key)
    if (row.decimals != null) return fmtEps(v, row.decimals)
    if (row.key === 'dilutedAvgShares') return fmtShares(v)
    if (row.isCurrency) return fmtCurrency(v)
    return v != null ? String(v) : '—'
  }

  // Gráfica pequeña: solo años completos (sin TTM ni estimado)
  const annualCols = columns.filter((c) => !c.isForward && c.key !== 'ttm')
  const rowSeries = (row: RowDef): (number | null)[] =>
    annualCols.map((c) => {
      const v = getValue(c, row.key)
      if (!row.ratioOf) return v
      const den = getValue(c, row.ratioOf)
      return v == null || den == null || den === 0 ? null : (v / den) * 100
    })
  const sparkFormat = (row: RowDef) => (v: number): string =>
    row.ratioOf ? `${v.toFixed(2)}%`
      : row.decimals != null ? fmtEps(v, row.decimals)
      : row.key === 'dilutedAvgShares' ? fmtShares(v)
      : fmtCurrency(v)
  const sparkLabels = annualCols.map((c) => c.label)

  const hasAnyEbitda = columns.some((c) => getValue(c, 'ebitda') != null)
  const hasAnyDebt = columns.some((c) => getValue(c, 'deuda') != null)
  // Bancos y financieras: Webull no trae costo de ventas, utilidad bruta ni ingreso operativo (su estado de resultados es distinto)
  const sinEstructuraIndustrial = annual.length > 0 && annual.every((e) => e.costOfRevenue == null && e.grossProfit == null && e.opIncome == null)
  const currency = last10[last10.length - 1]?.currency
  const nonUsd = currency && currency !== 'USD' ? currency : null

  return (
    <AppShell>
        <div style={{ maxWidth: 1600, margin: isMobile ? '8px auto' : '20px auto', padding: isMobile ? '0 4px' : '0 14px', color: 'white' }}>

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <BarChart2 size={20} color="#00bfff" />
          <h1 style={{ fontSize: 18, fontWeight: 900, margin: 0 }}>
            Fundamentales — {ticker || 'Selecciona un ticker'}
          </h1>
        </div>

        {!ticker && (
          <div style={{ padding: 60, textAlign: 'center', color: '#666' }}>
            Abre esta página desde un ticker de tu watchlist o de tus trades — falta <code>?ticker=</code> en la URL.
          </div>
        )}

        {ticker && loading && (
          <div style={{ padding: 60, textAlign: 'center', color: '#666' }}>Cargando estado de resultados...</div>
        )}

        {ticker && error && (
          <div style={{ padding: 40, textAlign: 'center', color: '#f43f5e', background: '#080808', border: '1px solid #1a1a1a', borderRadius: 12 }}>
            {error}
          </div>
        )}

        {ticker && !loading && !error && incomeData && (
          <>
            <div style={{ overflowX: 'auto', background: '#080808', border: '1px solid #1a1a1a', borderRadius: 12, padding: '10px 8px' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 10.5 }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, textAlign: 'left', position: 'sticky', left: 0, background: '#0a0a0a' }}></th>
                    {columns.map((c) => (
                      <th key={c.key} style={{ ...thStyle, color: c.isForward ? '#00bfff' : '#888' }}>
                        {c.label}{c.isForward ? ' (est.)' : ''}
                      </th>
                    ))}
                    <th style={{ ...thStyle, textAlign: 'center' }}>Tendencia</th>
                  </tr>
                </thead>
                <tbody>
                  {SECTIONS.map((section) => (
                    <Fragment key={section.title}>
                      <tr style={section.tint ? tintRow : undefined}>
                        <td colSpan={columns.length + 2} style={sectionTitleStyle}>
                          {section.title}
                        </td>
                      </tr>
                      {section.rows.map((row) => (
                        <Fragment key={row.label}>
                          <tr style={{ borderTop: '1px solid #151515', ...(section.tint ? tintRow : {}) }}>
                            <td style={{ ...labelCell, position: 'sticky', left: 0, background: section.tint ? tintLabelBg : '#050505' }}>
                              {row.label}
                            </td>
                            {columns.map((c) => (
                              <td key={c.key} style={tdValueStyle}>
                                {(row.key === 'ebitda' && daLoading && !row.ratioOf) || (row.key === 'fcf' && cfLoading && !row.ratioOf) ? '…' : formatValue(row, c)}
                              </td>
                            ))}
                            <td style={sparkTdStyle}>
                              <Spark values={rowSeries(row)} labels={sparkLabels} format={sparkFormat(row)}
                                onOpen={() => setAmpliada({ titulo: `${row.label} · ${ticker}`, values: rowSeries(row), labels: sparkLabels, format: sparkFormat(row) })} />
                            </td>
                          </tr>
                          {row.growth && (
                            <tr style={section.tint ? tintRow : undefined}>
                              <td style={{ ...labelCell, position: 'sticky', left: 0, background: section.tint ? tintLabelBg : '#050505', color: '#555', fontStyle: 'italic' }}>
                                Crecimiento (Growth)
                              </td>
                              {columns.map((c, i) => {
                                const g = getGrowth(i, row.key)
                                const good = g != null && (row.invertGrowth ? g <= 0 : g >= 0)
                                return (
                                  <td key={c.key} style={{ ...tdValueStyle, color: g == null ? '#444' : good ? '#22c55e' : '#f43f5e' }}>
                                    {fmtPercent(g)}
                                  </td>
                                )
                              })}
                              <td style={sparkTdStyle} />
                            </tr>
                          )}
                        </Fragment>
                      ))}
                    </Fragment>
                  ))}
                </tbody>
              </table>
            </div>

            <div style={{ fontSize: 9, color: '#444', marginTop: 12, lineHeight: 1.6 }}>
              Fuente: Webull Fundamentals API (estado de resultados) + Finnhub (D&A para EBITDA).
              {' '}TTM = suma de los últimos 4 trimestres consecutivos reportados (acciones diluidas: promedio del trimestre más reciente, no se suma); si falta un trimestre o un dato, esa celda queda en «—».
              {' '}El crecimiento de TTM se compara contra el último año completo, no contra el mismo periodo del año anterior.
              {' '}En «Promedio de Acciones Diluidas» el crecimiento positivo (más acciones = dilución) se muestra en rojo.
              {incomeData.forwardEps
                ? ` La columna ${incomeData.forwardEps.fiscalYear}E es EPS estimado por analistas (suma de ${incomeData.forwardEps.quartersCovered} trimestre${incomeData.forwardEps.quartersCovered !== 1 ? 's' : ''} aún no reportado${incomeData.forwardEps.quartersCovered !== 1 ? 's' : ''}) — el resto de las filas no tiene estimado disponible para ese año.`
                : ' No hay estimado de EPS disponible hacia adelante para este símbolo.'}
              {' '}EBITDA = Operating Income (Webull) + Depreciación y Amortización (Finnhub, 10-K), cruzados por fecha de cierre del ejercicio — solo disponible para años anuales con reporte 10-K (no TTM ni forward). No se incluye Basic EPS (Webull solo expone Diluted EPS). Flujo de Caja Libre = flujo de caja operativo + capex (Webull, estado de flujo de caja anual; sin TTM ni estimado). Tendencia: una barra por año completo, verde si es positivo y roja si es negativo.
              {!daLoading && !hasAnyEbitda && ' No se encontró D&A para este símbolo — puede ser un ETF u otro caso sin 10-K propio.'}
              {' '}Deuda total = deuda de largo plazo + deuda corriente (Webull, balance anual; sin TTM ni estimado). En «Deuda total» el crecimiento positivo (más deuda) se muestra en rojo.
              {debtInfo.cargado && !hasAnyDebt && ` Webull no trajo deuda para este símbolo${debtInfo.error ? ` (${debtInfo.error})` : ''}${debtInfo.campos.length > 0 ? `; campos recibidos del balance: ${debtInfo.campos.slice(0, 40).join(', ')}` : ''}.`}
              {sinEstructuraIndustrial && ' Este parece un banco o empresa financiera: Webull no reporta costo de ventas, utilidad bruta, gastos operativos ni ingreso operativo para ellas, por eso esas filas (y el EBITDA y el flujo de caja libre, que dependen de ellas) quedan en «—». Sus datos útiles son ingresos, utilidad neta, EPS y acciones.'}
              {nonUsd && ` Los montos están en ${nonUsd}, no en dólares (el símbolo $ se muestra solo por formato).`}
            </div>
          </>
        )}
      </div>
      {ampliada && <GraficaAmpliada g={ampliada} onClose={() => setAmpliada(null)} />}
    </AppShell>
  )
}

export default function FundamentalsPage() {
  return (
    <Suspense fallback={<AppShell><div style={{ padding: 40, color: '#666' }}>Cargando...</div></AppShell>}>
      <FundamentalsPageInner />
    </Suspense>
  )
}

const thStyle: React.CSSProperties = {
  padding: '6px 6px', textAlign: 'right', fontSize: 9.5, fontWeight: 700,
  textTransform: 'uppercase', letterSpacing: 0.5, whiteSpace: 'nowrap', borderBottom: '1px solid #1a1a1a',
}
const sectionTitleStyle: React.CSSProperties = {
  padding: '10px 6px 4px', fontSize: 10, fontWeight: 900, color: '#00bfff',
  textTransform: 'uppercase', letterSpacing: 0.5,
}
const tdLabelStyle: React.CSSProperties = {
  padding: '4px 8px', color: '#aaa', whiteSpace: 'normal', maxWidth: 190, minWidth: 150, lineHeight: 1.25, fontSize: 10.5,
}
// Fondo de las secciones destacadas; la columna fija de nombres necesita un color sólido (sin transparencia) para tapar lo que pasa por debajo al hacer scroll
const tintRow: React.CSSProperties = { background: 'rgba(0,191,255,0.06)' }
const tintLabelBg = '#222222'
const sparkTdStyle: React.CSSProperties = { padding: '2px 6px', textAlign: 'center', verticalAlign: 'middle' }
const tdValueStyle: React.CSSProperties = {
  padding: '4px 6px', textAlign: 'right', color: '#ddd', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums',
}