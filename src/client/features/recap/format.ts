// Numbers, durations, players, chart scales and layout of a recap. Pure functions (tested in
// tests/client/recap.test.ts); the drawing lives in the .tsx files beside.

import type { RecapBlock, RecapFormat, RecapNumberStyle } from '../../../shared/recap.ts'
import type { Character } from '../../../shared/types.ts'

/** French figures: narrow no-break space between thousands, decimal comma. */
const NNBSP = '\u202f'

const numberFormats = new Map<string, Intl.NumberFormat>()
function nf(decimals: number, compact = false): Intl.NumberFormat {
  const key = `${decimals}:${compact}`
  let f = numberFormats.get(key)
  if (!f) {
    f = new Intl.NumberFormat('fr-FR', {
      maximumFractionDigits: decimals,
      minimumFractionDigits: compact ? 0 : decimals,
      ...(compact ? { notation: 'compact' as const } : {}),
    })
    numberFormats.set(key, f)
  }
  return f
}

/** Seconds as 3:40 (or 1 h 06 past an hour); a fraction of a second is dropped. */
export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) return `${h}${NNBSP}h${NNBSP}${String(m).padStart(2, '0')}`
  return `${m}:${String(s).padStart(2, '0')}`
}

/** Decimals used when the document gives none: none for an integer, one otherwise. */
function autoDecimals(value: number): number {
  return Number.isInteger(value) ? 0 : 1
}

/** A number as the document asks: format, decimals and unit. */
export function formatValue(value: number, style: RecapNumberStyle = {}): string {
  const format: RecapFormat = style.format ?? 'number'
  if (format === 'duration') return formatDuration(value)
  if (format === 'percent') return `${nf(style.decimals ?? autoDecimals(value)).format(value)}${NNBSP}%`
  const text = format === 'compact' ? nf(style.decimals ?? 1, true).format(value) : nf(style.decimals ?? autoDecimals(value)).format(value)
  return style.unit ? `${text}${NNBSP}${style.unit}` : text
}

/** Axis tick: same as a value, but compact past 10 000 so the axis stays narrow. */
export function formatTick(value: number, style: RecapNumberStyle = {}, step = 1): string {
  const format = style.format ?? 'number'
  if (format === 'duration' || format === 'percent') return formatValue(value, { format, decimals: step < 1 ? 1 : 0 })
  const decimals = step < 1 ? 1 : 0
  if (format === 'compact' || Math.abs(value) >= 10_000) return nf(1, true).format(value)
  return nf(decimals).format(value)
}

// ---------------------------------------------------------------------------
// Scales

export interface Ticks {
  min: number
  max: number
  step: number
  values: number[]
}

/** Steps a time axis lands on, in seconds. */
const TIME_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600]

/** Round bounds and about `count` ticks covering [lo, hi]; time axes use minutes and seconds. */
export function niceTicks(lo: number, hi: number, count = 5, format?: RecapFormat): Ticks {
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return { min: 0, max: 1, step: 1, values: [0, 1] }
  if (hi < lo) [lo, hi] = [hi, lo]
  if (hi === lo) {
    const pad = hi === 0 ? 1 : Math.abs(hi) * 0.1
    lo -= pad
    hi += pad
  }
  const raw = (hi - lo) / Math.max(1, count)
  let step: number
  if (format === 'duration') step = TIME_STEPS.find((s) => s >= raw) ?? Math.ceil(raw / 3600) * 3600
  else {
    const mag = 10 ** Math.floor(Math.log10(raw))
    const norm = raw / mag
    step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag
  }
  const min = Math.floor(lo / step + 1e-9) * step
  const max = Math.ceil(hi / step - 1e-9) * step
  const values: number[] = []
  for (let v = min; v <= max + step * 1e-6; v += step) values.push(Number(v.toFixed(10)))
  return { min, max, step, values }
}

/** The series' value at x: linear between its points, none outside them. */
export function valueAt(points: readonly [number, number][], x: number): number | null {
  if (points.length === 0) return null
  const first = points[0]!
  const last = points[points.length - 1]!
  if (x < first[0] || x > last[0]) return null
  for (let i = 0; i < points.length; i++) {
    const [px, py] = points[i]!
    if (px === x) return py
    if (px > x) {
      const [qx, qy] = points[i - 1]!
      return qy + ((py - qy) * (x - qx)) / (px - qx)
    }
  }
  return last[1]
}

/**
 * Spreads label positions (anchors sorted ascending) at least `gap` apart and inside [lo, hi]
 * when they fit, in the same order. Labels that would overlap are centred on their anchors as a
 * group: of two lines that end together, one name goes above and one below.
 */
export function spreadLabels(ys: readonly number[], gap: number, lo: number, hi: number): number[] {
  interface Group {
    start: number
    anchors: number[]
  }
  const place = (g: Group) => {
    const mean = g.anchors.reduce((a, b) => a + b, 0) / g.anchors.length
    const span = (g.anchors.length - 1) * gap
    g.start = Math.min(Math.max(mean - span / 2, lo), hi - span)
  }
  const groups: Group[] = []
  for (const y of ys) {
    const group: Group = { start: y, anchors: [y] }
    place(group)
    groups.push(group)
    // Merges with the group above while they overlap.
    while (groups.length > 1) {
      const below = groups[groups.length - 1]!
      const above = groups[groups.length - 2]!
      if (above.start + above.anchors.length * gap <= below.start) break
      groups.pop()
      above.anchors.push(...below.anchors)
      place(above)
    }
  }
  return groups.flatMap((g) => g.anchors.map((_, k) => g.start + k * gap))
}

/** How far a leader keeps from the centre of another line's end dot: the 4px dot, its 2px ring, and air. */
const DOT_CLEARANCE = 8

/**
 * The path of a leader from a line's end dot at (ex, ey) to its label's edge at (x, y), given the
 * other end dots. A label moved off its line's height is reached by leaving the dot upward or
 * downward, then running level. Where the level run would pass another line's end dot, it breaks
 * around that dot: running under it, the leader would seem to come from it.
 */
export function leaderPath(ex: number, ey: number, x: number, y: number, dots: readonly (readonly [number, number])[]): string {
  const dir = x >= ex ? 1 : -1
  const dy = y - ey
  let d = Math.abs(dy) > 6 ? `M${ex},${ey + Math.sign(dy) * 6}V${y}` : `M${ex},${y}`
  // Distances along the level run, from the dot's x.
  const length = (x - ex) * dir
  const stops = dots
    .filter(([ox, oy]) => Math.abs(oy - y) < DOT_CLEARANCE && (ox - ex) * dir > 0 && (ox - ex) * dir < length)
    .map(([ox]) => (ox - ex) * dir)
    .sort((a, b) => a - b)
  // Breaks around them, merged where they meet.
  const breaks: [number, number][] = []
  for (const t of stops) {
    const last = breaks[breaks.length - 1]
    if (last && t - DOT_CLEARANCE <= last[1]) last[1] = t + DOT_CLEARANCE
    else breaks.push([t - DOT_CLEARANCE, t + DOT_CLEARANCE])
  }
  let at = 0
  for (const [from, to] of breaks) {
    if (from > at) d += `H${ex + from * dir}`
    at = Math.max(at, to)
    if (at < length) d += `M${ex + at * dir},${y}`
  }
  if (at < length) d += `H${x}`
  return d
}

// ---------------------------------------------------------------------------
// Colours (validated with the dataviz checks on the card surface #16130f, dark mode)

/** Categorical series, in this fixed order: amber, aqua, orange, blue, magenta, green, violet, red. */
export const SERIES_COLORS = ['#d28e05', '#00a888', '#e76624', '#338ced', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'] as const

/** Ordinal gold, dim to bright: the last series (the latest pull) is the brightest. */
const ORDINAL_GOLD = ['#7b5e22', '#937231', '#ab8741', '#c49d50', '#deb360', '#f8c970'] as const

export function seriesColors(count: number, palette: 'categorical' | 'ordinal' = 'categorical'): string[] {
  if (palette === 'categorical') return Array.from({ length: count }, (_, i) => SERIES_COLORS[i % SERIES_COLORS.length]!)
  if (count <= 1) return [ORDINAL_GOLD[ORDINAL_GOLD.length - 1]!]
  const last = ORDINAL_GOLD.length - 1
  return Array.from({ length: count }, (_, i) => ORDINAL_GOLD[Math.round((i * last) / (count - 1))]!)
}

// ---------------------------------------------------------------------------
// Players

export type RecapCharacter = Pick<Character, 'id' | 'name' | 'surname' | 'class' | 'spec'>

/** Lower case, no accents, single spaces: "Guerrier  Puissant" → "guerrier puissant". */
export function nameKey(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/**
 * Finds the character a recap names: by full name ("Le Pape"), or by first name when only one
 * character of the raid (then of the roster) has it. The raid's own players win over the roster.
 */
export function playerIndex(raidPlayers: readonly RecapCharacter[], roster: readonly RecapCharacter[] = []) {
  const full = new Map<string, RecapCharacter>()
  const first = new Map<string, RecapCharacter | null>()
  const add = (list: readonly RecapCharacter[]) => {
    const firsts = new Map<string, RecapCharacter | null>()
    for (const c of list) {
      if (c.surname) {
        const k = nameKey(`${c.name} ${c.surname}`)
        if (!full.has(k)) full.set(k, c)
      }
      const f = nameKey(c.name)
      const prev = firsts.get(f)
      firsts.set(f, prev === undefined || prev?.id === c.id ? c : null)
    }
    for (const [k, c] of firsts) if (!first.has(k)) first.set(k, c)
  }
  add(raidPlayers)
  add(roster)
  return (label: string): RecapCharacter | null => {
    const k = nameKey(label)
    return full.get(k) ?? first.get(k) ?? null
  }
}

export type PlayerLookup = ReturnType<typeof playerIndex>

// ---------------------------------------------------------------------------
// Layout

/**
 * Half blocks pair up two by two; a half block without a partner takes the whole width, and so
 * does a heading.
 */
export function blockSpans(blocks: readonly Pick<RecapBlock, 'span' | 'type'>[]): ('full' | 'half')[] {
  const half = (b: Pick<RecapBlock, 'span' | 'type'>) => b.span === 'half' && b.type !== 'heading'
  const spans: ('full' | 'half')[] = blocks.map(() => 'full')
  for (let i = 0; i < blocks.length - 1; i++) {
    if (half(blocks[i]!) && half(blocks[i + 1]!)) {
      spans[i] = 'half'
      spans[i + 1] = 'half'
      i++
    }
  }
  return spans
}

/**
 * Which blocks open or close their section or part (first or last row, a half pair counting as
 * one row): a callout there drops its rule on that side, as the section's edge, or the rule above
 * the next heading, already draws one.
 */
export interface BlockEdges {
  first: boolean
  last: boolean
}

export function blockEdges(blocks: readonly Pick<RecapBlock, 'span' | 'type'>[]): BlockEdges[] {
  const spans = blockSpans(blocks)
  const rows: number[] = []
  for (let i = 0, r = 0; i < spans.length; r++) {
    // blockSpans pairs half blocks two by two: a pair is one row.
    const pair = spans[i] === 'half' && spans[i + 1] === 'half'
    rows.push(r)
    if (pair) rows.push(r)
    i += pair ? 2 : 1
  }
  const lastRow = rows[rows.length - 1]
  const beforeHeading = new Set(rows.filter((_, i) => blocks[i + 1]?.type === 'heading'))
  return rows.map((r) => ({ first: r === 0, last: r === lastRow || beforeHeading.has(r) }))
}
