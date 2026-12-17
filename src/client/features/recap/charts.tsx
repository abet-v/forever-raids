// Charts of a recap, drawn in SVG and HTML with the site's tokens: ranked bars, lines over a
// fight, and pull comparisons. Every chart has a table view, and values on hover or focus.

import { createContext, useContext, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { clsx, useEdgeFade } from '../../components/ui.tsx'
import { useCharacters } from '../../api.ts'
import { CharacterName, characterLabel, classColor } from '../../components/wow.tsx'
import type {
  RecapBarsBlock,
  RecapChartBlock,
  RecapNumberStyle,
  RecapPullsBlock,
} from '../../../shared/recap.ts'
import {
  SERIES_COLORS,
  formatDuration,
  formatTick,
  formatValue,
  niceTicks,
  seriesColors,
  leaderPath,
  spreadLabels,
  valueAt,
  type PlayerLookup,
  type RecapCharacter,
} from './format.ts'
import { renderInline } from './RichText.tsx'

const SURFACE = '#16130f'
const GRID = '#342c21'
const AXIS = '#4f4331'
const INK = '#ece3cf'
const INK_MUTED = '#a89a80'
const INK_FAINT = '#8f8268'
/** Surface-coloured outline under text drawn across lines: it stays legible. */
const HALO = { stroke: SURFACE, strokeWidth: 3, strokeLinejoin: 'round', paintOrder: 'stroke' } as const

// ---------------------------------------------------------------------------
// Frame: title, caption, table toggle

/** Level of the figures' titles: h3 in a section, h4 under a part's heading. */
export const TitleLevel = createContext<3 | 4>(3)

export function ChartFrame({
  title,
  caption,
  table,
  legend,
  children,
}: {
  title?: string
  caption?: string
  /** The same values as a table: the chart's accessible twin. */
  table?: ReactNode
  legend?: ReactNode
  children: ReactNode
}) {
  const [asTable, setAsTable] = useState(false)
  const id = useId()
  const Title = useContext(TitleLevel) === 4 ? 'h4' : 'h3'
  return (
    <figure className="flex min-w-0 flex-col gap-3" aria-labelledby={title ? `${id}-t` : undefined}>
      {(title || caption || table) && (
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            {title && (
              <Title id={`${id}-t`} className="text-sm font-semibold text-pretty text-ink">
                {title}
              </Title>
            )}
            {caption && <p className="mt-0.5 text-xs text-pretty text-ink-muted">{caption}</p>}
          </div>
          {table && (
            <button
              type="button"
              onClick={() => setAsTable((v) => !v)}
              aria-pressed={asTable}
              className="shrink-0 rounded-md px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-surface-3 hover:text-ink aria-pressed:bg-surface-3 aria-pressed:text-ink"
            >
              {asTable ? 'Graphique' : 'Tableau'}
            </button>
          )}
        </div>
      )}
      {!asTable && legend}
      {asTable ? table : children}
    </figure>
  )
}

/** A plain table for the table views. */
export function DataTable({ head, rows, numeric }: { head: string[]; rows: ReactNode[][]; numeric: boolean[] }) {
  const scroller = useRef<HTMLDivElement>(null)
  const fade = useEdgeFade(scroller, [head.length, rows.length])
  return (
    <div ref={scroller} style={fade} className="scrollbar-thin max-h-96 overflow-auto">
      <table className="w-full text-sm">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th
                key={i}
                scope="col"
                className={clsx(
                  'sticky top-0 border-b border-line bg-surface px-2 py-1.5 text-xs font-medium text-ink-faint',
                  numeric[i] ? 'text-right' : 'text-left',
                )}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, r) => (
            <tr key={r} className="border-b border-line/60 last:border-0">
              {row.map((cell, i) => (
                <td key={i} className={clsx('px-2 py-1.5', numeric[i] ? 'text-right tabular text-ink' : 'text-ink-muted')}>
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null)
  const [width, setWidth] = useState(0)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    setWidth(Math.round(el.getBoundingClientRect().width))
    if (typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver((entries) => {
      const w = entries[0]?.contentRect.width
      if (w != null) setWidth(Math.round(w))
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return [ref, width] as const
}

function Tooltip({ x, y, width, children }: { x: number; y: number; width: number; children: ReactNode }) {
  // Flips to the left of the pointer near the right edge.
  const left = x > width - 190
  return (
    <div
      role="presentation"
      className="pointer-events-none absolute z-10 min-w-36 rounded-lg border border-line-strong bg-surface-2/95 px-3 py-2 text-xs shadow-xl shadow-black/40 backdrop-blur-sm"
      style={{ top: y, ...(left ? { right: width - x + 12 } : { left: x + 12 }) }}
    >
      {children}
    </div>
  )
}

function LineKey({ color }: { color: string }) {
  return <span aria-hidden="true" className="inline-block h-0.5 w-3 shrink-0 rounded-full" style={{ backgroundColor: color }} />
}

// ---------------------------------------------------------------------------
// Ranked bars

export function BarsChart({ block, players }: { block: RecapBarsBlock; players: PlayerLookup }) {
  const [hover, setHover] = useState<number | null>(null)
  const style: RecapNumberStyle = block
  const max = Math.max(...block.items.map((i) => i.value), block.reference?.value ?? 0, 0)
  // An ordinal bar keeps the colour its pull has in the rest of the section.
  const ordinal = block.palette === 'ordinal' ? seriesColors(block.items.length, 'ordinal') : null
  // Labels are players when the document says so, or when most of them match the raid's players
  // (never guessed for ordinal bars: those are pulls).
  const resolved = block.items.map((i) => (block.players === false || (ordinal && !block.players) ? null : players(i.label)))
  const asPlayers = block.players ?? resolved.filter(Boolean).length * 2 > block.items.length
  const hasNotes = block.items.some((i) => i.note)
  const table = (
    <DataTable
      head={['', block.unit ?? 'Valeur', ...(hasNotes ? ['Note'] : [])]}
      numeric={[false, true, false]}
      rows={block.items.map((i) => [i.label, formatValue(i.value, style), ...(hasNotes ? [i.note ?? ''] : [])])}
    />
  )
  return (
    <ChartFrame title={block.title} caption={block.caption} table={table}>
      <ol className="flex flex-col gap-1.5" onPointerLeave={() => setHover(null)}>
        {block.items.map((item, i) => {
          const character = asPlayers ? resolved[i] : null
          const color = character ? classColor(character.class) : (ordinal?.[i] ?? SERIES_COLORS[0])
          const pct = max > 0 ? Math.max(0, item.value) / max : 0
          const active = hover === i
          return (
            <li
              key={i}
              className="relative grid grid-cols-[minmax(0,7.5rem)_minmax(0,1fr)] items-center gap-3 sm:grid-cols-[minmax(0,9.5rem)_minmax(0,1fr)]"
              onPointerEnter={() => setHover(i)}
            >
              <span className="flex min-w-0 justify-end text-right text-sm">
                {character ? (
                  <CharacterName character={character} showIcon={false} className="max-w-full justify-end" />
                ) : (
                  <span className="line-clamp-2 leading-tight break-words text-ink-muted" title={item.label}>
                    {item.label}
                  </span>
                )}
              </span>
              <span
                tabIndex={0}
                onFocus={() => setHover(i)}
                onBlur={() => setHover(null)}
                aria-label={`${item.label} : ${formatValue(item.value, style)}${item.note ? `, ${item.note}` : ''}`}
                className="relative flex h-6 min-w-0 items-center gap-2 rounded focus-visible:outline-offset-1"
              >
                <span
                  aria-hidden="true"
                  className="h-3.5 shrink-0 rounded-r transition-[filter] duration-150"
                  style={{
                    width: `calc((100% - 4.75rem) * ${pct})`,
                    minWidth: item.value > 0 ? 2 : 0,
                    backgroundColor: color,
                    filter: active ? 'brightness(1.18)' : undefined,
                  }}
                />
                {/* Above the reference line, on a patch of the surface that cuts it where they cross. */}
                <span aria-hidden="true" className="relative z-[1] -mx-1 shrink-0 rounded-sm bg-surface px-1 text-xs font-medium text-ink tabular">
                  {formatValue(item.value, style)}
                </span>
                {block.reference && max > 0 && (
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-1 -bottom-1 border-l-[1.5px] border-dashed"
                    style={{ left: `calc((100% - 4.75rem) * ${block.reference.value / max})`, borderColor: INK_FAINT }}
                  />
                )}
                {active && item.note && (
                  <span className="pointer-events-none absolute top-full left-0 z-10 mt-1 rounded-md border border-line-strong bg-surface-2/95 px-2 py-1 text-xs whitespace-nowrap text-ink-muted shadow-lg shadow-black/40">
                    {item.note}
                  </span>
                )}
              </span>
            </li>
          )
        })}
      </ol>
      {block.reference && (
        <p className="flex items-center gap-2 text-xs text-ink-muted">
          <span aria-hidden="true" className="h-3 border-l-[1.5px] border-dashed" style={{ borderColor: INK_FAINT }} />
          {block.reference.label} : {formatValue(block.reference.value, style)}
        </p>
      )}
    </ChartFrame>
  )
}

// ---------------------------------------------------------------------------
// Lines over a fight

interface Placed {
  name: string
  /** The player the series is named after, when the raid knows them. */
  character: RecapCharacter | null
  color: string
  points: [number, number][]
}

/**
 * A series' name. A player shows in their class colour, with a link to them, only when the lines
 * wear class colours: beside a line of another colour, a class colour would point to the wrong line.
 */
function SeriesName({ s, label, byClass, isStatic = false }: { s: Placed; label: string; byClass: boolean; isStatic?: boolean }) {
  return byClass && s.character ? (
    <CharacterName character={s.character} showIcon={false} isStatic={isStatic} className="max-w-full" />
  ) : (
    <span className="min-w-0 truncate">{label}</span>
  )
}

/** Width of a label drawn at 11.5 px, near enough to place it. */
const labelWidth = (text: string, bold = '') => text.length * 6.3 + bold.length * 6.9

interface EndLabel {
  i: number
  name: string
  /** End of the line. */
  ex: number
  ey: number
  x: number
  y: number
  anchor: 'start' | 'end'
  value: string | null
  x0: number
  x1: number
}

/** Lines ending past this share of the axis have their names in a column right of the plot. */
const COLUMN_FROM = 5 / 6
/** Least distance between two end labels. */
const LABEL_GAP = 16

export function LineChart({ block, players }: { block: RecapChartBlock; players: PlayerLookup }) {
  const [wrapRef, width] = useWidth<HTMLDivElement>()
  const [cursor, setCursor] = useState<number | null>(null)
  const { series, byClass } = useMemo(() => {
    // Players take their class colour when each has a class of their own; otherwise the palette.
    const characters = block.series.map((s) => players(s.name))
    const classes = new Set(characters.map((c) => c?.class))
    const byClass = block.palette !== 'ordinal' && characters.every((c) => c != null) && classes.size === characters.length
    const colors = byClass ? characters.map((c) => classColor(c!.class)) : seriesColors(block.series.length, block.palette)
    const series: Placed[] = block.series.map((s, i) => ({
      name: s.name,
      character: characters[i] ?? null,
      color: colors[i]!,
      points: [...s.points].sort((a, b) => a[0] - b[0]),
    }))
    return { series, byClass }
  }, [block.series, block.palette, players])
  const xs = useMemo(() => [...new Set(series.flatMap((s) => s.points.map((p) => p[0])))].sort((a, b) => a - b), [series])
  const allY = series.flatMap((s) => s.points.map((p) => p[1]))
  const markerXs = (block.markers ?? []).map((m) => m.x)

  const xTicks = niceTicks(
    block.x.min ?? Math.min(...xs, ...markerXs),
    block.x.max ?? Math.max(...xs, ...markerXs),
    Math.max(3, Math.min(8, Math.floor((width || 600) / 90))),
    block.x.format,
  )
  const yTicks = niceTicks(
    block.y.min ?? Math.min(0, ...allY, block.reference?.value ?? 0),
    block.y.max ?? Math.max(...allY, block.reference?.value ?? -Infinity),
    4,
    block.y.format,
  )
  const xMin = block.x.min ?? xTicks.min
  const xMax = block.x.max ?? xTicks.max
  const yMin = block.y.min ?? yTicks.min
  const yMax = block.y.max ?? yTicks.max
  const fx = (v: number) => formatValue(v, block.x)
  const fy = (v: number) => formatValue(v, block.y)

  const roster = useCharacters().data
  const nameOf = (s: Placed) => (s.character ? characterLabel(s.character, roster) : s.name)

  const multi = series.length > 1
  // Two to four lines are named at their ends (with the last value when there is room), instead
  // of a legend, on a phone too. The names of lines that end near the right edge go in a column
  // past the plot, with a leader back to the dot: beside the dot, they would cover the lines that
  // go on. A legend is left only when that column would take more than 40 % of the width.
  const withValue = width >= 520
  const ends = series.map((s, i) => {
    const [x, y] = s.points[s.points.length - 1]!
    const name = nameOf(s)
    const value = withValue ? fy(y) : null
    return { i, x, y, name, value, w: labelWidth(name + (value ? ' ' : ''), value ?? ''), column: (x - xMin) / (xMax - xMin || 1) >= COLUMN_FROM }
  })
  const columnW = Math.max(0, ...ends.filter((e) => e.column).map((e) => e.w))
  const direct = multi && series.length <= 4 && width > 0 && (columnW === 0 || columnW + 20 <= width * 0.4)

  const yLabelWidth = Math.max(...yTicks.values.map((v) => formatTick(v, block.y, yTicks.step).length)) * 6.6 + 10
  const hasMarkers = (block.markers?.length ?? 0) > 0
  const m = {
    top: hasMarkers ? 32 : 10,
    right: direct && columnW > 0 ? columnW + 20 : 14,
    bottom: block.x.label ? 42 : 26,
    left: Math.max(32, yLabelWidth),
  }
  const plotH = width < 480 ? 180 : 220
  const height = plotH + m.top + m.bottom
  const plotW = Math.max(40, width - m.left - m.right)
  const sx = (x: number) => m.left + ((x - xMin) / (xMax - xMin || 1)) * plotW
  const sy = (y: number) => m.top + plotH - ((y - yMin) / (yMax - yMin || 1)) * plotH
  const clampY = (y: number) => Math.min(m.top + plotH, Math.max(m.top, sy(y)))

  const labels: EndLabel[] = []
  if (direct) {
    const placed = ends.map((e): EndLabel => {
      const ex = sx(e.x)
      const ey = clampY(e.y)
      // Left of the dot only when the name would leave the chart.
      const anchor = !e.column && ex + 8 + e.w > width ? 'end' : 'start'
      const x = e.column ? m.left + plotW + 12 : anchor === 'start' ? ex + 8 : ex - 8
      return { i: e.i, name: e.name, ex, ey, x, y: ey, anchor, value: e.value, x0: anchor === 'start' ? x : x - e.w, x1: anchor === 'start' ? x + e.w : x }
    })
    // Labels whose spans overlap sideways form a group, spread apart on its own.
    const groups: EndLabel[][] = []
    let reach = -Infinity
    for (const l of [...placed].sort((a, b) => a.x0 - b.x0)) {
      const group = groups[groups.length - 1]
      if (group && l.x0 < reach + 4) {
        group.push(l)
        reach = Math.max(reach, l.x1)
      } else {
        groups.push([l])
        reach = l.x1
      }
    }
    for (const group of groups) {
      group.sort((a, b) => a.ey - b.ey)
      // 16 px apart: of two lines ending together, each leader passes 8 px from the other's dot.
      const ys = spreadLabels(
        group.map((l) => l.ey),
        LABEL_GAP,
        m.top + 4,
        m.top + plotH - 2,
      )
      group.forEach((l, k) => labels.push({ ...l, y: ys[k]! }))
    }
  }

  // Marker labels on two rows, centred on their line or beside it near an edge; a label that
  // fits on neither row is left to the table.
  const markerRows: { x: number; label: string; row: number | null; anchor: 'start' | 'middle' | 'end' }[] = []
  {
    const rowEnds = [-Infinity, -Infinity]
    for (const mk of [...(block.markers ?? [])].sort((a, b) => a.x - b.x)) {
      const x = sx(mk.x)
      const w = mk.label.length * 6 + 8
      const anchor = x + w / 2 > width ? 'end' : x - w / 2 < 0 ? 'start' : 'middle'
      const from = anchor === 'end' ? x - w : anchor === 'start' ? x : x - w / 2
      const row = rowEnds.findIndex((end) => from > end + 4)
      if (row >= 0) rowEnds[row] = from + w
      markerRows.push({ x, label: mk.label, row: row >= 0 ? row : null, anchor })
    }
  }

  const nearest = (px: number) => {
    if (xs.length === 0) return null
    const x = xMin + ((px - m.left) / plotW) * (xMax - xMin)
    let best = xs[0]!
    for (const v of xs) if (Math.abs(v - x) < Math.abs(best - x)) best = v
    return best
  }
  const onMove = (e: PointerEvent<SVGRectElement>) => {
    const rect = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    setCursor(nearest(e.clientX - rect.left))
  }
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft' && e.key !== 'Home' && e.key !== 'End') return
    e.preventDefault()
    const idx = cursor == null ? -1 : xs.indexOf(cursor)
    const next =
      e.key === 'Home' ? 0 : e.key === 'End' ? xs.length - 1 : e.key === 'ArrowRight' ? Math.min(xs.length - 1, idx + 1) : Math.max(0, idx - 1)
    setCursor(xs[next] ?? null)
  }

  // Table view: the values at each tick of the time axis.
  const tableXs = xTicks.values.filter((v) => v >= xMin && v <= xMax)
  const table = (
    <DataTable
      head={[block.x.label ?? '', ...series.map(nameOf)]}
      numeric={[false, ...series.map(() => true)]}
      rows={tableXs
        .map((x) => [x, series.map((s) => valueAt(s.points, x))] as const)
        .filter(([, values]) => values.some((v) => v != null))
        .map(([x, values]) => [fx(x), ...values.map((v) => (v == null ? '–' : fy(v)))])}
    />
  )
  // The legend names the lines when their ends do not: more than four lines, or no room for the names.
  const legend = multi && width > 0 && !direct ? (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
      {series.map((s) => (
        <li key={s.name} className="flex min-w-0 items-center gap-1.5">
          <LineKey color={s.color} />
          <SeriesName s={s} label={nameOf(s)} byClass={byClass} />
        </li>
      ))}
    </ul>
  ) : null

  const label = [block.title, block.caption].filter(Boolean).join('. ')
  return (
    <ChartFrame title={block.title} caption={block.caption} table={table} legend={legend}>
      {/* The y axis' name above its values: inside the plot it would run into them. */}
      {block.y.label && <p className="-mb-2 text-xs text-ink-muted">{block.y.label}</p>}
      <div ref={wrapRef} className="relative w-full" style={{ height }}>
        {width > 0 && (
          <svg
            width={width}
            height={height}
            role="img"
            aria-label={`${label || 'Graphique'}. Flèches gauche et droite pour lire les valeurs ; le bouton Tableau les donne toutes.`}
            tabIndex={0}
            onKeyDown={onKey}
            onFocus={() => setCursor((c) => c ?? xs[xs.length - 1] ?? null)}
            onBlur={() => setCursor(null)}
            className="block overflow-visible rounded-md focus-visible:outline-offset-4"
          >
            {/* Grid and axes: hairlines one step off the surface. */}
            {yTicks.values
              .filter((v) => v >= yMin && v <= yMax)
              .map((v) => (
                <g key={`y${v}`}>
                  <line x1={m.left} x2={m.left + plotW} y1={sy(v)} y2={sy(v)} stroke={v === yMin ? AXIS : GRID} strokeWidth={1} />
                  <text x={m.left - 8} y={sy(v)} dy="0.32em" textAnchor="end" fontSize={11} fill={INK_FAINT} className="tabular">
                    {formatTick(v, block.y, yTicks.step)}
                  </text>
                </g>
              ))}
            {tableXs.map((v) => (
              <text key={`x${v}`} x={sx(v)} y={m.top + plotH + 17} textAnchor="middle" fontSize={11} fill={INK_FAINT} className="tabular">
                {formatTick(v, block.x, xTicks.step)}
              </text>
            ))}
            {block.x.label && (
              <text x={m.left + plotW / 2} y={height - 4} textAnchor="middle" fontSize={11} fill={INK_MUTED}>
                {block.x.label}
              </text>
            )}

            {/* Markers (events) and the reference: dashed, in the secondary ink. */}
            {markerRows.map((mk, i) => (
              <g key={`m${i}`}>
                <line x1={mk.x} x2={mk.x} y1={m.top} y2={m.top + plotH} stroke={INK_FAINT} strokeWidth={1.5} strokeDasharray="6 4" opacity={0.7} />
                {mk.row != null && (
                  <text
                    x={mk.x + (mk.anchor === 'end' ? 3 : mk.anchor === 'start' ? -3 : 0)}
                    y={m.top - 8 - mk.row * 13}
                    textAnchor={mk.anchor}
                    fontSize={10.5}
                    fill={INK_MUTED}
                    {...HALO}
                  >
                    {mk.label}
                  </text>
                )}
              </g>
            ))}
            {block.reference && (
              <g>
                <line
                  x1={m.left}
                  x2={m.left + plotW}
                  y1={clampY(block.reference.value)}
                  y2={clampY(block.reference.value)}
                  stroke={INK_FAINT}
                  strokeWidth={1.5}
                  strokeDasharray="6 4"
                />
                {/* On the left: the line ends and their names are on the right. */}
                <text x={m.left + 4} y={clampY(block.reference.value) - 5} fontSize={10.5} fill={INK_MUTED} {...HALO}>
                  {block.reference.label} · {fy(block.reference.value)}
                </text>
              </g>
            )}

            {/* Data: a wash under a lone series, 2 px lines, end dots ringed with the surface. */}
            {!multi && series[0] && series[0].points.length > 1 && (
              <path
                d={`M${sx(series[0].points[0]![0])},${sy(yMin)} ${series[0].points.map(([x, y]) => `L${sx(x)},${clampY(y)}`).join(' ')} L${sx(series[0].points[series[0].points.length - 1]![0])},${sy(yMin)} Z`}
                fill={series[0].color}
                opacity={0.1}
              />
            )}
            {series.map((s) => (
              <path
                key={s.name}
                d={s.points.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${sx(x)},${clampY(y)}`).join(' ')}
                fill="none"
                stroke={s.color}
                strokeWidth={2}
                strokeLinejoin="round"
                strokeLinecap="round"
              />
            ))}
            {/* Leaders, under the dots, for labels away from their line's end. */}
            {labels.map((l) => {
              if (Math.abs(l.x - l.ex) <= 14 && Math.abs(l.y - l.ey) <= 3) return null
              const toward = l.anchor === 'start' ? 1 : -1
              const others = labels.filter((o) => o.i !== l.i).map((o) => [o.ex, o.ey] as const)
              const d = leaderPath(l.ex, l.ey, l.x - 3 * toward, l.y, others)
              return <path key={`k${l.i}`} d={d} fill="none" stroke={series[l.i]!.color} strokeWidth={1} opacity={0.8} pointerEvents="none" />
            })}
            {series.map((s) => {
              const [x, y] = s.points[s.points.length - 1]!
              return <circle key={`e${s.name}`} cx={sx(x)} cy={clampY(y)} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} />
            })}
            {labels.map((l) => {
              const s = series[l.i]!
              return (
                <text
                  key={`l${l.i}`}
                  x={l.x}
                  y={l.y}
                  dy="0.32em"
                  textAnchor={l.anchor}
                  fontSize={11.5}
                  fill={byClass && s.character ? classColor(s.character.class) : INK_MUTED}
                  pointerEvents="none"
                  {...HALO}
                >
                  {l.name}
                  {l.value && (
                    <tspan dx={4} fill={INK} fontWeight={600} className="tabular">
                      {l.value}
                    </tspan>
                  )}
                </text>
              )
            })}

            {/* Crosshair. */}
            {cursor != null && (
              <g pointerEvents="none">
                <line x1={sx(cursor)} x2={sx(cursor)} y1={m.top} y2={m.top + plotH} stroke={INK_MUTED} strokeWidth={1} />
                {series.map((s) => {
                  const v = valueAt(s.points, cursor)
                  return v == null ? null : (
                    <circle key={`c${s.name}`} cx={sx(cursor)} cy={clampY(v)} r={4} fill={s.color} stroke={SURFACE} strokeWidth={2} />
                  )
                })}
              </g>
            )}
            <rect
              x={m.left}
              y={m.top}
              width={plotW}
              height={plotH}
              fill="transparent"
              onPointerMove={onMove}
              onPointerDown={onMove}
              onPointerLeave={() => setCursor(null)}
            />
          </svg>
        )}
        {cursor != null && width > 0 && (
          <Tooltip x={sx(cursor)} y={m.top} width={width}>
            <p className="mb-1 font-medium text-ink-muted tabular">
              {block.x.label ? `${block.x.label} ` : ''}
              {fx(cursor)}
            </p>
            <ul className="flex flex-col gap-0.5">
              {series.map((s) => {
                const v = valueAt(s.points, cursor)
                return (
                  <li key={s.name} className="flex min-w-0 items-center gap-2">
                    <LineKey color={s.color} />
                    <span className="font-semibold text-ink tabular">{v == null ? '–' : fy(v)}</span>
                    <span className="flex min-w-0 text-ink-muted">
                      <SeriesName s={s} label={nameOf(s)} byClass={byClass} isStatic />
                    </span>
                  </li>
                )
              })}
            </ul>
          </Tooltip>
        )}
      </div>
    </ChartFrame>
  )
}

// ---------------------------------------------------------------------------
// Pulls

export function PullsList({ block, players }: { block: RecapPullsBlock; players: PlayerLookup }) {
  // The pulls' gold, dim to bright: the same as an ordinal chart or bars of the same pulls.
  const colors = seriesColors(block.items.length, 'ordinal')
  const withDeaths = block.items.some((p) => p.deaths != null)
  const table = (
    <DataTable
      head={['Pull', 'Issue', 'Boss restant', 'Durée', 'Morts', 'Note']}
      numeric={[false, false, true, true, true, false]}
      rows={block.items.map((p, i) => [
        pullLabel(p.label, i) + (p.at ? ` (${p.at})` : ''),
        p.outcome === 'kill' ? 'Tué' : 'Wipe',
        formatValue(p.bossHealth, { format: 'percent' }),
        formatDuration(p.duration),
        p.deaths ?? '–',
        p.note ?? '',
      ])}
    />
  )
  return (
    <ChartFrame
      title={block.title}
      caption={block.caption ?? (block.enrage ? `Enrage à ${formatDuration(block.enrage)}` : undefined)}
      table={table}
    >
      {/* Columns shared by every pull, so outcomes, durations and deaths line up; on a phone the
          bar goes under its line. */}
      <ol
        className={clsx(
          'grid items-center gap-x-3 gap-y-3.5 sm:gap-x-4',
          withDeaths
            ? 'grid-cols-[minmax(0,1fr)_auto_auto_auto] sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_auto]'
            : 'grid-cols-[minmax(0,1fr)_auto_auto] sm:grid-cols-[auto_minmax(0,1fr)_auto_auto]',
        )}
      >
        {block.items.map((p, i) => {
          const kill = p.outcome === 'kill'
          const done = Math.min(100, Math.max(0, 100 - p.bossHealth))
          return (
            <li key={i} className="col-span-full grid grid-cols-subgrid items-center gap-y-1.5">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="font-medium whitespace-nowrap text-ink">{pullLabel(p.label, i)}</span>
                {p.at && <span className="text-xs text-ink-faint tabular">{p.at}</span>}
              </div>
              <div className="order-last col-span-full flex min-w-0 flex-col gap-1 sm:order-none sm:col-span-1">
                <div
                  role="meter"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={Math.round(done)}
                  aria-label={`${pullLabel(p.label, i)} : boss ${kill ? 'tué' : `à ${formatValue(p.bossHealth, { format: 'percent' })}`}`}
                  className="h-2 w-full overflow-hidden rounded-full bg-surface-3"
                >
                  <div className="h-full rounded-full" style={{ width: `${done}%`, backgroundColor: colors[i] }} />
                </div>
                {p.note && <p className="text-xs text-pretty text-ink-muted">{renderInline(p.note, players)}</p>}
              </div>
              <PullOutcome kill={kill} bossHealth={p.bossHealth} />
              <span className="text-right text-sm text-ink tabular" title="Durée">
                {formatDuration(p.duration)}
              </span>
              {withDeaths && (
                <span className="text-right text-xs whitespace-nowrap text-ink-muted tabular">
                  {p.deaths == null ? '–' : `${p.deaths} ${p.deaths > 1 ? 'morts' : 'mort'}`}
                </span>
              )}
            </li>
          )
        })}
      </ol>
    </ChartFrame>
  )
}

function pullLabel(label: string | undefined, i: number): string {
  return label ?? `Pull ${i + 1}`
}

/** As wide as its column: every pull's outcome has the same size. A kill is gold, as on the boss. */
function PullOutcome({ kill, bossHealth }: { kill: boolean; bossHealth: number }) {
  return kill ? (
    <span className="inline-flex items-center justify-center gap-1.5 rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-gold-strong">
      <span aria-hidden="true" className="size-2 rotate-45 rounded-[1px] bg-gold" />
      Tué
    </span>
  ) : (
    <span className="inline-flex items-center justify-center gap-1 rounded-md border border-line-strong bg-surface-3 px-2 py-0.5 text-xs font-medium whitespace-nowrap text-ink-muted tabular">
      Wipe · {formatValue(bossHealth, { format: 'percent' })}
    </span>
  )
}
