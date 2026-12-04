'use client'

import type { ComparacionParesDetalle } from '@/lib/oficina/conexion/corridas-lectura'

// Tabla de «Comparación con competidores». La usan /oficina (corrida guardada) y el botón de la watchlist (cálculo al momento): misma tabla en los dos lados.
const C = { success: '#22c55e', danger: '#f43f5e', warning: '#eab308' }

// Tipo propio y tolerante (paises, fuentes y en_ranking opcionales): sirve tanto al detalle de /oficina como a la respuesta de la API.
type ParesParaTabla = Omit<ComparacionParesDetalle, 'paises' | 'metricas'> & {
  paises?: ComparacionParesDetalle['paises']
  metricas: Array<Omit<ComparacionParesDetalle['metricas'][number], 'fuentes' | 'en_ranking'> & { fuentes?: Record<string, string | null>; en_ranking?: boolean }>
}

export default function TablaComparacionPares({ c }: { c: ParesParaTabla }) {
  return (
    <>
            {c.sugerencia && (
      <div style={{ fontSize: 12, color: C.warning, fontWeight: 700, marginBottom: 6 }}>{c.sugerencia.texto}</div>
    )}
    <div style={{ overflowX: 'auto' }}>
      <table style={{ borderCollapse: 'collapse', fontSize: 12, width: '100%' }}>
        <thead>
          <tr>
            <th style={{ textAlign: 'left', padding: '3px 8px', color: '#888' }}>Métrica</th>
            {c.tickers.map(t => <th key={t} style={{ textAlign: 'right', padding: '3px 8px', color: t === c.principal ? C.warning : '#ccc' }}>{t}</th>)}
          </tr>
        </thead>
        <tbody>
          {c.metricas.map(m => (
            <tr key={m.id}>
              <td style={{ padding: '3px 8px', color: '#aaa' }}>{m.etiqueta} <span style={{ color: '#666' }}>({m.mejor === 'menor' ? 'menor es mejor' : 'mayor es mejor'}{m.en_ranking === false ? ' · no entra al ranking' : ''})</span></td>
              {c.tickers.map(t => {
                const v = m.valores[t]
                return <td key={t} style={{ textAlign: 'right', padding: '3px 8px', color: v === null || v === undefined ? '#555' : m.mejor_ticker === t ? C.success : '#ccc', fontWeight: m.mejor_ticker === t ? 700 : 400 }}>{v === null || v === undefined ? 'sin dato' : m.unidad === 'nivel' ? `${c.paises?.[t]?.codigo ?? '?'} · ${c.paises?.[t]?.nivel ?? '—'}` : `${v.toFixed(2)}${m.unidad === '%' ? '%' : 'x'}`}{v !== null && v !== undefined && m.fuentes?.[t] ? <span style={{ color: '#555', fontSize: 9, marginLeft: 3 }}>{m.fuentes[t] === 'webull' ? 'W' : 'F'}</span> : null}</td>
              })}
            </tr>
          ))}
          <tr>
            <td style={{ padding: '5px 8px', color: '#aaa', borderTop: '1px solid #222' }}>Puntaje de ranking (0 = siempre el mejor)</td>
            {c.tickers.map(t => {
              const p = c.puntajes.find(x => x.ticker === t)
              return <td key={t} style={{ textAlign: 'right', padding: '5px 8px', borderTop: '1px solid #222', color: '#ccc' }}>{p && p.puntaje !== null ? p.puntaje.toFixed(2) : '—'} <span style={{ color: '#666' }}>({p?.metricas_con_dato ?? 0}/{c.metricas.filter(x => x.en_ranking !== false).length})</span></td>
            })}
          </tr>
        </tbody>
      </table>
    </div>
    <div style={{ fontSize: 11, color: '#777', marginTop: 4 }}>Datos de Webull (W) cuando los trae y de Finnhub (F) para lo demás (ROE, deuda/capital y EV/EBITDA necesitan balance); lo que ninguna fuente trae queda «sin dato» y no entra al ranking. Riesgo país (lista fija en conexion/riesgo-pais.ts): bajo/medio/alto, cuenta como una métrica más. Solo informativo: no cambia la decisión de la Oficina.</div>
    {Object.entries(c.paises ?? {}).filter(([, r]) => r.nivel === 'alto' || r.nivel === 'medio').map(([t, r]) => <div key={t} style={{ fontSize: 11, color: r.nivel === 'alto' ? C.danger ?? C.warning : C.warning, marginTop: 3 }}>⚠ {t}: riesgo país {r.nivel} ({r.nombre}){r.motivo ? ` — ${r.motivo}` : ''}</div>)}
    {c.avisos.map((x, i) => <div key={i} style={{ fontSize: 11, color: C.warning, marginTop: 3 }}>• {x}</div>)}
    </>
  )
}
