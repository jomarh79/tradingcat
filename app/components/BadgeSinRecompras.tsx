'use client'
import { Lock } from 'lucide-react'
import { mostrarSinRecompras } from '@/lib/oficina/marca-sin-recompras'

// Distintivo para Trades abiertos: TP1, TP2 y TP3 llenos = ya no hay más recompras (PCP y PMP). Solo el candado.
export default function BadgeSinRecompras({ trade, portafolio }: {
  trade: { take_profit_1?: unknown; take_profit_2?: unknown; take_profit_3?: unknown }
  portafolio?: string | null
}) {
  if (!mostrarSinRecompras(trade, portafolio)) return null
  return (
    <span title="TP1, TP2 y TP3 llenos: ya no hay más recompras" aria-label="Sin recompras" style={{ display: 'inline-flex', verticalAlign: 'middle', marginLeft: 4, color: '#ef4444' }}>
      <Lock size={11} />
    </span>
  )
}
