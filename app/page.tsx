'use client'

import { useEffect, useMemo, useState, useCallback } from 'react'
import { supabase } from '@/lib/supabase'
import { authedFetch } from '@/lib/authed-fetch'
import { useIsMobile } from '@/lib/useIsMobile'
import AppShell from './AppShell'
import { CalendarClock, Coins, Newspaper, RefreshCw, ExternalLink } from 'lucide-react'

const C = { accent: '#00bfff', success: '#22c55e', danger: '#f43f5e', warning: '#eab308', card: '#080808', border: '#1a1a1a' }

// Ventana de aparición: desde 5 días antes de la fecha hasta 1 día después
const DAYS_BEFORE = 5
const DAYS_AFTER = 1

type EarningsEv = { date: string; epsEst: number | null; revEst: number | null; fiscalYear: number | null; fiscalPeriod: number | null }
type DividendEv = { exDate: string; payDate: string | null; amount: number | null }
type Cal = { earnings: EarningsEv[]; dividends: DividendEv[] }
type News = { id: string; symbol: string; symbols: string[]; headline: string; summary: string; source: string; url: string; datetime: number }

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
  const [newsFilter, setNewsFilter] = useState<string>('TODOS')
  const [newsLimit, setNewsLimit] = useState(15)
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null)

  // Tickers de las posiciones abiertas
  useEffect(() => {
    let cancelled = false
    ;(async () => {
      const { data, error: err } = await supabase.from('trades').select('ticker').eq('status', 'open')
      if (cancelled) return
      if (err) { setError(err.message); setLoading(false); return }
      setTickers(Array.from(new Set((data || []).map((t: any) => String(t.ticker || '').toUpperCase()).filter(Boolean))).sort())
    })()
    return () => { cancelled = true }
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
        if (inWindow(n)) rows.push({ ticker, ev, n })
      }
    }
    return rows.sort((a, b) => a.n - b.n || a.ticker.localeCompare(b.ticker))
  }, [cal])

  const newsShown = useMemo(
    () => news.filter(n => newsFilter === 'TODOS' || n.symbols.includes(newsFilter)),
    [news, newsFilter]
  )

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
                  <span style={{ fontSize: 10, color: '#555' }}>fecha ex-dividendo</span>)}
                {loading && !dividendRows.length ? empty('Cargando…')
                  : dividendRows.length === 0 ? empty('Ningún dividendo cerca. Aparecen 5 días antes de la fecha ex-dividendo.')
                  : (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                      {dividendRows.map(({ ticker, ev, n }) => {
                        const w = whenLabel(n)
                        return (
                          <div key={`${ticker}-${ev.exDate}`} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, background: '#050505', border: '1px solid #111', borderRadius: 10, padding: '10px 12px', opacity: n < 0 ? 0.65 : 1 }}>
                            <div style={{ minWidth: 0 }}>
                              <div style={{ fontSize: 15, fontWeight: 800, color: C.accent }}>
                                {ticker}
                                {ev.amount != null && <span style={{ fontSize: 12, fontWeight: 700, color: '#ccc', marginLeft: 8 }}>${ev.amount.toFixed(ev.amount < 0.1 ? 4 : 2)} por acción</span>}
                              </div>
                              <div style={{ fontSize: 11, color: '#777', marginTop: 2 }}>
                                Ex-dividendo {fmtDate(ev.exDate)}
                              </div>
                              {ev.payDate && <div style={{ fontSize: 10, color: '#555', marginTop: 3 }}>Pago {fmtDate(ev.payDate)}</div>}
                            </div>
                            <span style={{ fontSize: 11, fontWeight: 800, color: w.color, whiteSpace: 'nowrap' }}>{w.text}</span>
                          </div>
                        )
                      })}
                    </div>
                  )}
              </div>
            </div>

            {/* ── Noticias ── */}
            <div style={box}>
              {sectionTitle(<Newspaper size={16} color={C.accent} />, 'NOTICIAS DE TUS POSICIONES')}

              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginBottom: 12 }}>
                {['TODOS', ...tickers].map(t => (
                  <button key={t} onClick={() => { setNewsFilter(t); setNewsLimit(15) }}
                    style={{ background: newsFilter === t ? C.accent : '#111', color: newsFilter === t ? '#000' : '#888', border: 'none', borderRadius: 6, padding: isMobile ? '8px 12px' : '5px 11px', fontSize: 11, fontWeight: 700, cursor: 'pointer' }}>
                    {t}
                  </button>
                ))}
              </div>

              {loading && !news.length ? empty('Cargando noticias…')
                : newsShown.length === 0 ? empty('Sin noticias recientes.')
                : (
                  <div style={{ display: 'flex', flexDirection: 'column' }}>
                    {newsShown.slice(0, newsLimit).map(n => (
                      <a key={n.url} href={n.url} target="_blank" rel="noopener noreferrer"
                        style={{ display: 'block', textDecoration: 'none', color: 'inherit', padding: '12px 4px', borderTop: '1px solid #141414' }}>
                        <div style={{ display: 'flex', gap: 6, alignItems: 'center', flexWrap: 'wrap', marginBottom: 5 }}>
                          {n.symbols.map(s => (
                            <span key={s} style={{ fontSize: 10, fontWeight: 800, color: C.accent, background: 'rgba(0,191,255,0.1)', borderRadius: 4, padding: '2px 6px' }}>{s}</span>
                          ))}
                          <span style={{ fontSize: 10, color: '#666' }}>{n.source} · {timeAgo(n.datetime)}</span>
                        </div>
                        <div style={{ fontSize: isMobile ? 14 : 13, fontWeight: 700, color: '#e5e5e5', lineHeight: 1.35, display: 'flex', gap: 6, alignItems: 'flex-start' }}>
                          <span style={{ flex: 1 }}>{n.headline}</span>
                          <ExternalLink size={12} color="#555" style={{ flexShrink: 0, marginTop: 3 }} />
                        </div>
                        {n.summary && !isMobile && (
                          <div style={{ fontSize: 11, color: '#777', marginTop: 4, lineHeight: 1.45 }}>{n.summary}{n.summary.length >= 280 ? '…' : ''}</div>
                        )}
                      </a>
                    ))}
                    {newsShown.length > newsLimit && (
                      <button onClick={() => setNewsLimit(l => l + 15)}
                        style={{ marginTop: 8, background: '#111', color: '#aaa', border: '1px solid #222', borderRadius: 8, padding: '10px', fontSize: 12, cursor: 'pointer' }}>
                        Ver más ({newsShown.length - newsLimit})
                      </button>
                    )}
                  </div>
                )}
              <div style={{ fontSize: 9, color: '#444', marginTop: 10 }}>Noticias en inglés, últimos 4 días · fuente: Finnhub.</div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  )
}