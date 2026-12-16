// Herramientas de dibujo para la gráfica: rayo (línea de tendencia), canal paralelo y gaps automáticos.
// Todo se pinta como un "primitive" pegado a la serie de velas, así se mueve y escala junto con la gráfica.
import type {
  IChartApi,
  ISeriesApi,
  ISeriesPrimitive,
  IPrimitivePaneView,
  IPrimitivePaneRenderer,
  SeriesAttachedParameter,
  SeriesType,
  Time,
} from 'lightweight-charts'
import type { CanvasRenderingTarget2D } from 'fancy-canvas'

export type Tool = 'none' | 'ray' | 'channel' | 'erase'

// Un punto del dibujo: la vela (tiempo) y el precio donde se tocó
export type Anchor = { time: Time; price: number }

export type Drawing =
  | { id: string; kind: 'ray'; p1: Anchor; p2: Anchor }
  | { id: string; kind: 'channel'; p1: Anchor; p2: Anchor; p3: Anchor }

export type Gap = { time: Time; top: number; bottom: number; up: boolean; pct: number }

export const RAY_COLOR = '#00bfff'
export const CHANNEL_COLOR = '#a78bfa'
const GAP_UP = '34,197,94'
const GAP_DOWN = '244,63,94'

/* ─────────────────────────────────────────────────────────────
   GAPS AUTOMÁTICOS
   Gap alcista: el mínimo de la vela queda por encima del máximo de la anterior. Gap bajista: al revés.
   Solo cuentan los de al menos `minPct` %. Si el precio ya entró en el hueco, solo queda la parte sin cubrir;
   si lo cubrió por completo, desaparece.
───────────────────────────────────────────────────────────── */

type Candle = { time: Time; open: number; high: number; low: number; close: number }

// Tiempo de la librería (segundos, 'aaaa-mm-dd' o {year,month,day}) → milisegundos
function timeToMs(t: Time): number {
  if (typeof t === 'number') return t * 1000
  if (typeof t === 'string') return Date.parse(t.split('T')[0].split(' ')[0] + 'T00:00:00Z')
  return Date.UTC(t.year, t.month - 1, t.day)
}

// maxAgeYears: los gaps más viejos que eso ya no se muestran (contados desde hoy)
export function detectGaps(candles: Candle[], minPct = 1, maxCount = 30, maxAgeYears = 2): Gap[] {
  const out: Gap[] = []
  const cutoff = new Date()
  cutoff.setFullYear(cutoff.getFullYear() - maxAgeYears)
  const cutoffMs = cutoff.getTime()
  for (let i = 1; i < candles.length; i++) {
    if (timeToMs(candles[i].time) < cutoffMs) continue
    const prev = candles[i - 1]
    const c = candles[i]
    let up: boolean
    let top: number
    let bottom: number
    if (c.low > prev.high) { up = true; bottom = prev.high; top = c.low }
    else if (c.high < prev.low) { up = false; top = prev.low; bottom = c.high }
    else continue

    const pct = ((top - bottom) / (up ? bottom : top)) * 100
    if (!(pct >= minPct)) continue

    let filled = false
    for (let j = i + 1; j < candles.length; j++) {
      const n = candles[j]
      if (up) {
        if (n.low <= bottom) { filled = true; break }
        if (n.low < top) top = n.low
      } else {
        if (n.high >= top) { filled = true; break }
        if (n.high > bottom) bottom = n.high
      }
    }
    if (!filled) out.push({ time: c.time, top, bottom, up, pct })
  }
  return out.slice(-maxCount)
}

/* ─────────────────────────────────────────────────────────────
   PRIMITIVE
───────────────────────────────────────────────────────────── */

type Pt = { x: number; y: number }
type Seg = { x1: number; y1: number; x2: number; y2: number }
type Lines = { base: Seg; par: Seg | null }

// Distancia de un punto a un rayo que sale de (x1,y1) hacia (x2,y2) y sigue de largo
function distToRay(px: number, py: number, s: Seg): number {
  const dx = s.x2 - s.x1
  const dy = s.y2 - s.y1
  const len2 = dx * dx + dy * dy || 1
  const t = Math.max(0, ((px - s.x1) * dx + (py - s.y1) * dy) / len2)
  return Math.hypot(px - (s.x1 + t * dx), py - (s.y1 + t * dy))
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  drawings: Drawing[] = []
  gaps: Gap[] = []
  pending: Anchor[] = []
  preview: Anchor | null = null
  pendingTool: Tool = 'none'

  private _chart: IChartApi | null = null
  private _series: ISeriesApi<SeriesType, Time> | null = null
  private _requestUpdate: (() => void) | null = null
  private _width = 0
  private _views: IPrimitivePaneView[]

  constructor() {
    const renderer: IPrimitivePaneRenderer = {
      draw: (target: CanvasRenderingTarget2D) => this._draw(target),
    }
    this._views = [{ zOrder: () => 'top', renderer: () => renderer }]
  }

  attached(p: SeriesAttachedParameter<Time>): void {
    this._chart = p.chart as IChartApi
    this._series = p.series as ISeriesApi<SeriesType, Time>
    this._requestUpdate = p.requestUpdate
  }

  detached(): void {
    this._chart = null
    this._series = null
    this._requestUpdate = null
  }

  paneViews(): readonly IPrimitivePaneView[] { return this._views }
  updateAllViews(): void { /* se calcula todo al dibujar */ }
  refresh(): void { this._requestUpdate?.() }

  // Devuelve el id del dibujo más cercano al punto (en píxeles), o null si no hay ninguno cerca
  findNear(x: number, y: number, tolerance = 12): string | null {
    let best: { id: string; d: number } | null = null
    for (const d of this.drawings) {
      const ln = this._lines(d.p1, d.p2, d.kind === 'channel' ? d.p3 : null)
      if (!ln) continue
      let dist = distToRay(x, y, ln.base)
      if (ln.par) dist = Math.min(dist, distToRay(x, y, ln.par))
      if (dist <= tolerance && (!best || dist < best.d)) best = { id: d.id, d: dist }
    }
    return best ? best.id : null
  }

  private _xy(a: Anchor): Pt | null {
    if (!this._chart || !this._series) return null
    const x = this._chart.timeScale().timeToCoordinate(a.time)
    const y = this._series.priceToCoordinate(a.price)
    return x == null || y == null ? null : { x: x as number, y: y as number }
  }

  // Línea base (y la paralela si hay tercer punto), siempre extendida hacia la derecha
  private _lines(p1: Anchor, p2: Anchor, p3: Anchor | null): Lines | null {
    const a = this._xy(p1)
    const b = this._xy(p2)
    if (!a || !b || a.x === b.x) return null
    const [l, r] = a.x < b.x ? [a, b] : [b, a]
    const m = (r.y - l.y) / (r.x - l.x)
    const xe = Math.max(this._width, r.x) + 1
    const base: Seg = { x1: l.x, y1: l.y, x2: xe, y2: l.y + m * (xe - l.x) }
    let par: Seg | null = null
    if (p3) {
      const c = this._xy(p3)
      if (c) {
        const dy = c.y - (l.y + m * (c.x - l.x))
        par = { x1: l.x, y1: l.y + dy, x2: xe, y2: base.y2 + dy }
      }
    }
    return { base, par }
  }

  private _draw(target: CanvasRenderingTarget2D): void {
    target.useMediaCoordinateSpace(({ context: ctx, mediaSize }) => {
      if (!this._chart || !this._series) return
      this._width = mediaSize.width

      // 1) Gaps
      for (const g of this.gaps) {
        const x0 = this._chart.timeScale().timeToCoordinate(g.time)
        const yTop = this._series.priceToCoordinate(g.top)
        const yBot = this._series.priceToCoordinate(g.bottom)
        if (x0 == null || yTop == null || yBot == null) continue
        const left = Math.max(x0 as number, 0)
        const rgb = g.up ? GAP_UP : GAP_DOWN
        ctx.fillStyle = `rgba(${rgb},0.16)`
        ctx.fillRect(left, yTop as number, mediaSize.width - left, (yBot as number) - (yTop as number))
        ctx.strokeStyle = `rgba(${rgb},0.55)`
        ctx.lineWidth = 1
        ctx.beginPath()
        ctx.moveTo(left, yTop as number); ctx.lineTo(mediaSize.width, yTop as number)
        ctx.moveTo(left, yBot as number); ctx.lineTo(mediaSize.width, yBot as number)
        ctx.stroke()
        ctx.fillStyle = `rgba(${rgb},0.95)`
        ctx.font = '10px sans-serif'
        ctx.fillText(`Gap ${g.up ? '▲' : '▼'} ${g.pct.toFixed(1)}%`, left + 4, (yTop as number) + 11)
      }

      // 2) Dibujos guardados
      for (const d of this.drawings) {
        const ln = this._lines(d.p1, d.p2, d.kind === 'channel' ? d.p3 : null)
        if (ln) this._paint(ctx, ln, d.kind === 'channel' ? CHANNEL_COLOR : RAY_COLOR, 1)
      }

      // 3) Vista previa mientras se colocan los puntos (la línea sigue al cursor)
      if (this.pending.length > 0 && this.preview && this.pendingTool !== 'none' && this.pendingTool !== 'erase') {
        const p1 = this.pending[0]
        const p2 = this.pending.length >= 2 ? this.pending[1] : this.preview
        const p3 = this.pendingTool === 'channel' && this.pending.length >= 2 ? this.preview : null
        const ln = this._lines(p1, p2, p3)
        if (ln) this._paint(ctx, ln, this.pendingTool === 'channel' ? CHANNEL_COLOR : RAY_COLOR, 0.6)
      }
    })
  }

  private _paint(ctx: CanvasRenderingContext2D, ln: Lines, color: string, alpha: number): void {
    ctx.save()
    ctx.globalAlpha = alpha
    if (ln.par) {
      // Relleno entre las dos paralelas
      ctx.fillStyle = color
      ctx.globalAlpha = alpha * 0.12
      ctx.beginPath()
      ctx.moveTo(ln.base.x1, ln.base.y1)
      ctx.lineTo(ln.base.x2, ln.base.y2)
      ctx.lineTo(ln.par.x2, ln.par.y2)
      ctx.lineTo(ln.par.x1, ln.par.y1)
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = alpha
    }
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(ln.base.x1, ln.base.y1)
    ctx.lineTo(ln.base.x2, ln.base.y2)
    if (ln.par) {
      ctx.moveTo(ln.par.x1, ln.par.y1)
      ctx.lineTo(ln.par.x2, ln.par.y2)
    }
    ctx.stroke()
    if (ln.par) {
      // Línea media punteada
      ctx.setLineDash([5, 5])
      ctx.lineWidth = 1
      ctx.beginPath()
      ctx.moveTo(ln.base.x1, (ln.base.y1 + ln.par.y1) / 2)
      ctx.lineTo(ln.base.x2, (ln.base.y2 + ln.par.y2) / 2)
      ctx.stroke()
    }
    ctx.restore()
  }
}