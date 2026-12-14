'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
import { etiquetaDeCorrida } from '@/lib/oficina/watchlist-motivo'
import { chipRendimiento } from '@/lib/oficina/rendimiento-chip'
import { valuacionDe, dividendoAnualDe } from '@/lib/oficina/conexion/corridas-lectura'
import { iconosPorTicker, type IconoCorrida, type ModoIconos } from '@/lib/oficina/icono-decision'

// Icono de la última corrida de cada ticker (solo lectura, con la sesión del usuario). `recargar()` se llama al terminar una corrida nueva.
export function useIconosCorridas(tickers: string[], modo: ModoIconos = 'abiertos') {
  const [iconos, setIconos] = useState<Record<string, IconoCorrida>>({})
  const [tick, setTick] = useState(0)
  const clave = useMemo(() => Array.from(new Set(tickers.map(t => String(t).toUpperCase()))).sort().join(','), [tickers])
  useEffect(() => {
    if (!clave) { setIconos({}); return }
    let vivo = true
    ;(async () => {
      const { data, error } = await supabase.from('oficina_corridas_historial')
        .select('ticker,decision,iniciada_at,corrida_id,portafolio_codigo,tipo_evaluacion').in('ticker', clave.split(','))
        .not('decision', 'is', null).order('iniciada_at', { ascending: false }).limit(2000)
      if (!vivo || error) return
      const base = iconosPorTicker((data || []) as any[], modo)
      if (!vivo) return
      setIconos(base)
      // v173/v174: de la corrida de cada ticker se leen solo los pedazos que hacen falta (sin traer la corrida entera): la etiqueta de la Watchlist (qué falta o qué bloquea)
      // y el rendimiento anualizado (PCP: precio · PMP: precio y con dividendos · PLP: total con dividendos).
      const ids = Array.from(new Set(Object.values(base).map(v => v.corrida_id).filter((x): x is string => !!x)))
      if (ids.length === 0) return
      const r = await supabase.from('oficina_corridas_historial')
        .select('corrida_id,version,portafolio_codigo,calidad_empresa:referencias->calidad_empresa,valuacion_modelo:referencias->valuacion_modelo,valuacion_informativa:referencias->valuacion_informativa,entrada_pcp:referencias->entrada_pcp,salud_financiera:referencias->salud_financiera,dividendo_pmp:referencias->dividendo_pmp,dividendo_anual:referencias->dividendo_anual')
        .in('corrida_id', ids)
      if (!vivo || r.error || !r.data) return
      const ultima = new Map<string, any>()
      for (const f of r.data as any[]) { const p = ultima.get(f.corrida_id); if (!p || (f.version ?? 0) > (p.version ?? 0)) ultima.set(f.corrida_id, f) }
      const completos: Record<string, IconoCorrida> = {}
      for (const [t, v] of Object.entries(base)) {
        const f = v.corrida_id ? ultima.get(v.corrida_id) : null
        if (!f) { completos[t] = v; continue }
        const val = valuacionDe({ valuacion_modelo: f.valuacion_modelo ?? undefined, valuacion_informativa: f.valuacion_informativa ?? undefined })
        const chip = chipRendimiento(f.portafolio_codigo, val?.ganancia_anualizada_pct ?? null, dividendoAnualDe({ dividendo_anual: f.dividendo_anual ?? undefined })?.pct ?? null)
        completos[t] = { ...v, etiqueta: modo === 'watchlist' ? etiquetaDeCorrida(v.decision, f.portafolio_codigo ?? null, f) : null, rendimiento: chip }
      }
      setIconos(completos)
    })()
    return () => { vivo = false }
  }, [clave, tick, modo])
  const recargar = useCallback(() => setTick(t => t + 1), [])
  return { iconos, recargar }
}
