'use client'

import { useEffect, useMemo, useRef, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { authedFetch } from '@/lib/authed-fetch'
import { useIsMobile } from '@/lib/useIsMobile'
import AppShell from './AppShell'
import { CalendarClock, Coins, Newspaper, RefreshCw, ExternalLink, TrendingDown, LayoutGrid } from 'lucide-react'

const C = { accent: '#00bfff', success: '#22c55e', danger: '#f43f5e', warning: '#eab308', card: '#080808', border: '#1a1a1a' }

// Ventana de aparición: desde 5 días antes de la fecha hasta 1 día después
const DAYS_BEFORE = 5
const DAYS_AFTER = 1

type EarningsEv = { date: string; epsEst: number | null; revEst: number | null; fiscalYear: number | null; fiscalPeriod: number | null }
type DividendEv = { exDate: string; payDate: string | null; amount: number | null }
type Cal = { earnings: EarningsEv[]; dividends: DividendEv[] }
type Mover = { symbol: string; price: number | null; change: number }
type TopCap = { symbol: string; change: number; cap: number }
type News = { id: string; symbols: string[]; headline: string; headlineEn: string; summary: string; translated?: boolean; source: string; url: string; link: string; datetime: number }

// 'yyyy-MM-dd' → días que faltan desde hoy (negativo = ya pasó). Se compara en fecha local, sin horas.
function daysFromToday(iso: string): number {
  const [y, m, d] = iso.split('-').map(Number)
  const t = new Date()
  const today = Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())
  return Math.round((Date.UTC(y, m - 1, d) - today) / 86400000)
}
const inWindow = (n: number) => n <= DAYS_BEFORE && n >= -DAYS_AFTER

function whenLabel(n: number): { text: string; color: string } {
  if (n === 0) return { text: 'HOY', color: C.warning }
  if (n === 1) return { text: 'MAÑANA', color: C.accent }
  if (n === -1) return { text: 'AYER', color: '#777' }
  return { text: `EN ${n} DÍAS`, color: C.accent }
}

const fmtDate = (iso: string) =>
  new Date(iso + 'T00:00:00').toLocaleDateString('es-MX', { weekday: 'short', day: '2-digit', month: 'short' })

const fmtMoneyShort = (v: number) => {
  const a = Math.abs(v)
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`
  if (a >= 1e6) return `$${(v / 1e6).toFixed(1)}M`
  return `$${v.toFixed(0)}`
}

const timeAgo = (unixSec: number) => {
  const min = Math.max(0, Math.round((Date.now() / 1000 - unixSec) / 60))
  if (min < 60) return `hace ${Math.max(1, min)} min`
  const h = Math.round(min / 60)
  if (h < 24) return `hace ${h} h`
  return `hace ${Math.round(h / 24)} d`
}

export default function HomePage() {
  const isMobile = useIsMobile()
  const [tickers, setTickers] = useState<string[] | null>(null)
  const [cal, setCal] = useState<Record<string, Cal>>({})
  const [news, setNews] = useState<News[]>([])
  const [warnings, setWarnings] = useState<string[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [movers, setMovers] = useState<Mover[]>([])
  const [moversSource, setMoversSource] = useState('')
  const [moversLoading, setMoversLoading] = useState(true)
  const [caps, setCaps] = useState<TopCap[]>([])
  const [capSource, setCapSource] = useState('')
  const [capsLoading, setCapsLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [prices, setPrices] = useState<Record<string, number>>({})
  const [newsLimit, setNewsLimit] = useState(12)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)

  // Tickers de las posiciones abiertas
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error: err } = await supabase.from('trades').select('ticker, last_price, entry_price').eq('status', 'open')
      if (cancelled) return
      if (err) { setError(err.message); setLoading(false); return }
      const px: Record<string, number> = {}
      for (const t of data || []) {
        const k = String((t as any).ticker || '').toUpperCase()
        const v = Number((t as any).last_price || (t as any).entry_price || 0)
        if (k && v > 0 && !px[k]) px[k] = v
      }
      setPrices(px)
      setTickers(Array.from(new Set((data || []).map((t: any) => String(t.ticker || '').toUpperCase()).filter(Boolean))).sort())
    })()
    return () => { cancelled = true }
  }, [])

  // Mayores caídas de empresas grandes (no depende de tus posiciones); se refresca cada 5 minutos
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const res = await authedFetch('/api/market-movers')
        const json = await res.json()
        if (!cancelled && json.success) { setMovers(json.rows || []); setMoversSource(json.source || '') }
      } catch { /* se queda con lo anterior */ }
      finally { if (!cancelled) setMoversLoading(false) }
    }
    run()
    const id = setInterval(run, 5 * 60 * 1000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  // Las 20 de mayor capitalización (mapa de calor); se refresca cada 5 minutos
  useEffect(() => {
    let cancelled = false
    const run = async () => {
      try {
        const res = await authedFetch('/api/top-caps')
        const json = await res.json()
        if (!cancelled && json.success) { setCaps(json.rows || []); setCapSource(json.capSource || '') }
      } catch { /* se queda con lo anterior */ }
      finally { if (!cancelled) setCapsLoading(false) }
    }
    run()
    const id = setInterval(run, 5 * 60 * 1000)
    return () => { cancelled = true; clearInterval(id) }
  }, [])

  const load = useCallback(async (list: string[]) => {
    setLoading(true)
    setError('')
    try {
      if (!list.length) { setCal({}); setNews([]); setWarnings([]); return }
      const res = await authedFetch(`/api/home-feed?symbols=${encodeURIComponent(list.join(','))}`)
      const json = await res.json()
      if (!json.success) throw new Error(json.error || 'No se pudo cargar')
      setCal(json.calendar || {})
      setNews(json.news || [])
      setWarnings(json.warnings || [])
      setUpdatedAt(new Date())
    } catch (e: any) {
      setError(e?.message || 'No se pudo cargar')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => { if (tickers) load(tickers) }, [tickers, load])

  // Se refresca solo cada 10 minutos mientras la pestaña está abierta
  useEffect(() => {
    if (!tickers?.length) return
    const id = setInterval(() => load(tickers), 10 * 60 * 1000)
    return () => clearInterval(id)
  }, [tickers, load])

  // Informes y dividendos dentro de la ventana, ordenados por fecha
  const earningsRows = useMemo(() => {
    const rows: { ticker: string; ev: EarningsEv; n: number }[] = []
    for (const [ticker, c] of Object.entries(cal)) {
      for (const ev of c.earnings || []) {
        const n = daysFromToday(ev.date)
        if (inWindow(n)) rows.push({ ticker, ev, n })
      }
    }
    return rows.sort((a, b) => a.n - b.n || a.ticker.localeCompare(b.ticker))
  }, [cal])

  const dividendRows = useMemo(() => {
    const rows: { ticker: string; ev: DividendEv; n: number }[] = []
    for (const [ticker, c] of Object.entries(cal)) {
      for (const ev of c.dividends || []) {
        const n = daysFromToday(ev.exDate)
        // Aparece 5 días antes del ex-dividendo y se quita 1 día después del pago
        const lastDay = ev.payDate ? daysFromToday(ev.payDate) : n
        if (n <= DAYS_BEFORE && lastDay >= -DAYS_AFTER) rows.push({ ticker, ev, n })
      }
    }
    return rows.sort((a, b) => a.n - b.n || a.ticker.localeCompare(b.ticker))
  }, [cal])

  const newsShown = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return news
    return news.filter(n =>
      n.symbols.some(s => s.toLowerCase().includes(q)) ||
      n.headline.toLowerCase().includes(q) || n.headlineEn.toLowerCase().includes(q) ||
      n.summary.toLowerCase().includes(q) || n.source.toLowerCase().includes(q)
    )
  }, [news, query])

  const box: React.CSSProperties = { background: C.card, border: `1px solid ${C.border}`, borderRadius: 12, padding: isMobile ? 12 : 16 }
  const sectionTitle = (icon: React.ReactNode, text: string, extra?: React.ReactNode) => (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
      {icon}
      <span style={{ fontSize: 11, fontWeight: 800, color: '#999', letterSpacing: 1 }}>{text}</span>
      {extra}
    </div>
  )
  const empty = (msg: string) => <div style={{ fontSize: 12, color: '#555', padding: '14px 4px' }}>{msg}</div>

  return (
    <AppShell>
      <div style={{ maxWidth: 1200, margin: isMobile ? '8px auto' : '20px auto', padding: isMobile ? '0 8px' : '0 28px', color: 'white' }}>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 900, margin: 0 }}>Inicio</h1>
            <div style={{ fontSize: 11, color: '#666', marginTop: 4 }}>
              {tickers ? `${tickers.length} ticker${tickers.length === 1 ? '' : 's'} abierto${tickers.length === 1 ? '' : 's'}` : 'Cargando…'}
              {updatedAt ? ` · actualizado ${updatedAt.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' })}` : ''}
            </div>
          </div>
          <button
            onClick={() => tickers && load(tickers)}
            disabled={loading || !tickers}
            style={{ display: 'flex', alignItems: 'center', gap: 6, background: '#111', color: '#aaa', border: '1px solid #222', borderRadius: 8, padding: isMobile ? '10px 14px' : '7px 12px', fontSize: 12, cursor: 'pointer', opacity: loading ? 0.5 : 1 }}>
            <RefreshCw size={14} /> Actualizar
          </button>
        </div>

        {error && (
          <div style={{ ...box, borderColor: 'rgba(244,63,94,0.3)', color: C.danger, fontSize: 12, marginBottom: 14 }}>{error}</div>
        )}
        {warnings.length > 0 && (
          <div style={{ ...box, borderColor: 'rgba(234,179,8,0.3)', color: C.warning, fontSize: 11, marginBottom: 14 }}>
            {warnings.map((w, i) => <div key={i}>{w}</div>)}
          </div>
        )}

        {tickers && tickers.length === 0 && !loading && (
          <div style={{ ...box, color: '#666', fontSize: 13, textAlign: 'center', padding: 40 }}>No tienes posiciones abiertas.</div>
        )}

        {tickers && tickers.length > 0 && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: 14, marginBottom: 14 }}>

              {/* ── Informes de resultados ── */}
              <div style={box}>
                {sectionTitle(<CalendarClock size={16} color={C.accent} />, 'INFORMES DE RESULTADOS',
                  <span style={{ fontSize: 10, color: '#555' }}>5 días antes · hasta 1 día después</span>)}
                {loading && !earningsRows.length ? empty('Cargando…')
                  : earningsRows.length === 0 ? empty('Ningún informe cerca. Aparecen 5 días antes de la fecha.')
                  : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {earningsRows.map(({ ticker, ev, n }) => {
                        const w = whenLabel(n)
                        return (
                          <div key={`${ticker}-${ev.date}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#050505', border: '1px solid #111', borderRadius: 10, padding: '10px 12px', opacity: n < 0 ? 0.65 : 1 }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 800, color: C.accent }}>{ticker}</div>
                              <div style={{ fontSize: 11, color: '#777', marginTop: 2 }}>
                                {fmtDate(ev.date)}
                                {ev.fiscalYear && ev.fiscalPeriod ? ` · ${ev.fiscalPeriod === 0 ? 'FY' : `Q${ev.fiscalPeriod}`} ${ev.fiscalYear}` : ''}
                              </div>
                              {(ev.epsEst != null || ev.revEst != null) && (
                                <div style={{ fontSize: 10, color: '#555', marginTop: 3 }}>
                                  {ev.epsEst != null ? `EPS est. $${ev.epsEst.toFixed(2)}` : ''}
                                  {ev.epsEst != null && ev.revEst != null ? ' · ' : ''}
                                  {ev.revEst != null ? `Ingresos est. ${fmtMoneyShort(ev.revEst)}` : ''}
                                </div>
                              )}
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 800, color: w.color, whiteSpace: 'nowrap' }}>{w.text}</span>
                          </div>
                        )
                      })}
                    </div>
                  )}
              </div>

              {/* ── Dividendos ── */}
              <div style={box}>
                {sectionTitle(<Coins size={16} color={C.accent} />, 'DIVIDENDOS',
                  <span style={{ fontSize: 10, color: '#555' }}>5 días antes del ex-dividendo · hasta 1 día después del pago</span>)}
                {loading && !dividendRows.length ? empty('Cargando…')
                  : dividendRows.length === 0 ? empty('Ningún dividendo cerca. Aparecen 5 días antes del ex-dividendo.')
                  : (
                    <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'repeat(2, minmax(0, 1fr))' : 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                      {dividendRows.map(({ ticker, ev, n }) => {
                        const price = prices[ticker]
                        const yieldPct = ev.amount != null && price ? (ev.amount / price) * 100 : null
                        const payN = ev.payDate ? daysFromToday(ev.payDate) : null
                        // Antes del ex-dividendo: cuenta regresiva al ex-dividendo; después: al pago
                        const w =
                          n > 0 ? { text: n === 1 ? 'EX-DIV MAÑANA' : `EX-DIV EN ${n} DÍAS`, color: C.accent }
                          : n === 0 ? { text: 'EX-DIV HOY', color: C.warning }
                          : payN == null ? { text: 'EX-DIV AYER', color: '#777' }
                          : payN > 0 ? { text: payN === 1 ? 'PAGO MAÑANA' : `PAGO EN ${payN} DÍAS`, color: C.success }
                          : payN === 0 ? { text: 'PAGO HOY', color: C.warning }
                          : { text: 'PAGADO', color: '#777' }
                        return (
                          <div key={`${ticker}-${ev.exDate}`} style={{ background: '#050505', border: '1px solid #111', borderRadius: 10, padding: '9px 10px', opacity: payN != null && payN < 0 ? 0.65 : 1, minWidth: 0 }}>
                            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', gap: 6 }}>
                              <span style={{ fontSize: 15, fontWeight: 800, color: C.accent }}>{ticker}</span>
                              <span style={{ fontSize: 9, fontWeight: 800, color: w.color, textAlign: 'right', lineHeight: 1.2 }}>{w.text}</span>
                            </div>
                            {ev.amount != null && (
                              <div style={{ fontSize: 12, fontWeight: 700, color: '#ccc', marginTop: 4 }}>
                                ${ev.amount.toFixed(ev.amount < 0.1 ? 4 : 2)}
                                {yieldPct != null && <span style={{ color: C.success }}> · {yieldPct.toFixed(2)}%</span>}
                              </div>
                            )}
                            <div style={{ fontSize: 10, color: '#777', marginTop: 4 }}>Ex-div {fmtDate(ev.exDate)}</div>
                            {ev.payDate && <div style={{ fontSize: 10, color: '#777', marginTop: 1 }}>Pago {fmtDate(ev.payDate)}</div>}
                          </div>
                        )
                      })}
                    </div>
                  )}
              </div>
            </div>

            {/* ── Fila 2: mayores caídas + mayor capitalización ── */}
            <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(2, minmax(0, 1fr))', gap: 14, marginBottom: 14 }}>

              {/* Mayores caídas de empresas grandes */}
              <div style={box}>
                {sectionTitle(<TrendingDown size={16} color={C.danger} />, 'MAYORES CAÍDAS · EMPRESAS GRANDES',
                  <span style={{ fontSize: 10, color: '#555' }}>hoy{moversSource ? ` · ${moversSource}` : ''}</span>)}
                {moversLoading && !movers.length ? empty('Cargando…')
                  : movers.length === 0 ? empty('Sin caídas entre las empresas grandes (o el mercado aún no tiene datos).')
                  : (
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 8 }}>
                      {movers.map(m => (
                        <a key={m.symbol} href={`/chart?ticker=${m.symbol}`} target="_blank" rel="noopener noreferrer"
                          style={{ display: 'block', textDecoration: 'none', background: '#050505', border: '1px solid rgba(244,63,94,0.18)', borderRadius: 10, padding: '10px 10px' }}>
                          <div style={{ fontSize: 14, fontWeight: 800, color: C.accent }}>{m.symbol}</div>
                          <div style={{ fontSize: 16, fontWeight: 900, color: C.danger, marginTop: 3 }}>{m.change.toFixed(2)}%</div>
                        </a>
                      ))}
                    </div>
                  )}
              </div>

              {/* Mayor capitalización: mapa de calor */}
              <div style={box}>
                {sectionTitle(<LayoutGrid size={16} color={C.accent} />, 'MAYOR CAPITALIZACIÓN',
                  <span style={{ fontSize: 10, color: '#555' }}>tamaño = capitalización · color = variación de hoy{capSource === 'aprox' ? ' · tamaños aproximados' : ''}</span>)}
                {capsLoading && !caps.length ? empty('Cargando…')
                  : caps.length === 0 ? empty('Sin datos de mercado por ahora.')
                  : <CapHeatmap data={caps} height={isMobile ? 260 : 230} />}
              </div>
            </div>

            {/* ── Noticias ── */}
            <div style={box}>
              {sectionTitle(<Newspaper size={16} color={C.accent} />, 'NOTICIAS DE TUS POSICIONES')}

              <input
                value={query}
                onChange={e => { setQuery(e.target.value); setNewsLimit(12) }}
                placeholder="Buscar ticker o palabra (ej. CRM, resultados, dividendo)"
                style={{ width: '100%', boxSizing: 'border-box', background: '#0d0d0d', color: '#fff', border: '1px solid #222', borderRadius: 8, padding: isMobile ? '12px 14px' : '9px 12px', fontSize: isMobile ? 16 : 13, outline: 'none', marginBottom: 12 }}
              />

              {loading && !news.length ? empty('Cargando noticias…')
                : newsShown.length === 0 ? empty('Sin noticias recientes.')
                : (
                  <>
                  <div style={{ display: 'grid', gridTemplateColumns: isMobile ? 'minmax(0, 1fr)' : 'repeat(6, minmax(0, 1fr))', gap: 8 }}>
                    {newsShown.slice(0, newsLimit).map(n => (
                      <a key={n.url} href={n.link} target="_blank" rel="noopener noreferrer"
                        style={{ display: 'flex', flexDirection: 'column', textDecoration: 'none', color: 'inherit', background: '#050505', border: '1px solid #111', borderRadius: 10, padding: '9px 10px', minWidth: 0 }}>
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap', marginBottom: 6 }}>
                          {n.symbols.slice(0, 3).map(sy => (
                            <span key={sy} style={{ fontSize: 9, fontWeight: 800, color: C.accent, background: 'rgba(0,191,255,0.1)', borderRadius: 4, padding: '1px 5px' }}>{sy}</span>
                          ))}
                          <span style={{ fontSize: 9, color: '#666' }}>{timeAgo(n.datetime)}</span>
                        </div>
                        <div style={{ fontSize: isMobile ? 14 : 12, fontWeight: 700, color: '#e5e5e5', lineHeight: 1.35, display: '-webkit-box', WebkitLineClamp: 5, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                          {n.headline}
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6, marginTop: 'auto', paddingTop: 8 }}>
                          <span style={{ fontSize: 9, color: '#555', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{n.source}</span>
                          <span
                            onClick={e => { e.preventDefault(); e.stopPropagation(); window.open(n.url, '_blank', 'noopener,noreferrer') }}
                            style={{ fontSize: 9, color: '#555', textDecoration: 'underline', cursor: 'pointer', whiteSpace: 'nowrap' }}>
                            original
                          </span>
                        </div>
                      </a>
                    ))}
                  </div>
                  {newsShown.length > newsLimit && (
                    <button onClick={() => setNewsLimit(l => l + 12)}
                      style={{ width: '100%', marginTop: 10, background: '#111', color: '#aaa', border: '1px solid #222', borderRadius: 8, padding: '10px', fontSize: 12, cursor: 'pointer' }}>
                      Ver más ({newsShown.length - newsLimit})
                    </button>
                  )}
                  </>
                )}
              <div style={{ fontSize: 9, color: '#444', marginTop: 10 }}>Últimos 4 días · fuente: Finnhub · traducidas automáticamente (la traducción puede tener errores; algunas páginas no se dejan traducir).</div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  )
}

// ── Mapa de calor de las 20 mayores empresas (tamaño = capitalización, color = variación del día) ──
type CapBox = { x: number; y: number; w: number; h: number }
function squarify<T extends { cap: number }>(items: T[], x: number, y: number, w: number, h: number): (T & CapBox)[] {
  const list = items.filter(i => i.cap > 0).sort((a, b) => b.cap - a.cap)
  const total = list.reduce((a, i) => a + i.cap, 0)
  const out: (T & CapBox)[] = []
  if (!list.length || w <= 0 || h <= 0 || total <= 0) return out
  const scale = (w * h) / total
  const areas = list.map(i => i.cap * scale)
  const worst = (row: number[], side: number) => {
    const sum = row.reduce((a, b) => a + b, 0)
    return Math.max((side * side * Math.max(...row)) / (sum * sum), (sum * sum) / (side * side * Math.min(...row)))
  }
  let cx = x, cy = y, cw = w, ch = h, i = 0
  while (i < list.length) {
    const side = Math.min(cw, ch)
    const row = [areas[i]]
    let j = i + 1
    while (j < list.length && worst([...row, areas[j]], side) <= worst(row, side)) { row.push(areas[j]); j++ }
    const sum = row.reduce((a, b) => a + b, 0)
    if (cw >= ch) {
      const colW = sum / ch
      let yy = cy
      row.forEach((a, k) => { const hh = a / colW; out.push({ ...list[i + k], x: cx, y: yy, w: colW, h: hh }); yy += hh })
      cx += colW; cw -= colW
    } else {
      const rowH = sum / cw
      let xx = cx
      row.forEach((a, k) => { const ww = a / rowH; out.push({ ...list[i + k], x: xx, y: cy, w: ww, h: rowH }); xx += ww })
      cy += rowH; ch -= rowH
    }
    i = j
  }
  return out
}

// Gris neutro en 0%, se satura a verde (+) o rojo (−); tope en ±3% porque son variaciones de un solo día
function capHeatColor(pct: number): string {
  const clamp = Math.max(-3, Math.min(3, pct))
  const t = Math.abs(clamp) / 3
  const base = { r: 34, g: 34, b: 34 }
  const target = clamp >= 0 ? { r: 34, g: 197, b: 94 } : { r: 244, g: 63, b: 94 }
  const mix = (a: number, b: number) => Math.round(a + (b - a) * t)
  return `rgb(${mix(base.r, target.r)}, ${mix(base.g, target.g)}, ${mix(base.b, target.b)})`
}

function CapHeatmap({ data, height }: { data: TopCap[]; height: number }) {
  const wrapRef = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(0)

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    setWidth(el.clientWidth)
    const ro = new ResizeObserver(() => setWidth(el.clientWidth))
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const tiles = useMemo(() => (width > 0 ? squarify(data, 0, 0, width, height) : []), [data, width, height])

  return (
    <div ref={wrapRef} style={{ width: '100%', height }}>
      {width > 0 && (
        <svg width={width} height={height} style={{ display: 'block' }}>
          {tiles.map(t => {
            const showName = t.w > 30 && t.h > 20
            const showPct = showName && t.h > 36
            const nameSize = Math.max(8, Math.min(16, t.w / (t.symbol.length * 0.85), t.h / 2.6))
            const cx = t.x + t.w / 2, cy = t.y + t.h / 2
            return (
              <g key={t.symbol} style={{ cursor: 'pointer' }} onClick={() => window.open(`/chart?ticker=${t.symbol}`, '_blank', 'noopener,noreferrer')}>
                <rect x={t.x + 1} y={t.y + 1} width={Math.max(0, t.w - 2)} height={Math.max(0, t.h - 2)} rx={4} fill={capHeatColor(t.change)} stroke="#080808" strokeWidth={1} />
                <title>{`${t.symbol}: ${t.change >= 0 ? '+' : ''}${t.change.toFixed(2)}%`}</title>
                {showName && (
                  <text x={cx} y={showPct ? cy - 2 : cy + nameSize / 3} textAnchor="middle" fontSize={nameSize} fontWeight={900}
                    fill="#fff" stroke="#000" strokeWidth={0.5} style={{ pointerEvents: 'none' }}>{t.symbol}</text>
                )}
                {showPct && (
                  <text x={cx} y={cy + Math.max(10, nameSize * 0.9)} textAnchor="middle" fontSize={Math.max(8, nameSize * 0.72)} fontWeight={800}
                    fill="#fff" stroke="#000" strokeWidth={0.4} style={{ pointerEvents: 'none' }}>
                    {t.change >= 0 ? '+' : ''}{t.change.toFixed(2)}%
                  </text>
                )}
              </g>
            )
          })}
        </svg>
      )}
    </div>
  )
}