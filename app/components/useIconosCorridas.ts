'use client'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '@/lib/supabase'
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
    })()
    return () => { vivo = false }
  }, [clave, tick, modo])
  const recargar = useCallback(() => setTick(t => t + 1), [])
  return { iconos, recargar }
}
