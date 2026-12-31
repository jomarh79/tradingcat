'use client'

import { useState, useEffect } from 'react'
import { supabase } from '../lib/supabase'
import { usePrivacy } from '../lib/PrivacyContext'
import { useIsMobile } from '../lib/useIsMobile'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import {
  BarChart3, TrendingUp, History, PieChart, Wallet,
  LogOut, Activity, Coins, LayoutDashboard, Eye, EyeOff, SearchCode, Menu, X, Briefcase
} from 'lucide-react'
import FearGreedBar from './components/FearGreedBar'
import KittyIcon from './components/KittyIcon'

// ═══════════════════════════════════════════════════════════════════════════
//  CAT SVG DECORATORS
// ═══════════════════════════════════════════════════════════════════════════

const Paw = ({ size = 14, color = '#00bfff', opacity = 1, rotate = 0, style: s = {} }: any) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill={color}
    style={{ opacity, transform: `rotate(${rotate}deg)`, flexShrink: 0, ...s }}>
    <ellipse cx="6"  cy="5"  rx="2.5" ry="3"/>
    <ellipse cx="11" cy="3"  rx="2.5" ry="3"/>
    <ellipse cx="16" cy="4"  rx="2.5" ry="3"/>
    <ellipse cx="19" cy="9"  rx="2"   ry="2.5"/>
    <path d="M12 22c-5 0-8-3-8-7 0-2.5 1.5-4.5 4-5.5 1-.4 2-.6 4-.6s3 .2 4 .6c2.5 1 4 3 4 5.5 0 4-3 7-8 7z"/>
  </svg>
)

// Gatita sentada (colores de la gatita de Jaime) — fondo decorativo del sidebar y del login
const CatSitting = ({ size = 70, opacity = 0.3 }: any) => (
  <svg width={size} height={size * 1.3} viewBox="0 0 100 130" style={{ opacity }}>
    <defs>
      <clipPath id="catHead"><ellipse cx="50" cy="40" rx="21" ry="17.5"/></clipPath>
    </defs>
    {/* cola */}
    <path d="M74 116 C97 118 100 92 90 80 C86 75 88 70 93 72" fill="none" stroke="#eaa458" strokeWidth="7" strokeLinecap="round"/>
    {/* cuerpo y cabeza */}
    <path d="M37 54 C26 68 19 92 21 110 C22 121 34 124 50 124 C66 124 78 121 79 110 C81 92 74 68 63 54 Z" fill="#f6f0e6"/>
    <ellipse cx="50" cy="40" rx="21" ry="17.5" fill="#f6f0e6"/>
    {/* orejas */}
    <path d="M30.5 35 Q29 20 32 11 Q40 14 48 24 Z" fill="#eaa458" stroke="#eaa458" strokeWidth="2" strokeLinejoin="round"/>
    <path d="M69.5 35 Q71 20 68 11 Q60 14 52 24 Z" fill="#f0b673" stroke="#f0b673" strokeWidth="2" strokeLinejoin="round"/>
    <g clipPath="url(#catHead)">
      <path d="M26 22 L46 22 C47 28 44 33 40 35 C34 36 28 32 26 26 Z" fill="#eaa458"/>
      <path d="M74 22 L54 22 C53 28 56 33 60 35 C66 36 72 32 74 26 Z" fill="#f0b673"/>
    </g>
    <path d="M33 16 L43 24 L32 29 Z" fill="#f2b9a8" opacity="0.8"/>
    <path d="M67 16 L57 24 L68 29 Z" fill="#f2b9a8" opacity="0.8"/>
    {/* patas */}
    <ellipse cx="40" cy="123" rx="9" ry="4.5" fill="#f6f0e6"/>
    <ellipse cx="60" cy="123" rx="9" ry="4.5" fill="#f6f0e6"/>
    <rect x="49.3" y="96" width="1.4" height="27" rx="0.7" fill="#cfc6b8"/>
    {/* ojos (uno azul, uno verde) y nariz */}
    <ellipse cx="42" cy="40" rx="3.6" ry="3.8" fill="#8fb0c0"/>
    <ellipse cx="58" cy="40" rx="3.6" ry="3.8" fill="#8fb86a"/>
    <ellipse cx="42" cy="40.3" rx="1.7" ry="2.6" fill="#1b1b1f"/>
    <ellipse cx="58" cy="40.3" rx="1.7" ry="2.6" fill="#1b1b1f"/>
    <path d="M47.5 46 Q50 44.5 52.5 46 Q51 49 50 49.5 Q49 49 47.5 46 Z" fill="#e79a9a"/>
  </svg>
)

// Orejas puntiagudas
const CatEars = ({ color = '#00bfff', opacity = 0.12, size = 36 }: any) => (
  <svg width={size * 1.6} height={size} viewBox="0 0 58 36" fill={color} style={{ opacity }}>
    <polygon points="0,36 11,0 22,36"/>
    <polygon points="36,36 47,0 58,36"/>
  </svg>
)

// Cola curva lateral
const CatTail = ({ color = '#00bfff', opacity = 0.08, h = 80 }: any) => (
  <svg width={44} height={h} viewBox="0 0 44 80" fill="none"
    stroke={color} strokeWidth="3" strokeLinecap="round" style={{ opacity }}>
    <path d="M36 80 Q42 54 18 42 Q0 30 10 10 Q18 -2 32 4"/>
  </svg>
)

// Bigotes
const Whiskers = ({ color = '#00bfff', opacity = 0.1, w = 80 }: any) => (
  <svg width={w} height={30} viewBox={`0 0 ${w} 30`} stroke={color} strokeWidth="1.2" style={{ opacity }}>
    <line x1="0" y1="6"  x2={w * 0.42} y2="15"/>
    <line x1="0" y1="15" x2={w * 0.42} y2="15"/>
    <line x1="0" y1="24" x2={w * 0.42} y2="15"/>
    <line x1={w} y1="6"  x2={w * 0.58} y2="15"/>
    <line x1={w} y1="15" x2={w * 0.58} y2="15"/>
    <line x1={w} y1="24" x2={w * 0.58} y2="15"/>
  </svg>
)

// ═══════════════════════════════════════════════════════════════════════════

// `touch` agranda el área de toque en el celular (≈44px, el mínimo cómodo para el dedo)
function MenuLink({ href, icon, label, active, isSubItem, touch }: any) {
  const [hover, setHover] = useState(false)
  const hot = hover && !active && !touch   // en el celular no hay "pasar el mouse"
  
  return (
    <Link href={href}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex', alignItems: 'center', gap: 10,
        textDecoration: 'none', transition: 'all 0.15s',
        // 1. Fondo siempre transparente cuando no está activo
        background: active ? 'rgba(0,191,255,0.07)' : 'transparent',
        // 2. Color de texto azul (#00bfff) cuando está activo o cuando pasa el mouse (hot)
        color: active || hot ? '#00bfff' : isSubItem ? '#888' : '#bbb',
        // 3. Borde izquierdo opcional al pasar el mouse (puedes quitarlo si tampoco lo quieres)
        borderLeft: active ? '2px solid #00bfff' : hot ? '2px solid rgba(0,191,255,0.5)' : '2px solid transparent',
        paddingRight: 14,
        paddingLeft: isSubItem ? 38 : 14,
        height: touch ? (isSubItem ? 40 : 46) : (isSubItem ? 28 : 38),
      }}>
      {/* El icono también cambiará de opacidad/color junto con el texto */}
      {icon && <span style={{ opacity: active || hot ? 1 : 0.6 }}>{icon}</span>}
      {/* Huella mini solo en items activos */}
      {active && !isSubItem && (
        <Paw size={7} color="#00bfff" opacity={0.5} style={{ marginLeft: -4 }} />
      )}
      <span style={{ fontSize: touch ? (isSubItem ? 13 : 14) : (isSubItem ? 11 : 12.5), fontWeight: active ? 700 : 400 }}>{label}</span>
    </Link>
  )
}

export default function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname()
  const { visible, toggle } = usePrivacy()
  const isMobile = useIsMobile()
  const [menuOpen,   setMenuOpen]   = useState(false)
  const [user,       setUser]       = useState<any>(null)
  const [email,      setEmail]      = useState('')
  const [password,   setPassword]   = useState('')
  const [marketData, setMarketData] = useState<any>({})
  const [authChecked, setAuthChecked] = useState(false)

  const FINNHUB_API_KEY = process.env.NEXT_PUBLIC_FINNHUB_KEY

  const symbols = [
    { api: 'SPY',             label: 'SPY' },
    { api: 'QQQ',             label: 'QQQ' },
    { api: 'DIA',             label: 'DIA' },
    { api: 'BINANCE:BTCUSDT', label: 'BTC' },
  ]

  useEffect(() => {
    supabase.auth.getUser()
      .then(({ data }) => setUser(data.user))
      .finally(() => setAuthChecked(true))
  }, [])

  // El menú lateral del celular se cierra al cambiar de página y al volver a una pantalla ancha
  useEffect(() => { setMenuOpen(false) }, [pathname])
  useEffect(() => { if (!isMobile) setMenuOpen(false) }, [isMobile])

  useEffect(() => {
    if (!user) return
    const fetchData = async () => {
      try {
        const stockSymbols = symbols.filter(s => s.api !== 'BINANCE:BTCUSDT')
        const responses = await Promise.all(
          stockSymbols.map(s =>
            fetch(`https://finnhub.io/api/v1/quote?symbol=${s.api}&token=${FINNHUB_API_KEY}`).then(r => r.json())
          )
        )
        const results: any = {}
        stockSymbols.forEach((s, i) => { if (responses[i]?.c) results[s.api] = responses[i] })
        try {
          const btc = await fetch('https://api.binance.com/api/v3/ticker/24hr?symbol=BTCUSDT').then(r => r.json())
          results['BINANCE:BTCUSDT'] = { c: parseFloat(btc.lastPrice), dp: parseFloat(btc.priceChangePercent) }
        } catch {}
        setMarketData(results)
      } catch (e) { console.error('Market fetch error:', e) }
    }
    fetchData()
    const interval = setInterval(fetchData, 60000)
    return () => clearInterval(interval)
  }, [user])

  const handleLogin = async () => {
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) alert(error.message)
    else window.location.reload()
  }
  // Mientras se revisa la sesión no se muestra el login (antes parpadeaba en cada página)
  if (!authChecked) {
    return (
      <div style={{ ...loginOverlay, flexDirection: 'column', gap: 14 }}>
        <div style={{ animation: 'tcPulse 1.2s ease-in-out infinite' }}><KittyIcon size={64} /></div>
        <span style={{ fontSize: 11, color: '#555', letterSpacing: 2 }}>CARGANDO…</span>
        <style>{`@keyframes tcPulse { 0%, 100% { transform: scale(1); opacity: 0.85 } 50% { transform: scale(1.08); opacity: 1 } }`}</style>
      </div>
    )
  }
  // ── Login screen con tema gato ─────────────────────────────────────────
  if (!user) {
    return (
      <div style={loginOverlay}>
        {/* Decoraciones de gato en el login */}
        
        <div style={{ position: 'absolute', bottom: '10%', right: '15%', pointerEvents: 'none' }}>
          <CatSitting size={100} color="#00bfff" opacity={0.03} />
        </div>
        <div style={{ position: 'absolute', bottom: '10%', left: '12%', pointerEvents: 'none' }}>
          <CatTail color="#00bfff" opacity={0.07} h={120} />
        </div>
        {/* Rastro de huellas diagonal */}
        {[{ top: '20%', left: '10%', r: -10 }, { top: '30%', left: '8%', r: 5 }, { top: '40%', left: '12%', r: -5 }].map((pos, i) => (
          <div key={i} style={{ position: 'absolute', top: pos.top, left: pos.left, pointerEvents: 'none' }}>
            <Paw size={16 - i * 2} color="#00bfff" opacity={0.07 - i * 0.01} rotate={pos.r} />
          </div>
        ))}
        {[{ top: '25%', right: '10%', r: 10 }, { top: '35%', right: '8%', r: -5 }, { top: '45%', right: '12%', r: 5 }].map((pos, i) => (
          <div key={i} style={{ position: 'absolute', top: pos.top, right: pos.right, pointerEvents: 'none' }}>
            <Paw size={14 - i * 2} color="#00bfff" opacity={0.06 - i * 0.01} rotate={pos.r} />
          </div>
        ))}

        <div style={{ ...loginCard, margin: '0 16px' }}>
          {/* Header del login */}
          <div style={{ textAlign: 'center', marginBottom: 28, position: 'relative' }}>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
              <KittyIcon size={72} />
            </div>
            <h2 style={{ margin: 0, color: 'white', fontSize: 20, fontWeight: 900, letterSpacing: 1 }}>
              TRADER<span style={{ color: '#00bfff' }}>CAT</span>
            </h2>
            <p style={{ margin: '6px 0 0', fontSize: 11, color: '#666', letterSpacing: 2 }}>TERMINAL</p>

            {/* Rastro de huellas en el card */}
            <div style={{ position: 'absolute', top: 0, right: 8, display: 'flex', flexDirection: 'column', gap: 8, opacity: 0.12 }}>
              {[10, 8, 6].map((s, i) => <Paw key={i} size={s} color="#00bfff" opacity={1} rotate={i * 12} />)}
            </div>
          </div>

          <input type="email" autoComplete="email" placeholder="Email" onChange={e => setEmail(e.target.value)} style={inputStyle} />
          <input type="password" autoComplete="current-password" placeholder="Contraseña" onChange={e => setPassword(e.target.value)}
            style={inputStyle} onKeyDown={e => e.key === 'Enter' && handleLogin()} />
          <button onClick={handleLogin} style={buttonStyle}>
            <Paw size={13} color="#000" opacity={0.7} />
            Entrar al terminal
          </button>

          {/* Huellas abajo del botón */}
          <div style={{ display: 'flex', justifyContent: 'center', gap: 8, marginTop: 16, opacity: 0.2 }}>
            {[12, 9, 7, 9, 12].map((s, i) => <Paw key={i} size={s} color="#00bfff" opacity={1} rotate={(i - 2) * 15} />)}
          </div>
        </div>
      </div>
    )
  }

  // En el celular el sidebar es un panel deslizable sobre la página
  const sidebarStyle: React.CSSProperties = isMobile
    ? {
        ...sidebar,
        position: 'fixed', top: 40, left: 0, bottom: 0, height: 'auto',
        width: 250, zIndex: 300,
        transform: menuOpen ? 'translateX(0)' : 'translateX(-100%)',
        transition: 'transform 0.22s ease',
        boxShadow: menuOpen ? '4px 0 24px rgba(0,0,0,0.6)' : 'none',
      }
    : sidebar

  return (
    <div style={{ background: '#050505', color: 'white', minHeight: '100dvh', display: 'flex', flexDirection: 'column' }}>

      {/* ── TopBar ── */}
      <div style={{ ...topBar, padding: isMobile ? '0 6px' : '0 14px', gap: isMobile ? 6 : 0 }}>
        <div style={{ display: 'flex', gap: isMobile ? 6 : 8, alignItems: 'center', minWidth: 0, flex: 1 }}>
          {isMobile && (
            <button
              onClick={() => setMenuOpen(o => !o)}
              style={{ ...logoutBtn, color: menuOpen ? '#00bfff' : '#aaa', padding: 8 }}
              title={menuOpen ? 'Cerrar menú' : 'Abrir menú'}
              aria-label={menuOpen ? 'Cerrar menú' : 'Abrir menú'}>
              {menuOpen ? <X size={20} /> : <Menu size={20} />}
            </button>
          )}
          {/* Huellas mini en el topbar */}
          {!isMobile && (
            <div style={{ display: 'flex', gap: 3, marginRight: 6, opacity: 0.15 }}>
              {[8, 6, 5].map((s, i) => <Paw key={i} size={s} color="#00bfff" opacity={1} rotate={i * 10} />)}
            </div>
          )}
          {/* En el celular los índices se desplazan de lado si no caben */}
          <div style={{
            display: 'flex', gap: isMobile ? 6 : 8, alignItems: 'center',
            minWidth: 0, overflowX: isMobile ? 'auto' : 'visible',
            scrollbarWidth: 'none',
          }}>
            {symbols.map(({ api, label }) => {
              const data = marketData[api]
              if (!data) return null
              const isUp = data.dp >= 0
              const fmt = (n: number) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
              // BTC no es una acción de Webull: se abre en TradingView. Los demás abren tu gráfico de análisis.
              const isBtc = api === 'BINANCE:BTCUSDT'
              const href = isBtc ? 'https://www.tradingview.com/chart/?symbol=BINANCE%3ABTCUSDT' : `/chart?ticker=${api}`
              return (
                <a key={api} href={href} target="_blank" rel="noopener noreferrer"
                  title={`Abrir gráfico de ${label}`}
                  style={{ ...tickerItem, flexShrink: 0, padding: isMobile ? '3px 7px' : '3px 10px', gap: isMobile ? 5 : 7, textDecoration: 'none', cursor: 'pointer' }}>
                  <span style={{ fontWeight: 800, fontSize: 10, color: '#aaa' }}>{label}</span>
                  <span style={{ fontSize: 12, fontWeight: 700, color: '#fff' }}>${fmt(data.c)}</span>
                  <span style={{ fontSize: 10, color: isUp ? '#22c55e' : '#f43f5e' }}>
                    {isUp ? '▲' : '▼'} {fmt(Math.abs(data.dp))}%
                  </span>
                </a>
              )
            })}
          </div>
        </div>

        <FearGreedBar compact={isMobile} />

        <div style={{ display: 'flex', alignItems: 'center', gap: 2, flexShrink: 0 }}>
          {/* Acceso rápido a ocultar/mostrar valores en el celular (en escritorio vive en el sidebar) */}
          {isMobile && (
            <button onClick={toggle} style={{ ...logoutBtn, padding: 8 }}
              title={visible ? 'Ocultar valores' : 'Mostrar valores'}
              aria-label={visible ? 'Ocultar valores' : 'Mostrar valores'}>
              {visible ? <Eye size={18} color="#888" /> : <EyeOff size={18} color="#00bfff" />}
            </button>
          )}
          <button onClick={() => supabase.auth.signOut().then(() => window.location.reload())}
            style={{ ...logoutBtn, padding: isMobile ? 8 : 5 }}
            title="Cerrar sesión"
            aria-label="Cerrar sesión"
            onMouseEnter={e => (e.currentTarget.style.color = '#f43f5e')}
            onMouseLeave={e => (e.currentTarget.style.color = '#555')}>
            <LogOut size={isMobile ? 18 : 15} />
          </button>
        </div>
      </div>

      {/* Fondo oscuro detrás del menú del celular: tocarlo lo cierra */}
      {isMobile && menuOpen && (
        <div
          onClick={() => setMenuOpen(false)}
          style={{ position: 'fixed', top: 40, left: 0, right: 0, bottom: 0, background: 'rgba(0,0,0,0.65)', zIndex: 250 }}
        />
      )}

      <div style={{ display: 'flex', flex: 1, minWidth: 0 }}>

        {/* ── Sidebar con gatos al máximo ── */}
        <aside style={sidebarStyle} aria-hidden={isMobile && !menuOpen}>

          {/* Logo */}
          <div style={{ ...logoSection, position: 'relative', overflow: 'hidden' }}>
            <KittyIcon size={28} />
            <span style={{ fontWeight: 900, fontSize: 15, letterSpacing: 1, color: '#ccc' }}>
              TRADER<span style={{ color: '#00bfff' }}>CAT</span>
            </span>
          </div>

          {/* Nav */}
          <nav style={{ display: 'flex', flexDirection: 'column', marginTop: 6, flex: 1, overflowY: 'auto', position: 'relative' }}>

            {/* Gato sentado de fondo (a media altura del sidebar) */}
            <div style={{ position: 'absolute', bottom: 80, left: '50%', transform: 'translateX(-50%)', pointerEvents: 'none', zIndex: 0 }}>
              <CatSitting size={80} color="#00bfff" opacity={0.03} />
            </div>
            {/* Cola lateral del sidebar */}
            <div style={{ position: 'absolute', right: -4, top: '40%', pointerEvents: 'none', zIndex: 0 }}>
              <CatTail color="#00bfff" opacity={0.06} h={70} />
            </div>
            {/* Rastro de huellas vertical izquierda */}
            <div style={{ position: 'absolute', left: 3, top: '25%', pointerEvents: 'none', zIndex: 0, display: 'flex', flexDirection: 'column', gap: 28 }}>
              {[7, 6, 5, 4].map((s, i) => <Paw key={i} size={s} color="#00bfff" opacity={0.05} rotate={i * 15} />)}
            </div>

            <div style={{ position: 'relative', zIndex: 1 }}>
              <MenuLink touch={isMobile} href="/" icon={<LayoutDashboard size={15} />} label="Home" active={pathname === '/'} />

              <div style={sectionLabel}>
                <Paw size={7} color="#555" opacity={0.8} style={{ marginRight: 4 }} />
                TRADING
              </div>
              <MenuLink touch={isMobile} href="/trades"   icon={<BarChart3   size={15} />} label="Nuevo Trade" active={pathname === '/trades'} />
              <MenuLink touch={isMobile} href="/abiertos" icon={<TrendingUp  size={15} />} label="Abiertos"    active={pathname === '/abiertos'} />
              <MenuLink touch={isMobile} href="/cerrados" icon={<History     size={15} />} label="Cerrados"    active={pathname === '/cerrados'} />
              <MenuLink touch={isMobile} href="/watchlist" icon={<SearchCode size={15} />} label="Seguimiento" active={pathname === '/watchlist'} />

              <div style={groupHeader}>
                <Activity size={13} color="#555" />
                <span>Estadísticas</span>
              </div>
              <MenuLink touch={isMobile} href="/estadisticas"  label="Abiertos"  active={pathname === '/estadisticas'}  isSubItem />
              <MenuLink touch={isMobile} href="/estadisticas2" label="Cerrados"  active={pathname === '/estadisticas2'} isSubItem />
              <div style={sectionLabel}>
                <Paw size={7} color="#555" opacity={0.8} style={{ marginRight: 4 }} />
                WALLET
              </div>
              <MenuLink touch={isMobile} href="/portafolios" icon={<Wallet size={15} />} label="Billeteras" active={pathname === '/portafolios'} />
              <MenuLink touch={isMobile} href="/dividendos"  icon={<Coins  size={15} />} label="Dividendos" active={pathname === '/dividendos'} isSubItem />

              <div style={sectionLabel}>
                <Paw size={7} color="#555" opacity={0.8} style={{ marginRight: 4 }} />
                INFORMES
                
              </div>
              <MenuLink touch={isMobile} href="/informe-abiertos"   icon={<Coins size={15} />} label="Trades Abiertos"  active={pathname === '/informe-abiertos'}  isSubItem />
              <MenuLink touch={isMobile} href="/informe-trades"     icon={<Coins size={15} />} label="Trades Cerrados"  active={pathname === '/informe-trades'}    isSubItem />
              <MenuLink touch={isMobile} href="/informe-dinero"     icon={<Coins size={15} />} label="Dinero"           active={pathname === '/informe-dinero'} isSubItem />
              <MenuLink touch={isMobile} href="/dividendos-informe" icon={<Coins size={15} />} label="Dividendos"       active={pathname === '/dividendos-informe'} isSubItem />
            </div>

                          <div style={sectionLabel}>
                <Paw size={7} color="#555" opacity={0.8} style={{ marginRight: 4 }} />
                OFICINA
              </div>
              <MenuLink touch={isMobile} href="/oficina" icon={<Briefcase size={15} />} label="Oficina IA" active={pathname === '/oficina'} />

            {/* ── Botón privacidad + huellas al fondo ── */}
            <div style={{ marginTop: 'auto', borderTop: '1px solid #111', padding: '10px 12px', flexShrink: 0, position: 'relative', zIndex: 1 }}>
              {/* Huellas decorativas sobre el botón */}
              <div style={{ display: 'flex', gap: 5, justifyContent: 'flex-end', marginBottom: 8, opacity: 0.12 }}>
                {[9, 7, 6].map((s, i) => <Paw key={i} size={s} color="#00bfff" opacity={1} rotate={i * 12} />)}
              </div>
              <button onClick={toggle} style={{ ...privacyBtn, padding: isMobile ? '11px 10px' : '7px 10px' }}
                onMouseEnter={e => (e.currentTarget.style.borderColor = '#00bfff33')}
                onMouseLeave={e => (e.currentTarget.style.borderColor = '#1a1a1a')}>
                {visible
                  ? <><Eye size={13} color="#888" /> <span style={{ color: '#aaa' }}>Ocultar valores</span></>
                  : <><EyeOff size={13} color="#00bfff" /> <span style={{ color: '#00bfff' }}>Mostrar valores</span></>
                }
              </button>
              {/* Versión */}
              <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 5, marginTop: 8 }}>
                <Paw size={8} color="#222" opacity={1} />
                <span style={{ fontSize: 9, color: '#222', letterSpacing: 1 }}>TRADERCAT v2.0</span>
                <Paw size={8} color="#222" opacity={1} rotate={180} />
              </div>
            </div>
          </nav>
        </aside>

        {/* minWidth: 0 evita que una tabla ancha estire la página entera; el scroll queda dentro de cada tabla */}
        <main style={{ flex: 1, minWidth: 0, padding: isMobile ? '10px 8px' : '15px', overflowY: 'auto' }}>
          {children}
        </main>
      </div>
    </div>
  )
}

// ── Estilos ───────────────────────────────────────────────────────────────────

const sidebar: React.CSSProperties = {
  width: 182,
  background: '#080808',
  borderRight: '1px solid #141414',
  height: 'calc(100dvh - 40px)',
  position: 'sticky',
  top: 40,
  display: 'flex',
  flexDirection: 'column',
  overflow: 'hidden',
  flexShrink: 0,
}

const topBar: React.CSSProperties = {
  height: 40,
  background: '#000',
  borderBottom: '1px solid #141414',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'space-between',
  padding: '0 14px',
  zIndex: 100,
  position: 'sticky',
  top: 0,
}

const tickerItem: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 7,
  background: '#0a0a0a', padding: '3px 10px',
  borderRadius: 4, border: '1px solid #111',
}

const logoSection: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 10,
  padding: '14px 14px 14px 14px',
  borderBottom: '1px solid #141414',
  minHeight: 52,
}

const sectionLabel: React.CSSProperties = {
  display: 'flex', alignItems: 'center',
  fontSize: 9, color: '#555', fontWeight: 700,
  padding: '14px 14px 5px 14px', letterSpacing: 1,
}

const groupHeader: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8,
  fontSize: 11, color: '#666',
  padding: '8px 14px 2px 14px',
}

const logoutBtn: React.CSSProperties = {
  background: 'none', border: 'none', color: '#555',
  cursor: 'pointer', padding: 5, transition: 'color 0.2s',
  display: 'flex', alignItems: 'center',
}

const privacyBtn: React.CSSProperties = {
  display: 'flex', alignItems: 'center', gap: 8,
  background: 'none', border: '1px solid #1a1a1a',
  color: '#888', cursor: 'pointer',
  padding: '7px 10px', borderRadius: 6, fontSize: 11, width: '100%',
  transition: 'border-color 0.2s',
}

const loginOverlay: React.CSSProperties = {
  position: 'fixed', top: 0, left: 0, width: '100%', height: '100%',
  background: '#040408', display: 'flex', justifyContent: 'center',
  alignItems: 'center', zIndex: 2000, overflow: 'hidden',
}

const loginCard: React.CSSProperties = {
  background: '#0a0a0a', padding: '28px 28px 20px',
  borderRadius: 18, border: '1px solid #1a1a1a',
  width: '100%', maxWidth: 320, position: 'relative',
  boxShadow: '0 0 40px rgba(0,191,255,0.05)',
}

const inputStyle: React.CSSProperties = {
  width: '100%', background: '#0f0f0f', border: '1px solid #222',
  color: '#ddd', padding: '10px 12px', borderRadius: 8,
  marginBottom: 10, fontSize: 13, outline: 'none', boxSizing: 'border-box',
}

const buttonStyle: React.CSSProperties = {
  width: '100%', background: '#00bfff', color: '#000',
  border: 'none', padding: '11px', borderRadius: 8,
  fontWeight: 900, cursor: 'pointer', fontSize: 13,
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8,
  letterSpacing: 0.5,
}