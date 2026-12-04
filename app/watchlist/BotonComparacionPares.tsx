'use client'

import { useState } from 'react'
import { Scale } from 'lucide-react'
import { authedFetch } from '@/lib/authed-fetch'
import { tieneCompetidor } from '@/lib/competidores'
import TablaComparacionPares from '../oficina/TablaComparacionPares'
import type { ComparacionParesDetalle } from '@/lib/oficina/conexion/corridas-lectura'

// v0.127: botón «Comparación con competidores» de la watchlist. Calcula al momento la misma comparación que hace la Oficina (no guarda nada, no corre agentes de IA).
// Todo el código vive aquí; la página solo dibuja <BotonComparacionPares ticker=... competidores=... />.

export default function BotonComparacionPares({ ticker, competidores, grande = false }: { ticker: string; competidores: string | null; grande?: boolean }) {
  const [abierto, setAbierto] = useState(false)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState('')
  const [comparacion, setComparacion] = useState<ComparacionParesDetalle | null>(null)

  const calcular = async () => {
    setCargando(true); setError(''); setComparacion(null)
    try {
      const res = await authedFetch('/api/oficina/comparacion-pares', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticker, competidores: competidores ?? '' }),
      })
      const j = await res.json().catch(() => null)
      if (!res.ok || !j?.ok) { setError(j?.error ?? `El servidor respondió ${res.status}`); return }
      setComparacion(j.comparacion as ComparacionParesDetalle)
    } catch {
      setError('No se pudo conectar con el servidor')
    } finally {
      setCargando(false)
    }
  }

  const abrir = () => {
    if (!tieneCompetidor(competidores)) { alert('Agrega al menos un competidor (hasta 4) en la fila de ' + ticker + ' antes de comparar'); return }
    setAbierto(true); void calcular()
  }

  const btn: React.CSSProperties = grande
    ? { flex: 1, minHeight: 42, borderRadius: 8, border: '1px solid #1a1a1a', background: '#0a0a0a', display: 'flex', alignItems: 'center', justifyContent: 'center', cursor: 'pointer', color: '#00bfff' }
    : { background: 'none', border: 'none', cursor: 'pointer', padding: 4, color: '#333', display: 'flex', transition: 'color 0.2s' }

  return (
    <>
      <button onClick={abrir} title="Comparación con competidores" aria-label="Comparación con competidores" style={btn}
        onMouseEnter={grande ? undefined : e => (e.currentTarget.style.color = '#00bfff')}
        onMouseLeave={grande ? undefined : e => (e.currentTarget.style.color = '#333')}>
        <Scale size={grande ? 18 : 14} />
      </button>

      {abierto && (
        <div onClick={() => setAbierto(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.75)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#080808', border: '1px solid #1a1a1a', borderRadius: 12, width: '100%', maxWidth: 760, maxHeight: '90vh', overflowY: 'auto', padding: 16, color: 'white', textAlign: 'left' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ fontWeight: 900, fontSize: 16 }}>Comparación con competidores · {ticker}</div>
              <button onClick={() => setAbierto(false)} aria-label="Cerrar" style={{ background: 'none', border: 'none', color: '#888', fontSize: 20, cursor: 'pointer' }}>×</button>
            </div>
            {cargando && <div style={{ color: '#00bfff', fontSize: 12, marginBottom: 10 }}>Consultando Webull y Finnhub… puede tardar unos segundos.</div>}
            {error && <div style={{ color: '#f43f5e', fontSize: 12, marginBottom: 10 }}>{error}</div>}
            {comparacion && <TablaComparacionPares c={comparacion} />}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 12 }}>
              <button onClick={() => setAbierto(false)} style={{ background: '#0a0a0a', color: '#aaa', border: '1px solid #222', padding: '8px 14px', borderRadius: 6, cursor: 'pointer', fontSize: 13 }}>Cerrar</button>
              <button onClick={() => { void calcular() }} disabled={cargando}
                style={{ background: '#1b2a1b', color: '#22c55e', border: '1px solid #2d4a2d', padding: '8px 14px', borderRadius: 6, fontWeight: 700, cursor: cargando ? 'default' : 'pointer', fontSize: 13, opacity: cargando ? 0.6 : 1 }}>
                {cargando ? 'Calculando…' : 'Actualizar'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  )
}
