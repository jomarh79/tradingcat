// Herramientas de dibujo para la gráfica: rayo, canal paralelo, triángulo, hombro-cabeza-hombro, regla de medición y gaps automáticos.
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

export type Tool = 'none' | 'ray' | 'channel' | 'wedge' | 'hs' | 'fib' | 'arrow' | 'double' | 'measure' | 'erase'

// Cuántos puntos se tocan para terminar cada dibujo
export const POINTS_NEEDED: Record<'ray' | 'channel' | 'wedge' | 'hs' | 'fib' | 'arrow' | 'double', number> = { ray: 2, channel: 3, wedge: 4, hs: 5, fib: 2, arrow: 2, double: 3 }

// Un punto del dibujo: la vela (tiempo) y el precio donde se tocó
export type Anchor = { time: Time; price: number }

export type Drawing =
  | { id: string; kind: 'ray'; p1: Anchor; p2: Anchor }
  | { id: string; kind: 'channel'; p1: Anchor; p2: Anchor; p3: Anchor }
  | { id: string; kind: 'triangle'; p1: Anchor; p2: Anchor; p3: Anchor; label?: string }
  // Cuña: dos líneas de tendencia (p1-p2 y p3-p4) que convergen. bull = alcista (cae y rompe hacia arriba)
  | { id: string; kind: 'wedge'; p1: Anchor; p2: Anchor; p3: Anchor; p4: Anchor; bull: boolean }
  // Hombro izquierdo, valle, cabeza, valle, hombro derecho
  | { id: string; kind: 'hs'; pts: Anchor[] }
  // Retroceso de Fibonacci: 0 en el 2.º punto, 1 en el 1.er punto
  | { id: string; kind: 'fib'; p1: Anchor; p2: Anchor }
  // Flecha libre: sirve para trasladar una altura (p. ej. la apertura de una cuña) al punto de ruptura. Verde si sube, roja si baja; muestra % y $.
  | { id: string; kind: 'arrow'; p1: Anchor; p2: Anchor }
  // Doble piso / doble techo: extremo 1, pico (o valle) intermedio = línea de cuello, extremo 2. Piso (verde) si el punto del medio está arriba; techo (rojo) si está abajo.
  | { id: string; kind: 'double'; p1: Anchor; p2: Anchor; p3: Anchor }

export type Gap = { time: Time; top: number; bottom: number; up: boolean; pct: number }

export type Measure = { p1: Anchor; p2: Anchor; label: string }

export const RAY_COLOR = '#00bfff'
export const CHANNEL_COLOR = '#a78bfa'
export const TRIANGLE_COLOR = '#fbbf24'
export const HS_COLOR = '#f472b6'
export const FIB_COLOR = '#38bdf8'
export const WEDGE_COLOR = '#e5e7eb' // blanco: no se confunde con verde/rojo/amarillo de velas, TP, SL y posición
export const FIB_LEVELS: { r: number; color: string }[] = [
  { r: 0, color: '#9ca3af' }, { r: 0.236, color: '#38bdf8' }, { r: 0.382, color: '#a78bfa' }, { r: 0.5, color: '#e5e7eb' },
  { r: 0.618, color: '#f0abfc' }, { r: 0.786, color: '#22d3ee' }, { r: 1, color: '#9ca3af' },
]
// Verde = alcista, rojo = bajista; la intensidad distingue la figura (canal suave, cuña media, H-C-H fuerte)
const GAP_UP = '34,197,94'    // regla de medición: sube = verde
const GAP_DOWN = '244,63,94'  // regla de medición: baja = rojo
// Gaps con los colores invertidos: el alcista (queda debajo del precio, como soporte por rellenar) va en rojo y el bajista en verde
const GAP_ALCISTA_RGB = '244,63,94'
const GAP_BAJISTA_RGB = '34,197,94'
const CHANNEL_UP = '#86efac'
const CHANNEL_DOWN = '#fda4af'
const WEDGE_BULL = '#22c55e'
const WEDGE_BEAR = '#f43f5e'
const HS_BULL = '#16a34a'   // H-C-H invertido (alcista)
const HS_BEAR = '#dc2626'   // H-C-H normal (bajista)
const DOUBLE_BOTTOM = '#22c55e' // doble piso (alcista)
const DOUBLE_TOP = '#ef4444'    // doble techo (bajista)
// Golden pocket de Fibonacci: entre 0.618 y 0.65
const GOLDEN_POCKET: [number, number] = [0.618, 0.65]
const GOLDEN_COLOR = '#facc15'

// Tiempo de la librería (segundos, 'aaaa-mm-dd' o {year,month,day}) → milisegundos
export function timeToMs(t: Time): number {
  if (typeof t === 'number') return t * 1000
  if (typeof t === 'string') return Date.parse(t.split('T')[0].split(' ')[0] + 'T00:00:00Z')
  return Date.UTC(t.year, t.month - 1, t.day)
}

export type DrawTool = keyof typeof POINTS_NEEDED

// Convierte los puntos tocados en el dibujo final (también sirve para la vista previa)
export function buildDrawing(t: DrawTool, pts: Anchor[], id = ''): Drawing | null {
  if (pts.length < POINTS_NEEDED[t]) return null
  const [a, b, c, d] = pts
  switch (t) {
    case 'ray': return { id, kind: 'ray', p1: a, p2: b }
    case 'channel': return { id, kind: 'channel', p1: a, p2: b, p3: c }
    case 'fib': return { id, kind: 'fib', p1: a, p2: b }
    case 'arrow': return { id, kind: 'arrow', p1: a, p2: b }
    case 'double': return { id, kind: 'double', p1: a, p2: b, p3: c }
    case 'hs': return { id, kind: 'hs', pts: pts.slice(0, 5) }
    // Cuña: dos líneas de tendencia. Si suben (cuña ascendente) es bajista; si bajan (cuña descendente) es alcista.
    case 'wedge': {
      const slope = (u: Anchor, v: Anchor) => (timeToMs(v.time) >= timeToMs(u.time) ? v.price - u.price : u.price - v.price)
      // Orden de toques: 1 y 3 forman una línea; 2 y 4 forman la otra
      return { id, kind: 'wedge', bull: slope(a, c) + slope(b, d) < 0, p1: a, p2: c, p3: b, p4: d }
    }
  }
}

/* ─────────────────────────────────────────────────────────────
   GAPS AUTOMÁTICOS
   Gap alcista: el mínimo de la vela queda por encima del máximo de la anterior. Gap bajista: al revés.
   Solo cuentan los de al menos `minPct` %. Si el precio ya entró en el hueco, solo queda la parte sin cubrir;
   si lo cubrió por completo, desaparece. Los de más de `maxAgeYears` años no se muestran.
───────────────────────────────────────────────────────────── */

type Candle = { time: Time; open: number; high: number; low: number; close: number }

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
   PULLBACK
   Ruptura = dos cierres seguidos al otro lado de la línea (se toma la última ruptura). Después, el precio debe alejarse al menos
   `minMovePct` de la línea (por su mecha) y luego volver a tocarla (±1 %): eso es el retest. «En curso» = la última vela sigue tocando la línea.
───────────────────────────────────────────────────────────── */

export type PullbackInfo = { broke: number; dir: 1 | -1; max: number | null; retest: number | null; active: boolean }

// Devuelve posiciones (índices de vela). `lineAt(i)` es el precio de la línea en la vela i; `startL` es la vela donde empieza la línea.
export function detectPullback(
  hl: { high: number; low: number; close: number }[],
  lineAt: (i: number) => number,
  startL: number,
  minMovePct = 3,
): PullbackInfo | null {
  const n = hl.length
  if (n < 3) return null
  const sideOf = (i: number): number => {
    const c = hl[i].close
    if (!Number.isFinite(c)) return 0
    const l = lineAt(i)
    return c > l ? 1 : c < l ? -1 : 0
  }
  let i0 = Math.max(0, Math.ceil(startL))
  let side = 0
  for (; i0 < n && side === 0; i0++) side = sideOf(i0)
  if (side === 0) return null

  let brk = -1
  let dir: 1 | -1 = 1
  for (let i = i0; i < n - 1; i++) {
    if (sideOf(i) === -side && sideOf(i + 1) === -side) {
      brk = i
      dir = (-side) as 1 | -1
      side = -side
      i++
    }
  }
  if (brk < 0) return null

  const touches = (i: number) => {
    const l = lineAt(i)
    return hl[i].low <= l * 1.01 && hl[i].high >= l * 0.99
  }
  const need = minMovePct / 100
  let maxExc = 0
  let maxIdx = -1
  let retest = -1
  for (let j = brk; j < n; j++) {
    if (maxExc >= need && touches(j)) { retest = j; break }
    const l = lineAt(j)
    const exc = dir === 1 ? (hl[j].high - l) / l : (l - hl[j].low) / l
    if (exc > maxExc) { maxExc = exc; maxIdx = j }
  }
  return {
    broke: brk,
    dir,
    max: maxExc >= need ? maxIdx : null,
    retest: retest >= 0 ? retest : null,
    active: retest >= 0 && touches(n - 1),
  }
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

// Distancia de un punto a un segmento (hasta donde termina)
function distToSeg(px: number, py: number, a: Pt, b: Pt): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const len2 = dx * dx + dy * dy || 1
  const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (py - a.y) * dy) / len2))
  return Math.hypot(px - (a.x + t * dx), py - (a.y + t * dy))
}

export class DrawingsPrimitive implements ISeriesPrimitive<Time> {
  drawings: Drawing[] = []
  gaps: Gap[] = []
  pending: Anchor[] = []
  preview: Anchor | null = null
  pendingTool: Tool = 'none'
  measure: Measure | null = null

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
      const dist = this._distance(d, x, y)
      if (dist != null && dist <= tolerance && (!best || dist < best.d)) best = { id: d.id, d: dist }
    }
    return best ? best.id : null
  }

  // Id de la flecha más cercana al punto (para arrastrarla), o null
  findArrowNear(x: number, y: number, tolerance = 14): string | null {
    let best: { id: string; d: number } | null = null
    for (const d of this.drawings) {
      if (d.kind !== 'arrow') continue
      const a = this._xy(d.p1)
      const b = this._xy(d.p2)
      if (!a || !b) continue
      const dist = distToSeg(x, y, a, b)
      if (dist <= tolerance && (!best || dist < best.d)) best = { id: d.id, d: dist }
    }
    return best ? best.id : null
  }

  // Mueve una flecha dx/dy píxeles conservando su largo y su altura (se calcula siempre desde la posición original)
  translateArrow(base: { p1: Anchor; p2: Anchor }, dx: number, dy: number): { p1: Anchor; p2: Anchor } | null {
    if (!this._series) return null
    const mv = (a: Anchor): Anchor | null => {
      const q = this._xy(a)
      if (!q) return null
      const time = this.xToTime(q.x + dx)
      const price = this._series!.coordinateToPrice(q.y + dy)
      return time && price != null ? { time, price: price as number } : null
    }
    const p1 = mv(base.p1)
    const p2 = mv(base.p2)
    return p1 && p2 ? { p1, p2 } : null
  }

  private _distance(d: Drawing, x: number, y: number): number | null {
    if (d.kind === 'ray' || d.kind === 'channel') {
      const ln = this._lines(d.p1, d.p2, d.kind === 'channel' ? d.p3 : null)
      if (!ln) return null
      let dist = distToRay(x, y, ln.base)
      if (ln.par) dist = Math.min(dist, distToRay(x, y, ln.par))
      return dist
    }
    if (d.kind === 'wedge') {
      const g = this._wedgeGeom(d)
      if (!g) return null
      const end = (p: Pt) => g.apex ?? p
      return Math.min(
        distToSeg(x, y, g.a1, end(g.a2)), distToSeg(x, y, g.b1, end(g.b2)), distToSeg(x, y, g.a1, g.b1),
        g.apex ? Infinity : distToSeg(x, y, g.a2, g.b2),
      )
    }
    if (d.kind === 'arrow') {
      const a = this._xy(d.p1)
      const b = this._xy(d.p2)
      return a && b ? distToSeg(x, y, a, b) : null
    }
    if (d.kind === 'double') {
      const g = this._doubleGeom(d)
      if (!g) return null
      const right = Math.max(this._width, g.q3.x) + 1
      return Math.min(
        distToSeg(x, y, g.q1, g.q2), distToSeg(x, y, g.q2, g.q3),
        distToSeg(x, y, { x: g.q1.x, y: g.neckY }, { x: right, y: g.neckY }),
        distToSeg(x, y, { x: g.q3.x, y: g.targetY }, { x: right, y: g.targetY }),
      )
    }
    if (d.kind === 'fib') {
      const a = this._xy(d.p1)
      const b = this._xy(d.p2)
      if (!a || !b) return null
      let best = Infinity
      for (const lv of FIB_LEVELS) {
        const ly = b.y + (a.y - b.y) * lv.r
        if (x >= Math.min(a.x, b.x) - 12) best = Math.min(best, Math.abs(y - ly))
      }
      return best
    }
    const pts = this._poly(d.kind === 'triangle' ? [d.p1, d.p2, d.p3] : d.pts)
    if (!pts) return null
    let dist = Infinity
    const n = d.kind === 'triangle' ? pts.length : pts.length - 1 // el triángulo se cierra, el hombro-cabeza-hombro no
    for (let i = 0; i < n; i++) dist = Math.min(dist, distToSeg(x, y, pts[i], pts[(i + 1) % pts.length]))
    if (d.kind === 'hs' && pts.length === 5) {
      const neck = this._neckline(pts)
      if (neck) dist = Math.min(dist, distToRay(x, y, neck))
    }
    return dist
  }

  // Velas del gráfico: sirven para poder dibujar más allá de la última vela (a la derecha)
  private _lastIdx = -1
  private _lastMs = 0
  private _barMs = 86400000
  private _lastTime: Time | null = null

  private _hl: { high: number; low: number; close: number }[] = []
  private _times: Time[] = []
  private _touchCache = new Map<string, { start: Time; base: number; par: number | null } | null>()

  setCandles(candles: { time: Time; high?: number; low?: number; close?: number }[]): void {
    const n = candles.length
    this._hl = candles.map(c => ({ high: Number(c.high), low: Number(c.low), close: Number(c.close) }))
    this._times = candles.map(c => c.time)
    this._touchCache.clear()
    this._lastIdx = n - 1
    if (n === 0) return
    this._lastTime = candles[n - 1].time
    this._lastMs = timeToMs(this._lastTime)
    const diffs: number[] = []
    for (let i = Math.max(1, n - 20); i < n; i++) diffs.push(timeToMs(candles[i].time) - timeToMs(candles[i - 1].time))
    diffs.sort((a, b) => a - b)
    if (diffs.length) this._barMs = Math.max(diffs[Math.floor(diffs.length / 2)], 1)
  }

  private _fromMs(ms: number): Time {
    const lt = this._lastTime
    if (typeof lt === 'number') return Math.round(ms / 1000) as unknown as Time
    if (typeof lt === 'string') return new Date(ms).toISOString().slice(0, 10) as unknown as Time
    const d = new Date(ms)
    return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() } as unknown as Time
  }

  // Posición horizontal (x en píxeles) → tiempo; si cae a la derecha de la última vela, lo calcula con el ancho de vela
  xToTime(x: number): Time | null {
    if (!this._chart) return null
    const ts = this._chart.timeScale()
    const t = ts.coordinateToTime(x)
    if (t != null) return t
    const L = ts.coordinateToLogical(x)
    if (L == null || this._lastIdx < 0) return null
    if ((L as number) > this._lastIdx) return this._fromMs(this._lastMs + ((L as number) - this._lastIdx) * this._barMs)
    return null
  }

  // Tiempo → posición lógica (número de vela, con decimales si está a la derecha de la última)
  logicalOf(t: Time): number | null {
    if (!this._chart) return null
    if (this._lastIdx >= 0 && timeToMs(t) > this._lastMs) return this._lastIdx + (timeToMs(t) - this._lastMs) / this._barMs
    const i = this._chart.timeScale().timeToIndex(t, true)
    return i == null ? null : (i as number)
  }

  private _x(t: Time): number | null {
    if (!this._chart) return null
    const ts = this._chart.timeScale()
    const x = ts.timeToCoordinate(t)
    if (x != null) return x as number
    const L = this.logicalOf(t)
    if (L == null) return null
    const c = ts.logicalToCoordinate(L as any)
    return c == null ? null : (c as number)
  }

  private _xy(a: Anchor): Pt | null {
    if (!this._chart || !this._series) return null
    const x = this._x(a.time)
    const y = this._series.priceToCoordinate(a.price)
    return x == null || y == null ? null : { x: x as number, y: y as number }
  }

  private _poly(anchors: Anchor[]): Pt[] | null {
    const out: Pt[] = []
    for (const a of anchors) {
      const p = this._xy(a)
      if (!p) return null
      out.push(p)
    }
    return out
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

  // Línea de cuello del hombro-cabeza-hombro: por los dos valles (puntos 2 y 4), hacia la derecha
  private _neckline(pts: Pt[]): Seg | null {
    const a = pts[1]
    const b = pts[3]
    if (!a || !b || a.x === b.x) return null
    const [l, r] = a.x < b.x ? [a, b] : [b, a]
    const m = (r.y - l.y) / (r.x - l.x)
    const xe = Math.max(this._width, r.x) + 1
    return { x1: l.x, y1: l.y, x2: xe, y2: l.y + m * (xe - l.x) }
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
        const rgb = g.up ? GAP_ALCISTA_RGB : GAP_BAJISTA_RGB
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
      for (const d of this.drawings) this._paintDrawing(ctx, d, 1)

      // 3) Vista previa mientras se colocan los puntos (la línea sigue al cursor)
      if (this.pending.length > 0 && this.preview && this.pendingTool !== 'none' && this.pendingTool !== 'erase' && this.pendingTool !== 'measure') {
        const pts = [...this.pending, this.preview]
        const t = this.pendingTool as DrawTool
        const full = buildDrawing(t, pts)
        if (full) this._paintDrawing(ctx, full, 0.6)
        else if (t === 'wedge') {
          this._paintPolyline(ctx, [pts[0], pts[1]], WEDGE_COLOR, 0.6)
          if (pts.length >= 3) this._paintPolyline(ctx, [pts[0], pts[2]], WEDGE_COLOR, 0.6)
        }
        else this._paintPolyline(ctx, pts, t === 'hs' ? HS_COLOR : t === 'channel' ? CHANNEL_COLOR : t === 'ray' ? RAY_COLOR : TRIANGLE_COLOR, 0.6)
      }

      // 3b) Puntos ya tocados: círculos numerados (en H-C-H también dice qué es cada uno)
      if (this.pending.length > 0 && (this.pendingTool !== 'none' && this.pendingTool !== 'erase' && this.pendingTool !== 'measure')) {
        const roles = this.pendingTool === 'hs' ? ['Hombro izq.', 'Valle', 'Cabeza', 'Valle', 'Hombro der.'] : []
        this.pending.forEach((a, i) => {
          const q = this._xy(a)
          if (!q) return
          ctx.save()
          ctx.fillStyle = HS_COLOR
          ctx.beginPath(); ctx.arc(q.x, q.y, 9, 0, Math.PI * 2); ctx.fill()
          ctx.fillStyle = '#000'
          ctx.font = 'bold 11px sans-serif'
          ctx.textAlign = 'center'
          ctx.fillText(String(i + 1), q.x, q.y + 4)
          if (roles[i]) {
            ctx.fillStyle = HS_COLOR
            ctx.font = 'bold 10px sans-serif'
            ctx.fillText(roles[i], q.x, q.y - 14)
          }
          ctx.restore()
        })
      }

      // 4) Regla de medición (temporal)
      if (this.measure) this._paintMeasure(ctx, this.measure, mediaSize.width)
    })
  }

  // Puntos de la cuña en píxeles + el vértice donde se cruzan las dos líneas (si convergen hacia la derecha)
  private _wedgeGeom(d: Extract<Drawing, { kind: 'wedge' }>): { a1: Pt; a2: Pt; b1: Pt; b2: Pt; apex: Pt | null } | null {
    const q = this._poly([d.p1, d.p2, d.p3, d.p4])
    if (!q) return null
    const [a1, a2] = q[0].x <= q[1].x ? [q[0], q[1]] : [q[1], q[0]]
    const [b1, b2] = q[2].x <= q[3].x ? [q[2], q[3]] : [q[3], q[2]]
    let apex: Pt | null = null
    if (a2.x !== a1.x && b2.x !== b1.x) {
      const mA = (a2.y - a1.y) / (a2.x - a1.x)
      const mB = (b2.y - b1.y) / (b2.x - b1.x)
      if (Math.abs(mA - mB) > 1e-9) {
        const x = (b1.y - a1.y + mA * a1.x - mB * b1.x) / (mA - mB)
        if (x > Math.max(a2.x, b2.x) && x < 50000) apex = { x, y: a1.y + mA * (x - a1.x) }
      }
    }
    return { a1, a2, b1, b2, apex }
  }

  // Cuenta los toques de una línea (y de su paralela en el canal). Una vela toca si su rango [mínimo, máximo] llega a ±1 % del precio de la línea
  // en esa vela. Va desde el punto inicial (el más a la izquierda) hasta la última vela; velas seguidas pegadas a la línea cuentan como un solo toque.
  private _touches(p1: Anchor, p2: Anchor, p3: Anchor | null): { start: Time; base: number; par: number | null } | null {
    if (!this._hl.length) return null
    const key = `${String(p1.time)}|${p1.price}|${String(p2.time)}|${p2.price}|${p3 ? `${String(p3.time)}|${p3.price}` : ''}`
    if (this._touchCache.has(key)) return this._touchCache.get(key)!
    const L1 = this.logicalOf(p1.time)
    const L2 = this.logicalOf(p2.time)
    let out: { start: Time; base: number; par: number | null } | null = null
    if (L1 != null && L2 != null && L1 !== L2) {
      const [a, b] = L1 < L2 ? [{ L: L1, p: p1 }, { L: L2, p: p2 }] : [{ L: L2, p: p2 }, { L: L1, p: p1 }]
      const slope = (b.p.price - a.p.price) / (b.L - a.L)
      const baseAt = (L: number) => a.p.price + slope * (L - a.L)
      let offset: number | null = null
      if (p3) {
        const L3 = this.logicalOf(p3.time)
        if (L3 != null) offset = p3.price - baseAt(L3)
      }
      const count = (off: number): number => {
        let n = 0
        let inTouch = false
        for (let i = Math.max(0, Math.ceil(a.L)); i < this._hl.length; i++) {
          const { high, low } = this._hl[i]
          const line = baseAt(i) + off
          const touching = Number.isFinite(high) && Number.isFinite(low) && low <= line * 1.01 && high >= line * 0.99
          if (touching && !inTouch) n++
          inTouch = touching
        }
        return n
      }
      out = { start: a.p.time, base: count(0), par: offset == null ? null : count(offset) }
    }
    this._touchCache.set(key, out)
    return out
  }

  // Doble piso/techo: línea de cuello horizontal a la altura del punto del medio y objetivo = cuello ± la altura del patrón
  // (de la línea de cuello al extremo más lejano). Piso: el punto del medio queda por encima de los dos extremos.
  private _doubleGeom(d: Extract<Drawing, { kind: 'double' }>): { q1: Pt; q2: Pt; q3: Pt; neckY: number; targetY: number; floor: boolean; neck: number; target: number; height: number } | null {
    const q = this._poly([d.p1, d.p2, d.p3])
    if (!q || !this._series) return null
    const floor = d.p2.price > (d.p1.price + d.p3.price) / 2
    const neck = d.p2.price
    const height = floor ? neck - Math.min(d.p1.price, d.p3.price) : Math.max(d.p1.price, d.p3.price) - neck
    const target = floor ? neck + height : neck - height
    const targetY = this._series.priceToCoordinate(target)
    const neckY = this._series.priceToCoordinate(neck)
    if (targetY == null || neckY == null) return null
    return { q1: q[0], q2: q[1], q3: q[2], neckY: neckY as number, targetY: targetY as number, floor, neck, target, height }
  }

  // Objetivo del H-C-H: altura de la cabeza a la línea de cuello (medida en vertical a la altura de la cabeza), proyectada desde el punto de ruptura.
  // Ruptura = primer cierre, después del hombro derecho, al otro lado del cuello (normal: por debajo; invertido: por encima).
  // Si todavía no rompe, se proyecta desde el cuello en la última vela y la etiqueta dice «si rompe».
  private _paintHsTarget(ctx: CanvasRenderingContext2D, d: Extract<Drawing, { kind: 'hs' }>, color: string, alpha: number): void {
    if (!this._chart || !this._series || !this._hl.length || d.pts.length < 5) return
    const L = d.pts.map(a => this.logicalOf(a.time))
    if (L.some(l => l == null)) return
    const [, L2, L3, L4, L5] = L as number[]
    const v1 = d.pts[1]
    const v2 = d.pts[3]
    if (L4 === L2) return
    const slope = (v2.price - v1.price) / (L4 - L2)
    const neckAt = (x: number) => v1.price + slope * (x - L2)
    const head = d.pts[2]
    const bull = head.price < (v1.price + v2.price) / 2
    const height = Math.abs(head.price - neckAt(L3))
    if (!(height > 0)) return

    let iBreak = -1
    for (let i = Math.max(0, Math.floor(L5) + 1); i < this._hl.length; i++) {
      const c = this._hl[i].close
      if (!Number.isFinite(c)) continue
      if (bull ? c > neckAt(i) : c < neckAt(i)) { iBreak = i; break }
    }
    const broken = iBreak >= 0
    if (!broken) iBreak = this._hl.length - 1
    const neckP = neckAt(iBreak)
    const target = bull ? neckP + height : neckP - height

    const ts = this._chart.timeScale()
    const xb = ts.logicalToCoordinate(iBreak as any)
    const yN = this._series.priceToCoordinate(neckP)
    const yT = this._series.priceToCoordinate(target)
    if (xb == null || yN == null || yT == null) return
    const x = xb as number
    const right = Math.max(this._width, x) + 1
    const dir = (yT as number) < (yN as number) ? -1 : 1

    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 1.5
    ctx.setLineDash([6, 5])
    ctx.beginPath(); ctx.moveTo(x, yT as number); ctx.lineTo(right, yT as number); ctx.stroke()
    ctx.setLineDash([])
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(x, yN as number); ctx.lineTo(x, (yT as number) - dir * 4); ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(x, yT as number)
    ctx.lineTo(x - 5, (yT as number) - dir * 11)
    ctx.lineTo(x + 5, (yT as number) - dir * 11)
    ctx.closePath(); ctx.fill()
    const pct = neckP !== 0 ? ((target - neckP) / neckP) * 100 : 0
    const sg = pct >= 0 ? '+' : '-'
    const text = `Objetivo $${target.toFixed(2)} (${sg}${Math.abs(pct).toFixed(1)}% desde el cuello $${neckP.toFixed(2)})${broken ? '' : ' · si rompe'}`
    ctx.font = 'bold 11px sans-serif'
    ctx.textAlign = 'left'
    ctx.lineWidth = 3
    ctx.strokeStyle = '#000'
    const tx = Math.max(x + 8, 4)
    const ty = (yT as number) + (dir < 0 ? -6 : 14)
    ctx.strokeText(text, tx, ty)
    ctx.fillText(text, tx, ty)
    ctx.restore()
  }

  // Precio de la línea base (y de su paralela) en función de la posición lógica de la vela
  private _lineFns(p1: Anchor, p2: Anchor, p3: Anchor | null): { startL: number; base: (x: number) => number; par: ((x: number) => number) | null } | null {
    const L1 = this.logicalOf(p1.time)
    const L2 = this.logicalOf(p2.time)
    if (L1 == null || L2 == null || L1 === L2) return null
    const [a, b] = L1 < L2 ? [{ L: L1, p: p1 }, { L: L2, p: p2 }] : [{ L: L2, p: p2 }, { L: L1, p: p1 }]
    const slope = (b.p.price - a.p.price) / (b.L - a.L)
    const base = (x: number) => a.p.price + slope * (x - a.L)
    let par: ((x: number) => number) | null = null
    if (p3) {
      const L3 = this.logicalOf(p3.time)
      if (L3 != null) {
        const off = p3.price - base(L3)
        par = (x: number) => base(x) + off
      }
    }
    return { startL: a.L, base, par }
  }

  private _pbText(s: PullbackInfo): string {
    const f = (i: number) => this._fecha(this._times[i])
    if (s.retest != null) return `Pullback ${s.dir === 1 ? 'alcista' : 'bajista'} · rompió ${f(s.broke)} · máx ${f(s.max as number)} · retest ${f(s.retest)}`
    return `Rota ${f(s.broke)}${s.max != null ? ` · máx ${f(s.max)}` : ''} · sin retest`
  }

  // Líneas de texto de pullback del rayo (una) o del canal (base y paralela, con prefijo)
  private _pullbackTexts(p1: Anchor, p2: Anchor, p3: Anchor | null): string[] {
    if (!this._hl.length) return []
    const key = `pb|${String(p1.time)}|${p1.price}|${String(p2.time)}|${p2.price}|${p3 ? `${String(p3.time)}|${p3.price}` : ''}`
    const hit = this._touchCache.get(key) as unknown as string[] | undefined
    if (hit) return hit
    const fns = this._lineFns(p1, p2, p3)
    const out: string[] = []
    if (fns) {
      const b = detectPullback(this._hl, fns.base, fns.startL)
      if (b) out.push(`${fns.par ? 'Base: ' : ''}${this._pbText(b)}`)
      if (fns.par) {
        const q = detectPullback(this._hl, fns.par, fns.startL)
        if (q) out.push(`Paralela: ${this._pbText(q)}`)
      }
    }
    this._touchCache.set(key, out as unknown as null)
    return out
  }

  // 'dd-mmm-aa' en español (marzo = 'mzo')
  private _fecha(t: Time): string {
    const MES = ['ene', 'feb', 'mzo', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
    const dt = new Date(timeToMs(t))
    return `${String(dt.getUTCDate()).padStart(2, '0')}-${MES[dt.getUTCMonth()]}-${String(dt.getUTCFullYear()).slice(2)}`
  }

  // Toques de las dos líneas de la cuña, desde su punto más a la izquierda hasta el vértice (o la última vela si no convergen).
  // Devuelve [línea de arriba, línea de abajo] según su precio en el inicio. Mismo criterio de toque que el rayo: ±1 % y velas seguidas = 1.
  private _wedgeTouches(d: Extract<Drawing, { kind: 'wedge' }>): { start: Time; upper: number; lower: number } | null {
    if (!this._hl.length) return null
    const key = `w|${[d.p1, d.p2, d.p3, d.p4].map(a => `${String(a.time)}|${a.price}`).join('|')}`
    if (this._touchCache.has(key)) return this._touchCache.get(key) as any
    const anchors = [d.p1, d.p2, d.p3, d.p4]
    const Ls = anchors.map(a => this.logicalOf(a.time))
    let out: { start: Time; upper: number; lower: number } | null = null
    if (Ls.every(l => l != null)) {
      const L = Ls as number[]
      const startL = Math.min(...L)
      const start = anchors[L.indexOf(startL)].time
      const line = (a: Anchor, La: number, b: Anchor, Lb: number) => {
        if (La === Lb) return null
        const slope = (b.price - a.price) / (Lb - La)
        return { slope, at: (x: number) => a.price + slope * (x - La) }
      }
      const A = line(d.p1, L[0], d.p2, L[1])
      const B = line(d.p3, L[2], d.p4, L[3])
      if (A && B) {
        // Vértice en posición lógica: donde las dos líneas valen lo mismo (solo cuenta si queda a la derecha de los puntos)
        let endL = this._hl.length - 1
        if (Math.abs(A.slope - B.slope) > 1e-12) {
          const x = (B.at(0) - A.at(0)) / (A.slope - B.slope)
          if (x > Math.max(...L)) endL = Math.min(endL, Math.floor(x))
        }
        const count = (ln: { at: (x: number) => number }): number => {
          let n = 0
          let inTouch = false
          for (let i = Math.max(0, Math.ceil(startL)); i <= endL; i++) {
            const { high, low } = this._hl[i]
            const price = ln.at(i)
            const touching = Number.isFinite(high) && Number.isFinite(low) && low <= price * 1.01 && high >= price * 0.99
            if (touching && !inTouch) n++
            inTouch = touching
          }
          return n
        }
        const nA = count(A)
        const nB = count(B)
        const aIsUpper = A.at(startL) >= B.at(startL)
        out = { start, upper: aIsUpper ? nA : nB, lower: aIsUpper ? nB : nA }
      }
    }
    this._touchCache.set(key, out as any)
    return out
  }

  private _paintTouchLabel(ctx: CanvasRenderingContext2D, ln: Lines, color: string, alpha: number, t: { start: Time; base: number; par: number | null }, extra: string[] = []): void {
    const fecha = this._fecha(t.start)
    const text = `${fecha} / ${t.base}${t.par != null ? `/${t.par}` : ''}`
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.font = 'bold 11px sans-serif'
    ctx.textAlign = 'left'
    ctx.lineWidth = 3
    ctx.strokeStyle = '#000'
    const x = Math.max(ln.base.x1 + 4, 4)
    // Las líneas de pullback van apiladas arriba de la etiqueta principal; si no caben arriba, todo baja
    const y = Math.max(ln.base.y1 - 8, 12 + 13 * extra.length)
    ctx.fillStyle = color
    extra.forEach((line, k) => {
      const yk = y - 13 * (extra.length - k)
      ctx.strokeText(line, x, yk)
      ctx.fillText(line, x, yk)
    })
    ctx.strokeText(text, x, y)
    ctx.fillText(text, x, y)
    ctx.restore()
  }

  private _paintDrawing(ctx: CanvasRenderingContext2D, d: Drawing, alpha: number, colorOverride?: string): void {
    if (d.kind === 'ray' || d.kind === 'channel') {
      const ln = this._lines(d.p1, d.p2, d.kind === 'channel' ? d.p3 : null)
      // Canal: verde si sube (alcista), rojo si baja (bajista). El rayo conserva su color.
      const first = timeToMs(d.p1.time) <= timeToMs(d.p2.time) ? d.p1 : d.p2
      const last = first === d.p1 ? d.p2 : d.p1
      const channelColor = last.price >= first.price ? CHANNEL_UP : CHANNEL_DOWN
      const lineColor = colorOverride || (d.kind === 'channel' ? channelColor : RAY_COLOR)
      if (ln) {
        this._paintLines(ctx, ln, lineColor, alpha)
        const tq = this._touches(d.p1, d.p2, d.kind === 'channel' ? d.p3 : null)
        if (tq) this._paintTouchLabel(ctx, ln, lineColor, alpha, tq, this._pullbackTexts(d.p1, d.p2, d.kind === 'channel' ? d.p3 : null))
      }
      return
    }
    if (d.kind === 'double') {
      const g = this._doubleGeom(d)
      if (!g) return
      const col = g.floor ? DOUBLE_BOTTOM : DOUBLE_TOP
      const right = Math.max(this._width, g.q3.x) + 1
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.strokeStyle = col
      ctx.fillStyle = col
      ctx.lineJoin = 'round'
      // M o W del patrón
      ctx.lineWidth = 2.5
      ctx.beginPath(); ctx.moveTo(g.q1.x, g.q1.y); ctx.lineTo(g.q2.x, g.q2.y); ctx.lineTo(g.q3.x, g.q3.y); ctx.stroke()
      ;[g.q1, g.q2, g.q3].forEach(p => { ctx.beginPath(); ctx.arc(p.x, p.y, 3.5, 0, Math.PI * 2); ctx.fill() })
      // Línea de cuello (la que hay que romper), punteada y hacia la derecha
      ctx.lineWidth = 1.5
      ctx.setLineDash([6, 5])
      ctx.beginPath(); ctx.moveTo(g.q1.x, g.neckY); ctx.lineTo(right, g.neckY); ctx.stroke()
      // Objetivo: misma altura del patrón medida desde la línea de cuello
      ctx.beginPath(); ctx.moveTo(g.q3.x, g.targetY); ctx.lineTo(right, g.targetY); ctx.stroke()
      ctx.setLineDash([])
      // Flecha vertical de la línea de cuello al objetivo
      const ax = g.q3.x + 28
      const dir = g.targetY < g.neckY ? -1 : 1
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.moveTo(ax, g.neckY); ctx.lineTo(ax, g.targetY - dir * 4); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(ax, g.targetY)
      ctx.lineTo(ax - 5, g.targetY - dir * 11)
      ctx.lineTo(ax + 5, g.targetY - dir * 11)
      ctx.closePath(); ctx.fill()
      // Etiquetas
      const pct = g.neck !== 0 ? ((g.target - g.neck) / g.neck) * 100 : 0
      const sg = pct >= 0 ? '+' : '-'
      const title = g.floor ? 'Doble piso' : 'Doble techo'
      const goal = `Objetivo $${g.target.toFixed(2)} (${sg}${Math.abs(pct).toFixed(1)}% desde el cuello $${g.neck.toFixed(2)})`
      ctx.font = 'bold 11px sans-serif'
      ctx.textAlign = 'left'
      ctx.lineWidth = 3
      ctx.strokeStyle = '#000'
      const gx = Math.max(ax + 8, 4)
      const gy = g.targetY + (dir < 0 ? -6 : 14)
      ctx.strokeText(goal, gx, gy); ctx.fillStyle = col; ctx.fillText(goal, gx, gy)
      ctx.textAlign = 'center'
      const ty = g.floor ? Math.max(g.q1.y, g.q3.y) + 18 : Math.min(g.q1.y, g.q3.y) - 10
      ctx.strokeText(title, (g.q1.x + g.q3.x) / 2, ty); ctx.fillText(title, (g.q1.x + g.q3.x) / 2, ty)
      ctx.restore()
      return
    }
    if (d.kind === 'arrow') {
      const a = this._xy(d.p1)
      const b = this._xy(d.p2)
      if (!a || !b) return
      const up = d.p2.price >= d.p1.price
      const col = up ? '#22c55e' : '#f43f5e'
      const ang = Math.atan2(b.y - a.y, b.x - a.x)
      const head = 13
      ctx.save()
      ctx.globalAlpha = alpha
      ctx.strokeStyle = col
      ctx.fillStyle = col
      ctx.lineWidth = 2.5
      ctx.lineCap = 'round'
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x - Math.cos(ang) * head * 0.6, b.y - Math.sin(ang) * head * 0.6); ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(b.x, b.y)
      ctx.lineTo(b.x - head * Math.cos(ang - 0.42), b.y - head * Math.sin(ang - 0.42))
      ctx.lineTo(b.x - head * Math.cos(ang + 0.42), b.y - head * Math.sin(ang + 0.42))
      ctx.closePath(); ctx.fill()
      ctx.beginPath(); ctx.arc(a.x, a.y, 3.5, 0, Math.PI * 2); ctx.fill()
      // Etiqueta con lo que mide la flecha, junto a la punta
      const diff = d.p2.price - d.p1.price
      const pct = d.p1.price !== 0 ? (diff / d.p1.price) * 100 : 0
      const sg = diff >= 0 ? '+' : '-'
      const text = `${sg}${Math.abs(pct).toFixed(2)}% · ${sg}$${Math.abs(diff).toFixed(2)} → $${d.p2.price.toFixed(2)}`
      ctx.font = 'bold 11px sans-serif'
      ctx.textAlign = 'center'
      ctx.lineWidth = 3
      ctx.strokeStyle = '#000'
      const ty = up ? b.y - 10 : b.y + 18
      ctx.strokeText(text, b.x, ty)
      ctx.fillText(text, b.x, ty)
      ctx.restore()
      return
    }
    if (d.kind === 'fib') {
      const a = this._xy(d.p1)
      const b = this._xy(d.p2)
      if (!a || !b) return
      const left = Math.min(a.x, b.x)
      const right = Math.max(this._width, left + 1)
      const yAt = (r: number) => b.y + (a.y - b.y) * r
      const priceAt = (r: number) => d.p2.price + (d.p1.price - d.p2.price) * r
      ctx.save()
      // Único relleno: el golden pocket (0.618–0.65) en amarillo
      {
        const y1 = yAt(GOLDEN_POCKET[0])
        const y2 = yAt(GOLDEN_POCKET[1])
        ctx.globalAlpha = alpha * 0.28
        ctx.fillStyle = GOLDEN_COLOR
        ctx.fillRect(left, Math.min(y1, y2), right - left, Math.abs(y2 - y1))
        ctx.globalAlpha = alpha * 0.9
        ctx.strokeStyle = GOLDEN_COLOR
        ctx.lineWidth = 1
        ctx.beginPath(); ctx.moveTo(left, y2); ctx.lineTo(right, y2); ctx.stroke()
      }
      ctx.globalAlpha = alpha
      ctx.font = 'bold 10px sans-serif'
      ctx.textAlign = 'left'
      for (const lv of FIB_LEVELS) {
        const y = yAt(lv.r)
        ctx.strokeStyle = lv.color
        ctx.lineWidth = 1.2
        ctx.beginPath(); ctx.moveTo(left, y); ctx.lineTo(right, y); ctx.stroke()
        ctx.fillStyle = lv.color
        ctx.fillText(`${lv.r} (${priceAt(lv.r).toFixed(2)})`, left + 4, y - 3)
      }
      // Diagonal punteada entre los dos puntos
      ctx.strokeStyle = FIB_COLOR
      ctx.setLineDash([4, 4])
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke()
      ctx.restore()
      return
    }
    if (d.kind === 'wedge') {
      const g = this._wedgeGeom(d)
      if (!g) return
      const col = d.bull ? WEDGE_BULL : WEDGE_BEAR
      const { a1, a2, b1, b2, apex } = g
      ctx.save()
      // Relleno: la cuña completa hasta el vértice donde se juntan las dos líneas
      ctx.globalAlpha = alpha * 0.12
      ctx.fillStyle = col
      ctx.beginPath()
      ctx.moveTo(a1.x, a1.y)
      if (apex) ctx.lineTo(apex.x, apex.y)
      else { ctx.lineTo(a2.x, a2.y); ctx.lineTo(b2.x, b2.y) }
      ctx.lineTo(b1.x, b1.y)
      ctx.closePath(); ctx.fill()
      ctx.globalAlpha = alpha
      ctx.strokeStyle = col
      ctx.lineWidth = 2
      // Tramo dibujado (entre tus 4 toques)
      ctx.beginPath()
      ctx.moveTo(a1.x, a1.y); ctx.lineTo(a2.x, a2.y)
      ctx.moveTo(b1.x, b1.y); ctx.lineTo(b2.x, b2.y)
      ctx.stroke()
      // Lado izquierdo que cierra la cuña
      ctx.lineWidth = 1.5
      ctx.beginPath(); ctx.moveTo(a1.x, a1.y); ctx.lineTo(b1.x, b1.y); ctx.stroke()
      if (apex) {
        // Proyección hasta el vértice (punteada)
        ctx.lineWidth = 2
        ctx.setLineDash([7, 5])
        ctx.beginPath()
        ctx.moveTo(a2.x, a2.y); ctx.lineTo(apex.x, apex.y)
        ctx.moveTo(b2.x, b2.y); ctx.lineTo(apex.x, apex.y)
        ctx.stroke()
        ctx.setLineDash([])
      } else {
        ctx.lineWidth = 1.5
        ctx.beginPath(); ctx.moveTo(a2.x, a2.y); ctx.lineTo(b2.x, b2.y); ctx.stroke()
      }
      ctx.fillStyle = col
      ctx.font = 'bold 10px sans-serif'
      ctx.textAlign = 'center'
      const wt = this._wedgeTouches(d)
      const wedgeTitle = `${d.bull ? 'Cuña alcista' : 'Cuña bajista'}${wt ? ` ${this._fecha(wt.start)} ${wt.upper}/${wt.lower}` : ''}`
      ctx.fillText(wedgeTitle, (a1.x + a2.x + b1.x + b2.x) / 4, Math.min(a1.y, a2.y, b1.y, b2.y) - 8)
      ctx.restore()
      return
    }
    if (d.kind === 'triangle') {
      const pts = this._poly([d.p1, d.p2, d.p3])
      if (!pts) return
      ctx.save()
      ctx.globalAlpha = alpha * 0.14
      ctx.fillStyle = TRIANGLE_COLOR
      ctx.beginPath()
      ctx.moveTo(pts[0].x, pts[0].y)
      ctx.lineTo(pts[1].x, pts[1].y)
      ctx.lineTo(pts[2].x, pts[2].y)
      ctx.closePath()
      ctx.fill()
      ctx.globalAlpha = alpha
      ctx.strokeStyle = TRIANGLE_COLOR
      ctx.lineWidth = 2
      ctx.stroke()
      if (d.label) {
        ctx.fillStyle = TRIANGLE_COLOR
        ctx.font = 'bold 10px sans-serif'
        ctx.textAlign = 'center'
        ctx.fillText(d.label, (pts[0].x + pts[1].x + pts[2].x) / 3, Math.min(pts[0].y, pts[1].y, pts[2].y) - 8)
      }
      ctx.restore()
      return
    }
    // Hombro-cabeza-hombro
    const pts = this._poly(d.pts)
    if (!pts || pts.length < 5) return
    // Invertido (cabeza más baja que los valles) = alcista, verde. Normal = bajista, rojo.
    const hsCol = d.pts[2].price < (d.pts[1].price + d.pts[3].price) / 2 ? HS_BULL : HS_BEAR
    this._paintPolyline(ctx, pts, hsCol, alpha)
    const neck = this._neckline(pts)
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = hsCol
    if (neck) {
      ctx.lineWidth = 1.5
      ctx.setLineDash([6, 5])
      ctx.beginPath()
      ctx.moveTo(neck.x1, neck.y1)
      ctx.lineTo(neck.x2, neck.y2)
      ctx.stroke()
      ctx.setLineDash([])
    }
    // Etiquetas: arriba del punto si es un pico, abajo si es un valle (por si el patrón es invertido)
    const valleysY = (pts[1].y + pts[3].y) / 2
    ctx.fillStyle = hsCol
    ;[pts[1], pts[3]].forEach(v => { ctx.beginPath(); ctx.arc(v.x, v.y, 3, 0, Math.PI * 2); ctx.fill() })
    ctx.font = 'bold 10px sans-serif'
    ctx.textAlign = 'center'
    ;([[0, 'Hombro'], [2, 'Cabeza'], [4, 'Hombro']] as [number, string][]).forEach(([i, label]) => {
      const above = pts[i].y < valleysY
      ctx.fillText(label, pts[i].x, pts[i].y + (above ? -8 : 15))
    })
    ctx.restore()
    this._paintHsTarget(ctx, d, hsCol, alpha)
  }

  private _paintPolyline(ctx: CanvasRenderingContext2D, anchorsOrPts: (Anchor | Pt)[], color: string, alpha: number): void {
    const pts: Pt[] = []
    for (const p of anchorsOrPts) {
      if ('time' in p) { const q = this._xy(p); if (!q) return; pts.push(q) } else pts.push(p)
    }
    if (pts.length < 2) return
    ctx.save()
    ctx.globalAlpha = alpha
    ctx.strokeStyle = color
    ctx.lineWidth = 2
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(pts[0].x, pts[0].y)
    for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y)
    ctx.stroke()
    ctx.restore()
  }

  private _paintLines(ctx: CanvasRenderingContext2D, ln: Lines, color: string, alpha: number): void {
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

  // Regla: rectángulo entre los dos puntos, flecha y etiqueta con el % y los datos
  private _paintMeasure(ctx: CanvasRenderingContext2D, m: Measure, width: number): void {
    const a = this._xy(m.p1)
    const b = this._xy(m.p2)
    if (!a || !b) return
    const up = m.p2.price >= m.p1.price
    const rgb = up ? GAP_UP : GAP_DOWN
    ctx.save()
    ctx.fillStyle = `rgba(${rgb},0.16)`
    ctx.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
    ctx.strokeStyle = `rgba(${rgb},0.9)`
    ctx.lineWidth = 1
    ctx.strokeRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y))
    ctx.lineWidth = 2
    ctx.beginPath()
    ctx.moveTo(a.x, a.y)
    ctx.lineTo(b.x, b.y)
    ctx.stroke()
    ctx.fillStyle = `rgba(${rgb},1)`
    ctx.beginPath(); ctx.arc(a.x, a.y, 3.5, 0, Math.PI * 2); ctx.fill()
    ctx.beginPath(); ctx.arc(b.x, b.y, 3.5, 0, Math.PI * 2); ctx.fill()

    if (m.label) {
      ctx.font = 'bold 12px sans-serif'
      const w = ctx.measureText(m.label).width + 16
      const h = 24
      let lx = (a.x + b.x) / 2 - w / 2
      lx = Math.max(4, Math.min(lx, width - w - 4))
      const ly = Math.max(4, (up ? Math.min(a.y, b.y) - h - 6 : Math.max(a.y, b.y) + 6))
      ctx.fillStyle = `rgba(${rgb},0.95)`
      ctx.fillRect(lx, ly, w, h)
      ctx.fillStyle = '#000'
      ctx.textAlign = 'left'
      ctx.fillText(m.label, lx + 8, ly + 16)
    }
    ctx.restore()
  }
}