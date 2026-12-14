'use client'

import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import { supabase } from '@/lib/supabase'
import { useIsMobile } from '@/lib/useIsMobile'
import AppShell from '../AppShell'
import {
  FaPlus, FaTrash, FaSpinner,
  FaSort, FaSortUp, FaSortDown, FaSearch, FaSync,
} from 'react-icons/fa'

import { AlertTriangle, BarChart2, FileText } from 'lucide-react'

import { authedFetch } from "@/lib/authed-fetch";
import BotonAnalizarOficina from './BotonAnalizarOficina'
import BotonComparacionPares from './BotonComparacionPares'
import CompetidoresCeldas from './CompetidoresCeldas'
import PortafoliosEtiquetas from './PortafoliosEtiquetas'
import IconosTicker from '../components/IconosTicker'
import { useIconosCorridas } from '../components/useIconosCorridas'
import { portafoliosDeRol } from '@/lib/portafolios-watchlist'

const posAmount = (v: string) => v.replace(/[^0-9.]/g, '').replace(/^(\d*\.?\d*).*$/, '$1')

// ── Protección de cuota de la API externa (ajusta estos números cuando confirmes tu límite real) ──
// "Actualizar" dispara la IA para TODOS los tickers de golpe (≈1 llamada externa por ticker).
const GLOBAL_UPDATE_COOLDOWN_MIN = 15
// Reanalizar una sola fila — no deja repetir el mismo ticker si se actualizó hace poco.
const TICKER_REFRESH_COOLDOWN_MIN = 3
const GLOBAL_COOLDOWN_KEY = 'watchlist_last_global_trigger'
// Separación mínima entre CUALQUIER disparo individual (agregar ticker o reanalizar fila),
// sin importar si es el mismo ticker u otro — protege el límite de 8 llamadas/minuto de TwelveData,
// ya que cada ticker individual no tiene throttling del lado del servidor.
const SINGLE_TRIGGER_MIN_GAP_SEC = 10

const isStale = (lastUpdated: string | null, minutes = 15) => {
  if (!lastUpdated) return true
  return (Date.now() - new Date(lastUpdated).getTime()) / 60000 > minutes
}

// ── Cat decorators ─────────────────────────────────────────────────────────
const Paw = ({ size = 14, color = '#666', opacity = 1, style: s = {} }: any) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color} style={{ opacity, flexShrink: 0, ...s }}>
    <ellipse cx="6"  cy="5"  rx="2.5" ry="3"/>
    <ellipse cx="11" cy="3"  rx="2.5" ry="3"/>
    <ellipse cx="16" cy="4"  rx="2.5" ry="3"/>
    <ellipse cx="19" cy="9"  rx="2"   ry="2.5"/>
    <path d="M12 22c-5 0-8-3-8-7 0-2.5 1.5-4.5 4-5.5 1-.4 2-.6 4-.6s3 .2 4 .6c2.5 1 4 3 4 5.5 0 4-3 7-8 7z"/>
  </svg>
)

const CatEars = ({ color = '#00bfff', opacity = 0.1, size = 40 }: any) => (
  <svg width={size * 1.5} height={size} viewBox="0 0 60 40" fill={color} style={{ opacity }}>
    <polygon points="0,40 12,0 24,40"/>
    <polygon points="36,40 48,0 60,40"/>
  </svg>
)

const CatTail = ({ color = '#00bfff', opacity = 0.07 }: any) => (
  <svg width={44} height={70} viewBox="0 0 50 80" fill="none" stroke={color} strokeWidth="3" strokeLinecap="round" style={{ opacity }}>
    <path d="M40 80 Q45 50 20 40 Q0 30 10 10 Q20 -5 35 5"/>
  </svg>
)

type SortField =
  | 'ticker'
  | 'price_change'
  | 'current_price'
  | 'buy_target'
  | 'analyst_target'
  | 'sma200_weekly'
  | 'ema200_day'
  | 'rsi'
  | 'notes'

type EditableField = 'buy_target' | 'analyst_target' | 'notes' | 'competidores'

// Datos que lee la Oficina de Inversiones IA (rol, portafolios, competidores y Notas como descripción del negocio)
const ROLES = ['flujo', 'crecimiento', 'mixto'] as const

const SORT_OPTIONS: { key: SortField; label: string }[] = [
  { key: 'buy_target',     label: 'Mi objetivo (distancia)' },
  { key: 'ticker',         label: 'Ticker' },
  { key: 'price_change',   label: 'Var. día %' },
  { key: 'current_price',  label: 'Precio' },
  { key: 'analyst_target', label: 'Analistas' },
  { key: 'rsi',            label: 'RSI' },
  { key: 'notes',          label: 'Notas / negocio' },
]

interface WatchItem {
  id:                 number
  ticker:             string
  buy_target:         number
  analyst_target:     number
  notes:              string
  rol:                string | null
  portafolios:        string[] | null
  competidores:       string | null
  current_price:      number | null
  price_change:       number | null
  price_name:         string | null
  last_updated:       string | null
  rsi:                number | null
  ema20:              number | null
  ema200_day:         number | null
  sma200_weekly:      number | null
  volatility:         number | null
  ai_probability:     number | null
  ai_score:           number | null
  ai_signal:          string | null
  last_ai_alert_date: string | null
  last_alert_date:    string | null
  favorite: boolean | null
}

interface EnrichedItem extends WatchItem {
  distancia: number
  vsAnalyst: number
  inZone:    boolean
  stale:     boolean
}

const rsiColor = (rsi: number | null) => {
  if (rsi === null || rsi === undefined) return '#888'
  if (rsi < 30) return '#22c55e'
  if (rsi > 70) return '#f43f5e'
  return '#aaa'
}

// Trae el precio objetivo consenso de analistas desde Webull (promedio)
async function fetchAnalystTarget(ticker: string): Promise<number | null> {
  try {
    const res = await authedFetch(`/api/webull/analyst-target?symbol=${encodeURIComponent(ticker)}`)
    const data = await res.json()
    return data?.success && data.mean != null ? data.mean : null
  } catch {
    return null
  }
}

// Dispara el análisis IA en tu API de Render (todos los tickers, o uno solo si se pasa).
// Devuelve si el servidor aceptó la petición (antes se ignoraba la respuesta y un error pasaba como éxito).
async function triggerIA(ticker?: string, force = false): Promise<boolean> {
  try {
    const { data: { session } } = await supabase.auth.getSession()
    if (!session) { console.error('trigger-ia: sin sesión'); return false }
    const res = await fetch('/api/trigger-ia', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${session.access_token}`,
      },
      body: JSON.stringify({ ...(ticker ? { ticker } : {}), force }),
    })
    if (!res.ok) console.error('trigger-ia respondió', res.status)
    return res.ok
  } catch (error) {
    console.error('Error al disparar la IA:', error)
    return false
  }
}

// Valor de ordenamiento por columna; null = sin dato (siempre al final)
function sortValue(item: EnrichedItem, field: SortField): number | string | null {
  const cur = item.current_price
  const pctVsPrice = (v: number | null) => (cur && v && v > 0 ? ((v - cur) / cur) * 100 : null)
  switch (field) {
    case 'ticker':         return item.ticker.toLowerCase()
    case 'notes':          return (item.notes || '').toLowerCase() || null
    case 'buy_target':     return cur ? item.distancia : null
    case 'analyst_target': return cur && item.analyst_target > 0 ? item.vsAnalyst : null
    case 'sma200_weekly':  return pctVsPrice(item.sma200_weekly)
    case 'ema200_day':     return pctVsPrice(item.ema200_day)
    case 'rsi':            return item.rsi === null || item.rsi === undefined ? null : Number(item.rsi)
    case 'price_change':   return item.price_change ?? null
    case 'current_price':  return item.current_price ?? null
  }
}

// Dato con etiqueta pequeña encima (tarjetas del celular)
const Metric = ({ label, children, onClick }: { label: string; children: React.ReactNode; onClick?: () => void }) => (
  <div onClick={onClick} style={{ display: 'flex', flexDirection: 'column', gap: 3, minWidth: 0, cursor: onClick ? 'pointer' : 'default' }}>
    <span style={{ fontSize: 9, color: '#666', fontWeight: 700, letterSpacing: 0.5, textTransform: 'uppercase' }}>{label}</span>
    <div>{children}</div>
  </div>
)

export default function WatchlistIAPage() {
  const isMobile = useIsMobile()

  const [list,        setList]        = useState<WatchItem[]>([])
  const [loading,     setLoading]     = useState(false)
  const [loadError,   setLoadError]   = useState('')
  const [addingNew,   setAddingNew]   = useState(false)  // spinner solo para ticker nuevo
  const [refreshingTickers, setRefreshingTickers] = useState<Set<string>>(new Set())
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  // Tickers con posición abierta (tabla trades, status open): pintan en amarillo los competidores que ya tienes
  const [abiertos, setAbiertos] = useState<Set<string>>(new Set())

  const [newTicker,  setNewTicker]  = useState('')
  const [newTarget,  setNewTarget]  = useState('')
  const [newAnalyst, setNewAnalyst] = useState('')
  const [newNotes,   setNewNotes]   = useState('')

  const [sortField, setSortField] = useState<SortField>('buy_target')
  const [sortDir,   setSortDir]   = useState<'desc' | 'asc'>('desc')
  const [filterText,  setFilterText] = useState('')

  const alive = useRef(true)
  const pollTimers = useRef<Set<ReturnType<typeof setInterval>>>(new Set())
  useEffect(() => {
    alive.current = true
    const timers = pollTimers.current
    return () => { alive.current = false; timers.forEach(t => clearInterval(t)); timers.clear() }
  }, [])

  // ── Edición inline unificada — un solo estado para las 3 celdas editables ──
  const [editingCell, setEditingCell] = useState<{ id: number; field: EditableField } | null>(null)
  const [tempValue,   setTempValue]   = useState('')
  const savingRef = useRef(false)

  const startEdit = (id: number, field: EditableField, currentValue: string) => {
    setEditingCell({ id, field })
    setTempValue(currentValue)
  }

  const cancelEdit = () => setEditingCell(null)

  const saveEdit = async () => {
    // Enter + blur disparaban dos guardados seguidos: el candado evita el segundo
    if (!editingCell || savingRef.current) return
    savingRef.current = true
    const { id, field } = editingCell
    const raw = tempValue
    setEditingCell(null)
    try {
      const item = list.find(i => i.id === id)
      let value: string | number
      if (field === 'notes' || field === 'competidores') {
        value = field === 'competidores' ? raw.trim() : raw
      } else {
        const parsed = parseFloat(parseFloat(raw || '0').toFixed(2))
        value = isNaN(parsed) ? 0 : parsed
        // La lista solo muestra objetivos > 0: guardar 0 haría desaparecer el ticker
        if (field === 'buy_target' && value <= 0) { alert('Tu precio objetivo debe ser mayor a 0'); return }
      }
      if (item && (item[field] ?? (typeof value === 'string' ? '' : 0)) === value) return // sin cambios
      const { error } = await supabase.from('watchlist').update({ [field]: value }).eq('id', id)
      if (error) { alert('No se pudo guardar: ' + error.message); return }
      if (alive.current) setList(prev => prev.map(i => i.id === id ? { ...i, [field]: value } : i))
    } finally {
      savingRef.current = false
    }
  }

  // ── Cooldown del botón "Actualizar" (todos los tickers) ──
  const [lastGlobalTrigger, setLastGlobalTrigger] = useState<number | null>(null)
  const [nowTick, setNowTick] = useState(Date.now())

  useEffect(() => {
    try {
      const stored = localStorage.getItem(GLOBAL_COOLDOWN_KEY)
      if (stored) setLastGlobalTrigger(Number(stored))
    } catch {}
  }, [])

  useEffect(() => {
    const t = setInterval(() => setNowTick(Date.now()), 3000)
    return () => clearInterval(t)
  }, [])

  const globalCooldownRemaining = useCallback(() => {
    if (!lastGlobalTrigger) return 0
    const elapsedMin = (nowTick - lastGlobalTrigger) / 60000
    return Math.max(0, GLOBAL_UPDATE_COOLDOWN_MIN - elapsedMin)
  }, [lastGlobalTrigger, nowTick])

  const tickerCooldownRemaining = useCallback((lastUpdated: string | null) => {
    if (!lastUpdated) return 0
    const elapsedMin = (nowTick - new Date(lastUpdated).getTime()) / 60000
    return Math.max(0, TICKER_REFRESH_COOLDOWN_MIN - elapsedMin)
  }, [nowTick])

  // ── Separación mínima entre disparos individuales (agregar / reanalizar fila) ──
  const [lastSingleTrigger, setLastSingleTrigger] = useState<number | null>(null)

  const singleTriggerGapRemaining = useCallback(() => {
    if (!lastSingleTrigger) return 0
    const elapsedSec = (nowTick - lastSingleTrigger) / 1000
    return Math.max(0, SINGLE_TRIGGER_MIN_GAP_SEC - elapsedSec)
  }, [lastSingleTrigger, nowTick])

  // Devuelve null si falla (antes un error devolvía [] y la lista aparecía vacía sin avisar)
  const fetchList = useCallback(async (): Promise<WatchItem[] | null> => {
    const { data, error } = await supabase
      .from('watchlist')
      .select('*')
      .gt('buy_target', 0)
      .order('ai_probability', { ascending: false })

    if (error) {
      console.error(error)
      if (alive.current) setLoadError(error.message)
      return null
    }
    if (alive.current) setLoadError('')
    return (data as WatchItem[]) || []
  }, [])

  const applyList = useCallback((items: WatchItem[] | null) => {
    if (!items || !alive.current) return
    setList(items)
    setLastRefresh(new Date())
  }, [])

  // Si la consulta falla se conserva lo anterior: un error no debe pintar o quitar el amarillo por su cuenta
  const cargarAbiertos = useCallback(async () => {
    const { data, error } = await supabase.from('trades').select('ticker').eq('status', 'open')
    if (error || !data || !alive.current) return
    setAbiertos(new Set(data.map((t: { ticker: string | null }) => (t.ticker ?? '').toUpperCase()).filter(Boolean)))
  }, [])

  const init = useCallback(async () => {
    setLoading(true)
    applyList(await fetchList())
    void cargarAbiertos()
    if (alive.current) setLoading(false)
  }, [fetchList, applyList, cargarAbiertos])

  useEffect(() => {
    init()
    const interval = setInterval(async () => { applyList(await fetchList()); void cargarAbiertos() }, 120000)
    return () => clearInterval(interval)
  }, [init, fetchList, applyList, cargarAbiertos])

  // ── Espera a que un ticker específico tenga datos frescos, refrescando la lista mientras tanto ──
  const pollTicker = useCallback((ticker: string, onDone?: () => void) => {
    let attempts = 0
    const maxAttempts = 10
    const interval = setInterval(async () => {
      const updated = await fetchList()
      attempts++
      if (!alive.current) { clearInterval(interval); pollTimers.current.delete(interval); return }
      if (updated) applyList(updated)
      const found = updated?.find(i => i.ticker === ticker && i.current_price !== null)
      if (found || attempts >= maxAttempts) {
        clearInterval(interval)
        pollTimers.current.delete(interval)
        onDone?.()
      }
    }, 3000)
    pollTimers.current.add(interval)
  }, [fetchList, applyList])

  // ── Botón Actualizar (todos) — dispara IA y sondea varias veces en vez de esperar a ciegas ──
  const handleUpdate = async () => {
    if (globalCooldownRemaining() > 0) return
    setLoading(true)
    const triggeredAt = Date.now()
    setLastGlobalTrigger(triggeredAt)
    try { localStorage.setItem(GLOBAL_COOLDOWN_KEY, String(triggeredAt)) } catch {}
    const ok = await triggerIA(undefined, true)
    if (!ok) {
      // Si el servidor rechazó la petición no se gasta la cuota: se quita el enfriamiento
      alert('No se pudo iniciar el análisis. Intenta de nuevo en un momento.')
      setLastGlobalTrigger(null)
      try { localStorage.removeItem(GLOBAL_COOLDOWN_KEY) } catch {}
      if (alive.current) setLoading(false)
      return
    }
    for (let i = 0; i < 3; i++) {
      await new Promise(r => setTimeout(r, 5000))
      if (!alive.current) return
      applyList(await fetchList())
    }
    if (alive.current) setLoading(false)
  }

  // ── Reanalizar un solo ticker desde la fila ──
  const refreshTicker = async (ticker: string, lastUpdated: string | null) => {
    if (tickerCooldownRemaining(lastUpdated) > 0) return
    if (singleTriggerGapRemaining() > 0) return
    setLastSingleTrigger(Date.now())
    setRefreshingTickers(prev => new Set(prev).add(ticker))
    const stopSpinner = () => {
      if (!alive.current) return
      setRefreshingTickers(prev => {
        const next = new Set(prev)
        next.delete(ticker)
        return next
      })
    }
    fetchAnalystTarget(ticker).then(async (auto) => {
      if (auto) await supabase.from('watchlist').update({ analyst_target: auto }).eq('ticker', ticker)
    }).catch(() => {})
    const ok = await triggerIA(ticker)
    if (!ok) { alert(`No se pudo reanalizar ${ticker}.`); stopSpinner(); return }
    pollTicker(ticker, stopSpinner)
  }

  // ── Agregar ticker — inserta en DB y dispara IA solo para ese ticker ───────
  const agregarEmpresa = async () => {
    const ticker = newTicker.trim().toUpperCase()
    const target = parseFloat(newTarget)
    if (!ticker || !(target > 0)) return alert('Ticker y precio objetivo (mayor a 0) son obligatorios')
    if (list.some(i => i.ticker === ticker)) return alert(`${ticker} ya está en la watchlist`)
    if (singleTriggerGapRemaining() > 0) return alert(`Espera ${Math.ceil(singleTriggerGapRemaining())}s antes de otro análisis individual`)

    let analystTarget = parseFloat(newAnalyst) || 0
    if (!analystTarget) {
      const auto = await fetchAnalystTarget(ticker)
      if (auto) analystTarget = auto
    }

    const { data: newItem, error } = await supabase.from('watchlist').insert({
      ticker,
      buy_target:     parseFloat(target.toFixed(2)),
      analyst_target: analystTarget,
      notes:          newNotes.trim(),
    }).select().single()
    if (error) { alert('Error: ' + error.message); return }

    setNewTicker(''); setNewTarget(''); setNewAnalyst(''); setNewNotes('')

    if (newItem) {
      setList(prev => [newItem, ...prev].sort((a, b) => (b.ai_probability || 0) - (a.ai_probability || 0)))
    }

    setAddingNew(true)
    setLastSingleTrigger(Date.now())
    const ok = await triggerIA(ticker)
    if (!ok) {
      alert(`${ticker} se agregó, pero no se pudo iniciar su análisis. Usa el botón de reanalizar de la fila.`)
      if (alive.current) setAddingNew(false)
      return
    }
    pollTicker(ticker, () => { if (alive.current) setAddingNew(false) })
  }

  // ── Rol y portafolios (los lee la Oficina). Cambio inmediato; si la base falla se regresa al valor anterior ──
  // El rol decide los portafolios (crecimiento = PCP, flujo = PMP, mixto = los dos): se guardan juntos en una sola actualización
  const cambiarRol = async (id: number, rol: string) => {
    const previoItem = list.find(i => i.id === id)
    const previo = previoItem?.rol ?? null
    const previoPortafolios = previoItem?.portafolios ?? null
    const nuevo = rol === '' ? null : rol
    const portafolios: string[] = portafoliosDeRol(nuevo)
    setList(prev => prev.map(i => i.id === id ? { ...i, rol: nuevo, portafolios } : i))
    const { error } = await supabase.from('watchlist').update({ rol: nuevo, portafolios }).eq('id', id)
    if (error) {
      alert('No se pudo guardar el rol: ' + error.message)
      if (alive.current) setList(prev => prev.map(i => i.id === id ? { ...i, rol: previo, portafolios: previoPortafolios } : i))
    }
  }

  // Competidores (hasta 4 tickers, los valida CompetidoresCeldas). Devuelve null si se guardó o el mensaje de error
  const guardarCompetidores = async (id: number, valor: string): Promise<string | null> => {
    const { error } = await supabase.from('watchlist').update({ competidores: valor }).eq('id', id)
    if (error) return 'No se pudo guardar: ' + error.message
    if (alive.current) setList(prev => prev.map(i => i.id === id ? { ...i, competidores: valor } : i))
    return null
  }

  const eliminarEmpresa = async (id: number, ticker: string) => {
    if (!confirm(`¿Quitar ${ticker} de la watchlist?`)) return
    const { error } = await supabase.from('watchlist').delete().eq('id', id)
    if (error) { alert('No se pudo eliminar: ' + error.message); return }
    const quedaOtraFila = list.some(i => i.id !== id && i.ticker.toUpperCase() === ticker.toUpperCase())
    setList(prev => prev.filter(i => i.id !== id))
    // v0.120: al dejar de seguir el ticker se borran sus corridas de la Oficina (el historial crece sin parar), salvo que tenga una posición abierta
    if (quedaOtraFila) return
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) return
      const res = await fetch(`/api/oficina/corridas?ticker=${encodeURIComponent(ticker)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${session.access_token}` } })
      const j = await res.json().catch(() => null) as { ok?: boolean; borrado?: boolean; motivo?: string; corridas?: number; analisis?: number; error?: string } | null
      if (!res.ok || !j?.ok) alert(`${ticker} salió de la watchlist, pero no se pudieron borrar sus corridas de la Oficina: ${j?.error ?? 'error desconocido'}`)
      else if (j.borrado === false && j.motivo === 'posicion_abierta') alert(`${ticker} salió de la watchlist. Sus corridas de la Oficina se conservan porque tiene una posición abierta.`)
    } catch (e) {
      console.error('borrar corridas de la Oficina', e instanceof Error ? e.name : 'error')
    }
  }

  const toggleFavorite = async (id: number, current: boolean | null) => {
    const newValue = !current
    setList(prev => prev.map(i => i.id === id ? { ...i, favorite: newValue } : i))

    const { error } = await supabase
      .from('watchlist')
      .update({ favorite: newValue })
      .eq('id', id)

    if (error) {
      console.error('ERROR FAVORITE:', error)
      setList(prev => prev.map(i => i.id === id ? { ...i, favorite: current } : i))
    }
  }

  const enrichedList = useMemo<EnrichedItem[]>(() =>
    list.map(item => {
      const cur  = item.current_price || 0
      const dist = cur > 0 ? ((item.buy_target - cur) / cur) * 100 : 0
      const vs   = cur > 0 && item.analyst_target > 0 ? ((item.analyst_target - cur) / cur) * 100 : 0
      const zone = cur > 0 && item.buy_target > 0 && Math.abs((cur - item.buy_target) / item.buy_target) <= 0.02
      return { ...item, distancia: dist, vsAnalyst: vs, inZone: zone, stale: isStale(item.last_updated, 5) }
    })
  , [list])

  const handleSort = (field: SortField) => {
    if (sortField === field) setSortDir(d => d === 'asc' ? 'desc' : 'asc')
    else { setSortField(field); setSortDir('desc') }
  }

  const tickersLista = useMemo(() => list.map(i => i.ticker), [list])
  const { iconos, recargar: recargarIconos } = useIconosCorridas(tickersLista, 'watchlist')
  // v173: filtro por icono de la última corrida (verde / amarillo / rojo / ? / sin corrida).
  const [filtroIcono, setFiltroIcono] = useState<'' | 'check_verde' | 'check_amarillo' | 'tacha' | 'interrogacion' | 'sin'>('')

  const displayList = useMemo(() => {
    let filtered = enrichedList
    if (filtroIcono) filtered = filtered.filter(i => (iconos[i.ticker.toUpperCase()]?.icono ?? 'sin') === filtroIcono)
    if (filterText) {
      const q = filterText.toLowerCase()
      filtered = filtered.filter(i =>
        i.ticker.toLowerCase().includes(q) ||
        (i.price_name || '').toLowerCase().includes(q) ||
        (i.notes || '').toLowerCase().includes(q) ||
        (i.competidores || '').toLowerCase().includes(q)
      )
    }
    const dir = sortDir === 'asc' ? 1 : -1
    return [...filtered].sort((a, b) => {
      const av = sortValue(a, sortField)
      const bv = sortValue(b, sortField)
      // Los que no tienen dato quedan siempre al final (antes se mezclaban con valores falsos)
      if (av === null && bv === null) return 0
      if (av === null) return 1
      if (bv === null) return -1
      if (av < bv) return -1 * dir
      if (av > bv) return 1 * dir
      return 0
    })
  }, [enrichedList, filterText, filtroIcono, iconos, sortField, sortDir])

  const SortIcon = ({ field }: { field: SortField }) => {
    if (sortField !== field) return <FaSort style={{ opacity: 0.3, marginLeft: 3 }} />
    return sortDir === 'asc'
      ? <FaSortUp   style={{ color: '#00bfff', marginLeft: 3 }} />
      : <FaSortDown style={{ color: '#00bfff', marginLeft: 3 }} />
  }

  // Icono de la última corrida junto al ticker (se repinta al terminar una corrida desde la fila)

  const enWatchlist  = useMemo(() => new Set(list.map(i => i.ticker.toUpperCase())), [list])
  const staleTickers = enrichedList.filter(i => i.stale).length
  const inZoneCount  = enrichedList.filter(i => i.inZone).length

  // Botón "Actualizar" (igual en escritorio y celular)
  const updateBtn = (
    <button
      onClick={handleUpdate}
      disabled={loading || globalCooldownRemaining() > 0}
      title={globalCooldownRemaining() > 0 ? `Protección de cuota: espera ${Math.ceil(globalCooldownRemaining())} min` : 'Reanalizar todos los tickers'}
      style={{ ...btnStyle, ...(isMobile ? { padding: '10px 14px', fontSize: '0.8rem' } : {}), opacity: globalCooldownRemaining() > 0 ? 0.5 : 1, cursor: globalCooldownRemaining() > 0 ? 'default' : 'pointer' }}>
      <FaSync style={{ animation: loading ? 'spin 1s linear infinite' : 'none' }} />
      {globalCooldownRemaining() > 0 ? `Espera ${Math.ceil(globalCooldownRemaining())} min` : 'Actualizar'}
    </button>
  )

  // Estadísticas de cabecera
  const statSpans = (
    <>
      <span style={{ fontSize: '0.65rem', color: '#666' }}>{list.length} tickers</span>
      <span style={{ fontSize: '0.65rem', color: '#22c55e' }}>{inZoneCount} en zona</span>

      {staleTickers > 0 && (
        <span style={{ fontSize: '0.65rem', color: '#eab308', display: 'flex', alignItems: 'center', gap: 4 }}>
          <AlertTriangle size={10} />
          {staleTickers} dato{staleTickers !== 1 ? 's' : ''} desact.
        </span>
      )}

      {addingNew && (
        <span style={{ fontSize: '0.65rem', color: '#00bfff', display: 'flex', alignItems: 'center', gap: 5 }}>
          <FaSpinner style={{ animation: 'spin 1s linear infinite' }} />
          Analizando nuevo ticker...
        </span>
      )}

      {lastRefresh && (
        <span style={{ fontSize: '0.65rem', color: '#444' }}>
          {lastRefresh.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}
        </span>
      )}
    </>
  )

  // Selector de rol y casillas de portafolio (iguales en escritorio y celular)
  const rolSelect = (item: WatchItem, estilo: React.CSSProperties) => (
    <select value={item.rol ?? ''} onChange={e => cambiarRol(item.id, e.target.value)} aria-label={`Rol de ${item.ticker}`} style={estilo}>
      <option value="">—</option>
      {ROLES.map(r => <option key={r} value={r}>{r}</option>)}
    </select>
  )
  // Portafolios: solo se muestran (verde = considerado, gris = no); los decide el rol
  const portafolioSelect = (item: WatchItem, ancho = false) => (
    <PortafoliosEtiquetas ticker={item.ticker} activos={portafoliosDeRol(item.rol)} ancho={ancho} />
  )

  // ── Tarjeta del celular ──
  const renderCard = (item: EnrichedItem) => {
    const rsiValue = Number(item.rsi)
    const rsiOk    = item.rsi !== null && isFinite(rsiValue) && rsiValue >= 0 && rsiValue <= 100
    const refreshingThis = refreshingTickers.has(item.ticker)
    const cooldownLeft   = tickerCooldownRemaining(item.last_updated)
    const sharedGapLeft  = singleTriggerGapRemaining()
    const canRefresh     = !refreshingThis && cooldownLeft <= 0 && sharedGapLeft <= 0

    const editingTarget   = editingCell?.id === item.id && editingCell.field === 'buy_target'
    const editingAnalyst  = editingCell?.id === item.id && editingCell.field === 'analyst_target'
    const editingNotes    = editingCell?.id === item.id && editingCell.field === 'notes'

    const editInputProps = {
      autoFocus: true,
      onBlur: saveEdit,
      onKeyDown: (e: React.KeyboardEvent) => {
        if (e.key === 'Enter') saveEdit()
        if (e.key === 'Escape') cancelEdit()
      },
    }
    const mobInp: React.CSSProperties = { ...inpStyle, width: '100%', boxSizing: 'border-box', padding: '8px 8px', fontSize: 14, flex: 'unset', minWidth: 0 }

    const pctCell = (target: number | null, color?: string) => {
      if (!target || target <= 0) return <span style={{ color: '#333' }}>—</span>
      const cur = item.current_price
      const pct = cur ? ((target - cur) / cur) * 100 : null
      return (
        <>
          <div style={{ fontSize: 13, fontWeight: 700, color: pct !== null && pct >= 0 ? '#22c55e' : '#f43f5e' }}>
            {pct !== null ? `${pct >= 0 ? '+' : ''}${pct.toFixed(2)}%` : '—'}
          </div>
          <div style={{ fontSize: 11, marginTop: 1, color: color || '#aaa' }}>${Number(target).toFixed(2)}</div>
        </>
      )
    }

    const actionBase: React.CSSProperties = {
      flex: 1, minHeight: 42, borderRadius: 8, border: '1px solid #1a1a1a', background: '#0a0a0a',
      display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', textDecoration: 'none',
    }

    return (
      <div key={item.id} style={{
        background: item.favorite ? 'rgba(234,179,8,0.10)' : item.inZone ? 'rgba(34,197,94,0.06)' : '#080808',
        border: `1px solid ${item.inZone ? 'rgba(34,197,94,0.3)' : '#1a1a1a'}`,
        borderRadius: 12, padding: '10px 12px',
      }}>
        {/* Ticker, precio, variación, estrella */}
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 10 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0 }}>
            <a href={`https://es.tradingview.com/chart/?symbol=${item.ticker}`} target="_blank" rel="noopener noreferrer"
              style={{ fontWeight: 900, color: item.inZone ? '#22c55e' : '#00bfff', fontSize: 18, textDecoration: 'none' }}>
              {item.ticker}
            </a>
            <IconosTicker ticker={item.ticker} corrida={iconos[item.ticker.toUpperCase()]} conDetalle conRendimiento />
            {item.price_change !== null && item.price_change !== undefined && (
              <span style={{
                color: item.price_change >= 0 ? '#22c55e' : '#f43f5e', fontWeight: 600, fontSize: 12,
                background: item.price_change >= 0 ? 'rgba(34,197,94,0.08)' : 'rgba(244,63,94,0.08)',
                padding: '2px 6px', borderRadius: 3,
              }}>
                {item.price_change >= 0 ? '+' : ''}{item.price_change.toFixed(2)}%
              </span>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontWeight: 700, fontSize: 16 }}>
              {item.current_price ? `$${item.current_price.toFixed(2)}` : <span style={{ color: '#333' }}>—</span>}
            </span>
            <button onClick={() => toggleFavorite(item.id, item.favorite)} aria-label="Seleccionar"
              style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 6, color: item.favorite ? '#ffd700' : '#444', fontSize: 20, lineHeight: 1 }}>
              ★
            </button>
          </div>
        </div>

        {/* Datos (toca Mi objetivo, Analistas, Competidores o Notas para editar) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 10 }}>
          <Metric label="Mi objetivo ✎" onClick={editingTarget ? undefined : () => startEdit(item.id, 'buy_target', item.buy_target.toString())}>
            {editingTarget
              ? <input type="number" inputMode="decimal" min="0" step="0.01" value={tempValue}
                  onChange={e => setTempValue(e.target.value)} {...editInputProps} style={mobInp} />
              : pctCell(item.buy_target, '#ffd700')}
          </Metric>
          <Metric label="Analistas ✎" onClick={editingAnalyst ? undefined : () => startEdit(item.id, 'analyst_target', item.analyst_target ? item.analyst_target.toString() : '')}>
            {editingAnalyst
              ? <input type="number" inputMode="decimal" min="0" step="0.01" value={tempValue}
                  onChange={e => setTempValue(e.target.value)} {...editInputProps} style={mobInp} />
              : pctCell(item.analyst_target > 0 ? item.analyst_target : null)}
          </Metric>
          <Metric label="RSI">
            {rsiOk
              ? <span style={{ color: rsiColor(rsiValue), fontWeight: 700, fontSize: 14 }}>{rsiValue.toFixed(1)}</span>
              : <span style={{ color: '#333' }}>—</span>}
          </Metric>
        </div>

        {/* Rol y portafolios (los lee la Oficina) */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 10, marginBottom: 10 }}>
          <Metric label="Rol">{rolSelect(item, { ...mobInp, padding: '8px 6px' })}</Metric>
          <Metric label="Portafolio">{portafolioSelect(item, true)}</Metric>
        </div>

        {/* Competidores */}
        <div style={{ marginBottom: 10 }}>
          <Metric label="Competidores (hasta 4) ✎">
            <CompetidoresCeldas ticker={item.ticker} valor={item.competidores} enWatchlist={enWatchlist} enAbiertos={abiertos}
              onGuardar={v => guardarCompetidores(item.id, v)} ancho />
          </Metric>
        </div>

        {/* Notas / negocio */}
        <div style={{ marginBottom: 10 }}>
          <Metric label="Notas / negocio ✎" onClick={editingNotes ? undefined : () => startEdit(item.id, 'notes', item.notes || '')}>
            {editingNotes
              ? <input type="text" value={tempValue} onChange={e => setTempValue(e.target.value)} {...editInputProps} style={mobInp} />
              : item.notes
                ? <span style={{ color: '#999', fontSize: 12, wordBreak: 'break-word' }}>{item.notes}</span>
                : <span style={{ color: '#333' }}>—</span>}
          </Metric>
        </div>

        {/* Acciones */}
        <div style={{ display: 'flex', gap: 8, paddingTop: 10, borderTop: '1px solid #151515' }}>
          <a href={`/chart?ticker=${item.ticker}`} target="_blank" rel="noopener noreferrer" aria-label="Ver gráfico"
            style={{ ...actionBase, color: '#00bfff' }}>
            <BarChart2 size={18} />
          </a>
          <a href={`/fundamentals?ticker=${item.ticker}`} target="_blank" rel="noopener noreferrer" aria-label="Ver fundamentales"
            style={{ ...actionBase, color: '#00bfff' }}>
            <FileText size={18} />
          </a>
          <BotonAnalizarOficina ticker={item.ticker} portafolios={portafoliosDeRol(item.rol)} competidores={item.competidores} onCorrida={recargarIconos} grande />
          <BotonComparacionPares ticker={item.ticker} competidores={item.competidores} grande />
          <button onClick={() => refreshTicker(item.ticker, item.last_updated)} disabled={!canRefresh} aria-label="Reanalizar"
            title={
              refreshingThis ? 'Analizando...' :
              cooldownLeft > 0 ? `Espera ${Math.ceil(cooldownLeft)} min` :
              sharedGapLeft > 0 ? `Espera ${Math.ceil(sharedGapLeft)}s` : 'Reanalizar este ticker'
            }
            style={{ ...actionBase, cursor: canRefresh ? 'pointer' : 'default', color: refreshingThis ? '#00bfff' : canRefresh ? '#22c55e' : '#333' }}>
            <FaSync size={15} style={{ animation: refreshingThis ? 'spin 1s linear infinite' : 'none' }} />
          </button>
          <button onClick={() => eliminarEmpresa(item.id, item.ticker)} aria-label="Eliminar"
            style={{ ...actionBase, color: '#777' }}>
            <FaTrash size={14} />
          </button>
        </div>
      </div>
    )
  }

  return (
    <AppShell>
      <div style={{ padding: isMobile ? '12px 2px' : '22px 28px', color: 'white', maxWidth: 1500, margin: '0 auto', position: 'relative' }}>

        {!isMobile && (
          <>
            <div style={{ position: 'absolute', top: -2, right: 55, pointerEvents: 'none' }}>
              <CatEars color="#ffd700" opacity={0.12} size={42} />
            </div>
            <div style={{ position: 'absolute', right: -6, top: '40%', pointerEvents: 'none' }}>
              <CatTail color="#ffd700" opacity={0.08} />
            </div>
          </>
        )}

        {/* ── HEADER ── */}
        {isMobile ? (
          <div style={{ marginBottom: 14, display: 'flex', flexDirection: 'column', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <Paw size={18} color="#ffd700" opacity={0.6} />
                <h1 style={{ fontSize: 19, fontWeight: 900, margin: 0 }}>Seguimientos</h1>
              </div>
              {updateBtn}
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>{statSpans}</div>
          </div>
        ) : (
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
            <div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
                <Paw size={20} color="#ffd700" opacity={0.6} />
                <Paw size={14} color="#ffd700" opacity={0.35} />
                <Paw size={9}  color="#ffd700" opacity={0.18} />
                <h1 style={{ fontSize: 20, fontWeight: 900, margin: 0 }}>Seguimientos</h1>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              {statSpans}
              {updateBtn}
            </div>
          </div>
        )}

        {loadError && (
          <div style={{ marginBottom: 14, padding: '10px 14px', borderRadius: 10, fontSize: 12, background: 'rgba(244,63,94,0.06)', border: '1px solid rgba(244,63,94,0.25)', color: '#f43f5e' }}>
            No se pudo actualizar la lista ({loadError}). Se muestran los últimos datos cargados.
          </div>
        )}

        {/* ── FORMULARIO ── */}
        <div style={isMobile
          ? { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, background: '#0a0a0a', padding: 10, borderRadius: 10, marginBottom: 14, border: '1px solid #1a1a1a' }
          : { display: 'flex', gap: 8, background: '#0a0a0a', padding: 12, borderRadius: 10, marginBottom: 16, border: '1px solid #1a1a1a', flexWrap: 'wrap' }}>
          <input style={isMobile ? mobileInp : inpStyle} placeholder="TICKER" value={newTicker}
            onChange={e => setNewTicker(e.target.value.toUpperCase().replace(/\s/g, ''))}
            onKeyDown={e => e.key === 'Enter' && agregarEmpresa()} />
          <input style={isMobile ? mobileInp : inpStyle} type="number" inputMode="decimal" min="0" placeholder="Mi objetivo" value={newTarget}
            onChange={e => setNewTarget(posAmount(e.target.value))} />
          <input style={isMobile ? mobileInp : inpStyle} type="number" inputMode="decimal" min="0" placeholder="Analistas (opc.)" value={newAnalyst}
            onChange={e => setNewAnalyst(posAmount(e.target.value))} />
          <input style={isMobile ? mobileInp : { ...inpStyle, flex: 2, minWidth: 160 }} placeholder="Notas / negocio (opc.)" value={newNotes}
            onChange={e => setNewNotes(e.target.value)} />
          <button onClick={agregarEmpresa} disabled={addingNew}
            style={isMobile ? { ...btnStyle, gridColumn: '1 / -1', justifyContent: 'center', padding: '12px 14px', fontSize: '0.9rem' } : btnStyle}>
            {addingNew ? <FaSpinner style={{ animation: 'spin 1s linear infinite' }} /> : <FaPlus />}
            {addingNew ? 'Analizando...' : 'Agregar'}
          </button>
        </div>

        {/* ── FILTRO ── */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, ...(isMobile ? { width: '100%' } : {}) }}>
            <FaSearch style={{ color: '#666', fontSize: 12 }} />
            <input style={isMobile ? { ...mobileInp, flex: 1 } : { ...inpStyle, width: 220, fontSize: '0.8rem' }} placeholder="Filtrar ticker, nombre, nota o competidor..."
              value={filterText} onChange={e => setFilterText(e.target.value)} />
            <select value={filtroIcono} onChange={e => setFiltroIcono(e.target.value as typeof filtroIcono)} aria-label="Filtrar por última corrida de la Oficina"
              style={{ background: '#0a0a0a', color: '#ccc', border: '1px solid #222', borderRadius: 6, padding: isMobile ? '8px 6px' : '5px 6px', fontSize: isMobile ? '0.8rem' : '0.75rem' }}>
              <option value="">Todas las corridas</option>
              <option value="check_verde">✔ Comprar</option>
              <option value="check_amarillo">✔ Esperar / vigilar</option>
              <option value="tacha">✗ No comprar / bloqueado</option>
              <option value="interrogacion">? No evaluable</option>
              <option value="sin">Sin corrida</option>
            </select>
            {(filterText || filtroIcono) && <span style={{ fontSize: 10, color: '#666' }}>{displayList.length} resultado(s)</span>}
          </div>
          {!isMobile && (
            <div style={{ fontSize: 9, color: '#555', display: 'flex', gap: 16 }}>
              <span>
                <span style={{ display: 'inline-block', width: 8, height: 8, background: 'rgba(34,197,94,0.3)', borderRadius: 1, marginRight: 4 }} />
                ±2% de tu objetivo
              </span>
              <span>Dist (+) = falta bajar · (−) = ya pasó</span>
            </div>
          )}
        </div>

        {isMobile ? (
          <>
            {/* ── ORDENAR ── */}
            <div style={{ display: 'flex', gap: 8, marginBottom: 6 }}>
              <select value={sortField} onChange={e => setSortField(e.target.value as SortField)} aria-label="Ordenar por"
                style={{ ...mobileInp, flex: 1 }}>
                {SORT_OPTIONS.map(o => <option key={o.key} value={o.key}>Ordenar: {o.label}</option>)}
              </select>
              <button onClick={() => setSortDir(d => d === 'asc' ? 'desc' : 'asc')}
                style={{ padding: '10px 14px', borderRadius: 8, border: '1px solid #1a1a1a', background: '#0a0a0a', color: '#00bfff', fontSize: 13, fontWeight: 700, cursor: 'pointer' }}>
                {sortDir === 'asc' ? '↑ Asc' : '↓ Desc'}
              </button>
            </div>
            <div style={{ fontSize: 9, color: '#555', marginBottom: 10 }}>
              Verde = ±2% de tu objetivo · Dist (+) = falta bajar · (−) = ya pasó · toca Mi objetivo, Analistas, Competidores o Notas para editar
            </div>

            {/* ── TARJETAS ── */}
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {displayList.length === 0 && (
                <div style={{ padding: 36, textAlign: 'center', color: '#555', background: '#0a0a0a', borderRadius: 12, border: '1px solid #1a1a1a' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                    <Paw size={28} color="#333" opacity={0.5} />
                    No hay activos. Agrega uno arriba.
                  </div>
                </div>
              )}
              {displayList.map(renderCard)}
            </div>
          </>
        ) : (
        /* ── TABLA ── */
        <div style={{ overflowX: 'auto', background: '#050505', borderRadius: 12, border: '1px solid #1a1a1a' }}>
          <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1250 }}>
            <thead>
              <tr style={{ background: '#0a0a0a' }}>
                {([
                  ['ticker',        'Ticker'],
                  ['price_change',  'Var. día %'],
                  ['current_price', 'Precio'],
                  ['buy_target',    'Mi objetivo'],
                  ['analyst_target','Analistas'],
                  ['rsi',           'RSI'],
                  [null,            'Rol'],
                  [null,            'Portafolio'],
                  [null,            'Competidores'],
                  ['notes',         'Notas / negocio'],
                  [null,            'Acciones'],
                ] as [string | null, string][]).map(([field, label], idx) => (
                  <th key={idx}
                    style={{ ...thStyle, cursor: field ? 'pointer' : 'default' }}
                    onClick={field ? () => handleSort(field as SortField) : undefined}>
                    <span style={{ display: 'inline-flex', alignItems: 'center' }}>
                      {label}
                      {field && <SortIcon field={field as SortField} />}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {displayList.length === 0 && (
                <tr><td colSpan={11} style={{ padding: 40, textAlign: 'center', color: '#555' }}>
                  <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                    <Paw size={28} color="#333" opacity={0.5} />
                    No hay activos. Agrega uno arriba.
                  </div>
                </td></tr>
              )}
              {displayList.map(item => {
                const rsiValue = Number(item.rsi)
                const rsiOk    = item.rsi !== null && isFinite(rsiValue) && rsiValue >= 0 && rsiValue <= 100
                const refreshingThis = refreshingTickers.has(item.ticker)
                const cooldownLeft   = tickerCooldownRemaining(item.last_updated)
                const sharedGapLeft  = singleTriggerGapRemaining()
                const canRefresh     = !refreshingThis && cooldownLeft <= 0 && sharedGapLeft <= 0

                const editingTarget   = editingCell?.id === item.id && editingCell.field === 'buy_target'
                const editingAnalyst  = editingCell?.id === item.id && editingCell.field === 'analyst_target'
                const editingNotes    = editingCell?.id === item.id && editingCell.field === 'notes'

                const editInputProps = {
                  autoFocus: true,
                  onBlur: saveEdit,
                  onKeyDown: (e: React.KeyboardEvent) => {
                    if (e.key === 'Enter') saveEdit()
                    if (e.key === 'Escape') cancelEdit()
                  },
                }

                return (
                  <tr key={item.id} style={{
                    borderBottom: '1px solid #0c0c0c',
                    background: item.favorite
                      ? 'rgba(234,179,8,0.12)'
                      : item.inZone
                        ? 'rgba(34,197,94,0.05)'
                        : 'transparent',
                  }}>

                    {/* Ticker */}
                    <td style={{ ...tdStyle, textAlign: 'left', paddingLeft: 14 }}>
                      <a
                        href={`https://es.tradingview.com/chart/?symbol=${item.ticker}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          fontWeight: 700,
                          color: item.inZone ? '#22c55e' : '#00bfff',
                          fontSize: 14,
                          textDecoration: 'none',
                        }}
                      >
                        {item.ticker}
                      </a>
                      <IconosTicker ticker={item.ticker} corrida={iconos[item.ticker.toUpperCase()]} conDetalle conRendimiento />
                    </td>

                    {/* Var. día en % */}
                    <td style={tdStyle}>
                      {item.price_change !== null && item.price_change !== undefined
                        ? <span style={{
                            color: item.price_change >= 0 ? '#22c55e' : '#f43f5e',
                            fontWeight: 600, fontSize: 12,
                            background: item.price_change >= 0 ? 'rgba(34,197,94,0.08)' : 'rgba(244,63,94,0.08)',
                            padding: '2px 6px', borderRadius: 3,
                          }}>
                            {item.price_change >= 0 ? '+' : ''}{item.price_change.toFixed(2)}%
                          </span>
                        : <span style={{ color: '#333' }}>—</span>}
                    </td>

                    {/* Precio */}
                    <td style={{ ...tdStyle, fontWeight: 600, fontSize: 13 }}>
                      {item.current_price ? `$${item.current_price.toFixed(2)}` : <span style={{ color: '#333' }}>—</span>}
                    </td>

                    {/* Mi objetivo — % arriba / precio editable abajo, directo en la celda */}
                    <td style={{ ...tdStyle, fontWeight: 700 }}>
                      {editingTarget ? (
                        <input type="number" min="0" step="0.01" value={tempValue}
                          onChange={e => setTempValue(e.target.value)}
                          {...editInputProps}
                          style={{ ...inpStyle, width: 80, padding: '4px 6px', fontSize: '0.8rem', flex: 'unset', minWidth: 'unset' }} />
                      ) : (
                        <div onClick={() => startEdit(item.id, 'buy_target', item.buy_target.toString())} style={{ cursor: 'pointer' }} title="Clic para editar">
                          <div style={{ fontSize: 12, color: item.distancia >= 0 ? '#22c55e' : '#f43f5e', fontWeight: 700 }}>
                            {item.current_price ? `${item.distancia >= 0 ? '+' : ''}${item.distancia.toFixed(2)}%` : '—'}
                          </div>
                          <div style={{ fontSize: 10, marginTop: 2, color: '#ffd700' }}>${item.buy_target.toFixed(2)}</div>
                        </div>
                      )}
                    </td>

                    {/* Analistas — % arriba / precio editable abajo, directo en la celda */}
                    <td style={{ ...tdStyle, fontSize: 10 }}>
                      {editingAnalyst ? (
                        <input type="number" min="0" step="0.01" value={tempValue}
                          onChange={e => setTempValue(e.target.value)}
                          {...editInputProps}
                          style={{ ...inpStyle, width: 80, padding: '4px 6px', fontSize: '0.8rem', flex: 'unset', minWidth: 'unset' }} />
                      ) : (
                        <div onClick={() => startEdit(item.id, 'analyst_target', item.analyst_target ? item.analyst_target.toString() : '')} style={{ cursor: 'pointer' }} title="Clic para editar">
                          {item.analyst_target > 0 ? (
                            <>
                              <div style={{ color: item.vsAnalyst >= 0 ? '#22c55e' : '#f43f5e', fontWeight: 700, fontSize: 12 }}>
                                {item.current_price ? `${item.vsAnalyst >= 0 ? '+' : ''}${item.vsAnalyst.toFixed(2)}%` : '—'}
                              </div>
                              <div style={{ color: '#aaa', fontWeight: 600, marginTop: 2 }}>
                                ${Number(item.analyst_target).toFixed(2)}
                              </div>
                            </>
                          ) : <span style={{ color: '#333' }}>—</span>}
                        </div>
                      )}
                    </td>

                    {/* RSI */}
                    <td style={{ ...tdStyle, fontWeight: 700, fontSize: 13 }}>
                      {rsiOk
                        ? <span style={{ color: rsiColor(rsiValue) }}>{rsiValue.toFixed(1)}</span>
                        : <span style={{ color: '#333' }}>—</span>}
                    </td>

                    {/* Rol */}
                    <td style={tdStyle}>{rolSelect(item, { ...inpStyle, width: 105, padding: '4px 6px', fontSize: '0.75rem', flex: 'unset', minWidth: 'unset' })}</td>

                    {/* Portafolios */}
                    <td style={tdStyle}>{portafolioSelect(item)}</td>

                    {/* Competidores — editable directo en la celda */}
                    <td style={{ ...tdStyle, textAlign: 'left', maxWidth: 190 }}>
                      <CompetidoresCeldas ticker={item.ticker} valor={item.competidores} enWatchlist={enWatchlist} enAbiertos={abiertos}
                        onGuardar={v => guardarCompetidores(item.id, v)} />
                    </td>

                    {/* Notas / negocio — editable directo en la celda */}
                    <td style={{ ...tdStyle, textAlign: 'left', maxWidth: 180 }}>
                      {editingNotes ? (
                        <input type="text" value={tempValue}
                          onChange={e => setTempValue(e.target.value)}
                          {...editInputProps}
                          style={{ ...inpStyle, width: 160, padding: '4px 6px', fontSize: '0.8rem', flex: 'unset', minWidth: 'unset' }} />
                      ) : (
                        <span onClick={() => startEdit(item.id, 'notes', item.notes || '')} style={{ cursor: 'pointer' }} title="Clic para editar">
                          {item.notes
                            ? <span style={{ color: '#888', fontSize: 11 }} title={item.notes}>
                                {item.notes.length > 30 ? item.notes.slice(0, 30) + '…' : item.notes}
                              </span>
                            : <span style={{ color: '#333' }}>—</span>}
                        </span>
                      )}
                    </td>

                    {/* Gráfico + Fundamentales + Reanalizar + Estrella + Eliminar */}
                    <td style={tdStyle}>
                      <div style={{ display: 'flex', gap: 8, justifyContent: 'center', alignItems: 'center' }}>
                        <a
                          href={`/chart?ticker=${item.ticker}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Ver gráfico"
                          style={{ color: '#333', padding: 4, display: 'flex', transition: 'color 0.2s' }}
                          onMouseEnter={e => (e.currentTarget.style.color = '#00bfff')}
                          onMouseLeave={e => (e.currentTarget.style.color = '#333')}>
                          <BarChart2 size={14} />
                        </a>
                        <a
                          href={`/fundamentals?ticker=${item.ticker}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          title="Ver fundamentales"
                          style={{ color: '#333', padding: 4, display: 'flex', transition: 'color 0.2s' }}
                          onMouseEnter={e => (e.currentTarget.style.color = '#00bfff')}
                          onMouseLeave={e => (e.currentTarget.style.color = '#333')}>
                          <FileText size={14} />
                        </a>
                        <BotonAnalizarOficina ticker={item.ticker} portafolios={portafoliosDeRol(item.rol)} competidores={item.competidores} onCorrida={recargarIconos} />
                        <BotonComparacionPares ticker={item.ticker} competidores={item.competidores} />
                        <button
                          onClick={() => refreshTicker(item.ticker, item.last_updated)}
                          disabled={!canRefresh}
                          title={
                            refreshingThis ? 'Analizando...' :
                            cooldownLeft > 0 ? `Protección de cuota: espera ${Math.ceil(cooldownLeft)} min` :
                            sharedGapLeft > 0 ? `Espera ${Math.ceil(sharedGapLeft)}s (límite de ráfaga)` :
                            'Reanalizar este ticker'
                          }
                          style={{ background: 'none', border: 'none', cursor: canRefresh ? 'pointer' : 'default', padding: 4,
                            color: refreshingThis ? '#00bfff' : canRefresh ? '#22c55e' : '#333', fontSize: 12, transition: 'color 0.2s' }}
                          onMouseEnter={e => { if (canRefresh) e.currentTarget.style.color = '#00bfff' }}
                          onMouseLeave={e => { if (canRefresh) e.currentTarget.style.color = '#22c55e' }}>
                          <FaSync style={{ animation: refreshingThis ? 'spin 1s linear infinite' : 'none' }} />
                        </button>
                        <button
                          onClick={() => toggleFavorite(item.id, item.favorite)}
                          title="Seleccionar"
                          style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 4,
                            color: item.favorite ? '#ffd700' : '#333', fontSize: 16, transition: 'color 0.2s' }}
                          onMouseEnter={e => (e.currentTarget.style.color = '#ffd700')}
                          onMouseLeave={e => (e.currentTarget.style.color = item.favorite ? '#ffd700' : '#333')}>
                          ★
                        </button>
                        <button onClick={() => eliminarEmpresa(item.id, item.ticker)}
                          title="Eliminar"
                          style={{ background: 'none', border: 'none', cursor: 'pointer', color: '#333', padding: 4, transition: 'color 0.2s' }}
                          onMouseEnter={e => (e.currentTarget.style.color = '#f43f5e')}
                          onMouseLeave={e => (e.currentTarget.style.color = '#333')}>
                          <FaTrash style={{ fontSize: 11 }} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        )}

        <div style={{ marginTop: 10, fontSize: 9, color: '#333', textAlign: 'right', display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 6 }}>
          <Paw size={9} color="#333" opacity={0.5} />
          Análisis IA actualizado por cron en Supabase · botón Actualizar o el ícono de reanalizar fuerzan la ejecución
        </div>

      </div>

      <style>{`
        @keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }
        .animate-spin { animation: spin 1s linear infinite; }
        tbody tr:hover td { background: rgba(255,255,255,0.01) !important; }
      `}</style>
    </AppShell>
  )
}

const thStyle: React.CSSProperties = { padding: '10px 12px', textAlign: 'center', color: '#888', fontSize: '0.6rem', textTransform: 'uppercase', letterSpacing: '0.07em', userSelect: 'none', whiteSpace: 'nowrap' }
const tdStyle: React.CSSProperties = { padding: '8px 10px', textAlign: 'center', whiteSpace: 'nowrap', fontSize: '0.82rem' }
const inpStyle: React.CSSProperties = { background: '#000', border: '1px solid #222', color: 'white', padding: '8px 10px', borderRadius: 6, flex: 1, minWidth: 100, outline: 'none', fontSize: '0.85rem' }
// Campos del celular: ocupan su columna completa y tienen altura cómoda para el dedo
const mobileInp: React.CSSProperties = { background: '#000', border: '1px solid #222', color: 'white', padding: '10px 10px', borderRadius: 8, width: '100%', minWidth: 0, boxSizing: 'border-box', outline: 'none', fontSize: 14 }
const btnStyle: React.CSSProperties = { background: '#1b2a1b', color: '#22c55e', border: '1px solid #2d4a2d', padding: '8px 14px', borderRadius: 6, fontWeight: 700, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 6, fontSize: '0.8rem', whiteSpace: 'nowrap' }