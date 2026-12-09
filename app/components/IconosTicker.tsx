'use client'
import { Lock, Check, TriangleAlert, X } from 'lucide-react'
import { mostrarSinRecompras } from '@/lib/oficina/marca-sin-recompras'
import type { IconoDecision } from '@/lib/oficina/icono-decision'

const INFO: Record<IconoDecision, { titulo: string; color: string; Icono: any }> = {
  candado:        { titulo: 'Última corrida: NO COMPRAR / NO RECOMPRAR', color: '#ef4444', Icono: Lock },
  check_verde:    { titulo: 'Última corrida: COMPRAR / RECOMPRAR', color: '#22c55e', Icono: Check },
  check_amarillo: { titulo: 'Última corrida: MANTENER', color: '#eab308', Icono: Check },
  triangulo:      { titulo: 'Última corrida: MANTENER BAJO VIGILANCIA', color: '#eab308', Icono: TriangleAlert },
  tacha:          { titulo: 'Última corrida: VENDER / REDUCIR', color: '#ef4444', Icono: X },
}

const caja: React.CSSProperties = { display: 'inline-flex', verticalAlign: 'middle', marginLeft: 4 }

// Iconos junto al ticker: decisión de la última corrida + candado si TP1, TP2 y TP3 están llenos (PCP/PMP: ya no hay recompras).
export default function IconosTicker({ trade, portafolio, icono }: {
  trade: { take_profit_1?: unknown; take_profit_2?: unknown; take_profit_3?: unknown }
  portafolio?: string | null
  icono?: IconoDecision | null
}) {
  const sinRecompras = mostrarSinRecompras(trade, portafolio)
  const d = icono ? INFO[icono] : null
  return (
    <>
      {d && <span title={d.titulo} aria-label={d.titulo} style={{ ...caja, color: d.color }}><d.Icono size={12} strokeWidth={3} /></span>}
      {sinRecompras && icono !== 'candado' && (
        <span title="TP1, TP2 y TP3 llenos: ya no hay más recompras" aria-label="Sin recompras" style={{ ...caja, color: '#ef4444' }}><Lock size={11} /></span>
      )}
    </>
  )
}
