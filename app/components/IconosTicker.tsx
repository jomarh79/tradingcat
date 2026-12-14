'use client'
import { useState } from 'react'
import { Lock, Check, TriangleAlert, X, Ban } from 'lucide-react'
import { supabase } from '@/lib/supabase'
import { mostrarSinRecompras } from '@/lib/oficina/marca-sin-recompras'
import { edadCorrida, COLOR_EDAD } from '@/lib/oficina/edad-corrida'
import { portafolioSinIconos, type IconoCorrida, type IconoDecision } from '@/lib/oficina/icono-decision'
import { resumenDeDetalle } from '@/lib/oficina/resumen-desde-detalle'
import type { CorridaDetalle } from '@/lib/oficina/conexion/corridas-lectura'

const INFO: Record<IconoDecision, { titulo: string; color: string; Icono: any }> = {
  candado:        { titulo: 'NO COMPRAR / NO RECOMPRAR', color: '#ef4444', Icono: Lock },
  check_verde:    { titulo: 'COMPRAR / RECOMPRAR', color: '#22c55e', Icono: Check },
  check_amarillo: { titulo: 'MANTENER', color: '#eab308', Icono: Check },
  triangulo:      { titulo: 'MANTENER BAJO VIGILANCIA', color: '#eab308', Icono: TriangleAlert },
  tacha:          { titulo: 'VENDER / REDUCIR', color: '#ef4444', Icono: X },
  interrogacion:  { titulo: 'NO EVALUABLE', color: '#9ca3af', Icono: null },
}

const caja: React.CSSProperties = { display: 'inline-flex', verticalAlign: 'middle', marginLeft: 4 }

// Iconos junto al ticker: decisión de la última corrida (clic = resultado en palabras simples) + candado si TP1, TP2 y TP3 están llenos (PCP/PMP: ya no hay recompras).
export default function IconosTicker({ ticker, trade, portafolio, corrida, conDetalle, conRendimiento }: {
  ticker: string
  /** Sin `trade` (watchlist) no hay candado de los 3 TP. */
  trade?: { take_profit_1?: unknown; take_profit_2?: unknown; take_profit_3?: unknown }
  portafolio?: string | null
  corrida?: IconoCorrida | null
  /** v173 (Watchlist): muestra al lado del icono la etiqueta (qué falta o qué bloquea) y qué tan vieja es la corrida. */
  conDetalle?: boolean
  /** v174: muestra el rendimiento anualizado de la última corrida (PCP: precio · PMP: precio y con dividendos · PLP: total con dividendos). */
  conRendimiento?: boolean
}) {
  const [abierto, setAbierto] = useState(false)
  const [det, setDet] = useState<CorridaDetalle | null>(null)
  const [cargando, setCargando] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (portafolioSinIconos(portafolio)) return null
  const sinRecompras = trade ? mostrarSinRecompras(trade, portafolio) : false
  const d = corrida ? INFO[corrida.icono] : null

  const abrir = async () => {
    setAbierto(true)
    if (det || cargando || !corrida?.corrida_id) return
    setCargando(true); setError(null)
    try {
      const { data: { session } } = await supabase.auth.getSession()
      if (!session) throw new Error('Sesión expirada')
      const r = await fetch(`/api/oficina/corridas?id=${encodeURIComponent(corrida.corrida_id)}`, { headers: { Authorization: `Bearer ${session.access_token}` } })
      const j = await r.json().catch(() => null)
      if (!r.ok || !j?.ok) throw new Error(j?.error || `Error ${r.status}`)
      setDet(j as CorridaDetalle)
    } catch (e: any) { setError(e?.message || 'No se pudo leer la corrida') }
    finally { setCargando(false) }
  }

  const res = det ? resumenDeDetalle(det) : null
  const edad = conDetalle ? edadCorrida(corrida?.iniciada_at) : null
  const fecha = corrida?.iniciada_at ? new Date(corrida.iniciada_at).toLocaleString('es-MX', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''

  return (
    <>
      {d && (
        <button type="button" onClick={abrir} title={`Última corrida: ${corrida!.decision.replace(/_/g, ' ')} (clic para ver el resultado)`} aria-label={`Última corrida: ${corrida!.decision.replace(/_/g, ' ')}`}
          style={{ ...caja, color: d.color, background: 'none', border: 'none', padding: 2, cursor: 'pointer' }}>
          {d.Icono ? <d.Icono size={12} strokeWidth={3} /> : <span style={{ fontSize: 12, fontWeight: 900, lineHeight: '12px', width: 12, textAlign: 'center' }}>?</span>}
        </button>
      )}
      {conDetalle && d && (corrida!.etiqueta || edad) && (
        <span style={{ marginLeft: 4, fontSize: 9, fontWeight: 500, whiteSpace: 'nowrap', verticalAlign: 'middle' }}>
          {corrida!.etiqueta && <span style={{ color: d.color }}>{corrida!.etiqueta}</span>}
          {edad && <span title={`Última corrida: ${fecha}`} style={{ color: COLOR_EDAD[edad.nivel], marginLeft: corrida!.etiqueta ? 4 : 0 }}>{edad.texto}</span>}
        </span>
      )}
      {conRendimiento && corrida?.rendimiento && (
        <span title={corrida.rendimiento.titulo} style={{ marginLeft: 4, fontSize: 9, fontWeight: 500, whiteSpace: 'nowrap', verticalAlign: 'middle', color: corrida.rendimiento.verde ? '#22c55e' : '#999' }}>{corrida.rendimiento.texto}</span>
      )}
      {sinRecompras && (
        <span title="TP1, TP2 y TP3 llenos: ya no hay más recompras" aria-label="Sin recompras (3 TP llenos)" style={{ ...caja, color: '#f97316' }}><Ban size={11} strokeWidth={3} /></span>
      )}
      {abierto && d && (
        <div onClick={() => setAbierto(false)} style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.6)', zIndex: 1000, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 12 }}>
          <div onClick={e => e.stopPropagation()} style={{ background: '#0a0a0a', border: '1px solid #222', borderRadius: 12, padding: 16, width: 'min(560px, 100%)', maxHeight: '85vh', overflowY: 'auto', color: '#ddd', fontWeight: 400, textAlign: 'left', whiteSpace: 'normal' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
              <div style={{ fontSize: 15, fontWeight: 800 }}>
                {ticker} <span style={{ color: d.color }}>· {corrida!.decision.replace(/_/g, ' ')}</span>
                {fecha && <span style={{ fontSize: 11, color: '#666', fontWeight: 400 }}> · {fecha}</span>}
              </div>
              <button type="button" onClick={() => setAbierto(false)} aria-label="Cerrar" style={{ background: 'none', border: 'none', color: '#888', cursor: 'pointer', padding: 4 }}><X size={16} /></button>
            </div>
            {cargando && <div style={{ fontSize: 12, color: '#888' }}>Cargando…</div>}
            {error && <div style={{ fontSize: 12, color: '#f43f5e' }}>{error}</div>}
            {!corrida?.corrida_id && <div style={{ fontSize: 12, color: '#888' }}>Esta corrida no tiene detalle disponible.</div>}
            {res && res.lineas.length === 0 && <div style={{ fontSize: 12, color: '#888' }}>La corrida no dejó resumen.</div>}
            {res?.lineas.map((l, i) => {
              const rojo = l.titulo === 'Marca de vigilancia' || (l.titulo === 'Revisión semestral' && l.texto.startsWith('toca REVISAR'))
              return (
                <div key={i} style={{ fontSize: 13, marginBottom: 5, color: l.titulo === 'Resultado' || /^Por qué (se |no se compra|espera|bajo vigilancia)/.test(l.titulo) ? d.color : rojo ? '#f43f5e' : '#ddd', fontWeight: l.titulo === 'Resultado' || l.titulo.startsWith('Por qué se ') || l.titulo === 'Por qué bajo vigilancia' || rojo ? 700 : 400 }}>
                  <b>{l.titulo}:</b> {l.texto}
                </div>
              )
            })}
            <a href="/oficina" style={{ display: 'inline-block', marginTop: 8, fontSize: 11, color: '#00bfff' }}>Ver detalle completo en la Oficina</a>
          </div>
        </div>
      )}
    </>
  )
}
