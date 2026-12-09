'use client'
import { Lock } from 'lucide-react'
import { mostrarSinRecompras } from '@/lib/oficina/marca-sin-recompras'

// Distintivo para Trades abiertos: TP1, TP2 y TP3 llenos = ya no hay más recompras (PCP y PMP).
export default function BadgeSinRecompras({ trade, portafolio }: {
  trade: { take_profit_1?: unknown; take_profit_2?: unknown; take_profit_3?: unknown }
  portafolio?: string | null
}) {
  if (!mostrarSinRecompras(trade, portafolio)) return null
  return (
    <span
      title="TP1, TP2 y TP3 llenos: ya no hay más recompras"
      style={{ display: 'inline-flex', alignItems: 'center', gap: 3, marginLeft: 6, padding: '1px 6px', borderRadius: 4, border: '1px solid #ef4444', color: '#ef4444', fontSize: 9, fontWeight: 800, letterSpacing: 0.4, whiteSpace: 'nowrap' }}
    >
      <Lock size={9} /> SIN RECOMPRAS
    </span>
  )
}
