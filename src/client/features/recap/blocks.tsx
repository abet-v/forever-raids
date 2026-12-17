// The blocks of a recap section: text, callouts, figures, tables, timelines and the charts.

import { useRef, type ReactNode } from 'react'
import { clsx, useEdgeFade } from '../../components/ui.tsx'
import { CharacterName } from '../../components/wow.tsx'
import type {
  RecapBlock,
  RecapCalloutBlock,
  RecapCell,
  RecapColumn,
  RecapHeadingBlock,
  RecapStat,
  RecapTableBlock,
  RecapTimelineBlock,
  RecapTone,
} from '../../../shared/recap.ts'
import { BarsChart, ChartFrame, LineChart, PullsList } from './charts.tsx'
import { SERIES_COLORS, formatDuration, formatValue, type BlockEdges, type PlayerLookup } from './format.ts'
import { RichText, renderInline } from './RichText.tsx'

export function RecapBlockView({ block, players, edges }: { block: RecapBlock; players: PlayerLookup; edges?: BlockEdges }) {
  switch (block.type) {
    case 'heading':
      return <PartHeading block={block} first={edges?.first} />
    case 'text':
      return <RichText text={block.text} players={players} className="text-[0.95rem] text-ink" />
    case 'callout':
      return <Callout block={block} players={players} edges={edges} />
    case 'stats':
      return <Figures items={block.items} />
    case 'table':
      return <RecapTable block={block} players={players} />
    case 'bars':
      return <BarsChart block={block} players={players} />
    case 'chart':
      return <LineChart block={block} players={players} />
    case 'pulls':
      return <PullsList block={block} players={players} />
    case 'timeline':
      return <Timeline block={block} players={players} />
  }
}

// ---------------------------------------------------------------------------
// Part of a section: a rule, its title, a line under it

export function PartHeading({ block, id, first }: { block: RecapHeadingBlock; id?: string; first?: boolean }) {
  return (
    // A step under the section's title: the body face, smaller, and a caption for a subtitle. Closer
    // to the blocks it opens than to the ones before it. First in its section, it drops the rule:
    // the section's header already draws one.
    <div id={id} className={clsx('-mb-3 scroll-mt-24', !first && 'mt-3 border-t border-line pt-5')}>
      <h3 className="text-[0.95rem] leading-snug font-semibold text-pretty text-gold">{block.text}</h3>
      {block.subtitle && <p className="mt-0.5 text-xs text-pretty text-ink-muted">{block.subtitle}</p>}
    </div>
  )
}

// ---------------------------------------------------------------------------
// Figures: unboxed numbers, label above, context below

const VALUE_TONES: Record<RecapTone, string> = {
  neutral: 'text-ink',
  gold: 'text-gold-strong',
  ok: 'text-ok',
  warn: 'text-warn',
  bad: 'text-bad',
  info: 'text-info',
}

/** Columns when there is room: one row up to five figures, two rows past that. */
const WIDE_COLS: Record<number, string> = {
  1: '@xl:grid-cols-1',
  2: '@xl:grid-cols-2',
  3: '@xl:grid-cols-3',
  4: '@xl:grid-cols-4',
  5: '@xl:grid-cols-5',
}

/**
 * Hairlines between the figures and none around them: two columns in a narrow space, one or two
 * rows in a wide one. The width is the container's (a stats block can fill half a section), not
 * the screen's.
 */
export function Figures({ items, className }: { items: RecapStat[]; className?: string }) {
  const n = items.length
  const cols = n <= 5 ? n : Math.ceil(n / 2)
  const narrowRows = Math.ceil(n / 2)
  const wideRows = Math.ceil(n / cols)
  return (
    <div className={clsx('@container', className)}>
      <dl className={clsx('grid grid-cols-2', WIDE_COLS[cols])}>
        {items.map((s, i) => {
          const row = Math.floor(i / 2)
          const wideRow = Math.floor(i / cols)
          const wideCol = i % cols
          return (
            <div
              key={i}
              className={clsx(
                'flex min-w-0 flex-col border-line',
                i % 2 === 0 ? 'pr-4' : 'border-l pl-4',
                row > 0 && 'border-t pt-3',
                row < narrowRows - 1 && 'pb-3',
                wideCol === 0 ? '@xl:border-l-0 @xl:pl-0' : '@xl:border-l @xl:pl-5',
                wideCol === cols - 1 ? '@xl:pr-0' : '@xl:pr-5',
                wideRow > 0 ? '@xl:border-t @xl:pt-3' : '@xl:border-t-0 @xl:pt-0',
                wideRow < wideRows - 1 ? '@xl:pb-3' : '@xl:pb-0',
              )}
            >
              <dt className="text-xs text-ink-muted">{s.label}</dt>
              <dd className={clsx('mt-0.5 text-2xl leading-tight font-semibold tracking-tight', VALUE_TONES[s.tone ?? 'neutral'])}>
                {typeof s.value === 'number' ? formatValue(s.value, s) : s.value}
              </dd>
              {s.hint && <dd className="mt-0.5 text-xs text-pretty text-ink-faint">{s.hint}</dd>}
            </div>
          )
        })}
      </dl>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Callout: between two rules in its tone, with a drawn icon; no box inside the section's card

const CALLOUT_TONES: Record<RecapTone, { rule: string; ink: string }> = {
  neutral: { rule: 'border-line-strong', ink: 'text-ink-muted' },
  gold: { rule: 'border-gold/45', ink: 'text-gold' },
  ok: { rule: 'border-ok/45', ink: 'text-ok' },
  warn: { rule: 'border-warn/45', ink: 'text-warn' },
  bad: { rule: 'border-bad/50', ink: 'text-bad' },
  info: { rule: 'border-info/45', ink: 'text-info' },
}

function ToneIcon({ tone, className }: { tone: RecapTone; className?: string }) {
  const common = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const }
  return (
    <svg viewBox="0 0 20 20" className={clsx('size-5 shrink-0', className)} aria-hidden="true">
      {tone === 'ok' && (
        <>
          <circle cx="10" cy="10" r="7.25" {...common} />
          <path d="M6.75 10.25 9 12.5l4.25-5" {...common} />
        </>
      )}
      {(tone === 'warn' || tone === 'bad') && (
        <>
          <path d="M10 3 17.5 16.5h-15L10 3Z" {...common} />
          <path d="M10 8.25v3.5M10 14.1v.15" {...common} />
        </>
      )}
      {(tone === 'info' || tone === 'neutral') && (
        <>
          <circle cx="10" cy="10" r="7.25" {...common} />
          <path d="M10 9.25v4.5M10 6.4v.15" {...common} />
        </>
      )}
      {tone === 'gold' && <path d="M10 2.75 17.25 10 10 17.25 2.75 10 10 2.75Z M10 7 13 10 10 13 7 10 10 7Z" {...common} />}
    </svg>
  )
}

function Callout({ block, players, edges }: { block: RecapCalloutBlock; players: PlayerLookup; edges?: BlockEdges }) {
  const tone = block.tone ?? 'gold'
  const t = CALLOUT_TONES[tone]
  return (
    // A rule that would double the section's edge, or the rule over the next part, is left out.
    <aside className={clsx('flex gap-3', t.rule, !edges?.first && 'border-t pt-3.5', !edges?.last && 'border-b pb-3.5')}>
      <ToneIcon tone={tone} className={clsx('mt-0.5', t.ink)} />
      <div className="min-w-0 flex-1">
        {block.title && <p className={clsx('mb-1 font-semibold text-pretty', t.ink)}>{block.title}</p>}
        <RichText text={block.text} players={players} className="text-sm text-ink" />
      </div>
    </aside>
  )
}

// ---------------------------------------------------------------------------
// Table

function columnKind(col: RecapColumn, rows: RecapTableBlock['rows']): NonNullable<RecapColumn['kind']> {
  if (col.kind) return col.kind
  return rows.some((r) => typeof r[col.key] === 'number') && rows.every((r) => r[col.key] == null || typeof r[col.key] === 'number')
    ? 'number'
    : 'text'
}

function RecapTable({ block, players }: { block: RecapTableBlock; players: PlayerLookup }) {
  const scroller = useRef<HTMLDivElement>(null)
  const fade = useEdgeFade(scroller, [block.columns.length, block.rows.length])
  const kinds = block.columns.map((c) => columnKind(c, block.rows))
  const maxOf = (key: string) => Math.max(0, ...block.rows.map((r) => (typeof r[key] === 'number' ? (r[key] as number) : 0)))
  const cell = (value: RecapCell, col: RecapColumn, kind: string): ReactNode => {
    if (value == null || value === '') return <span className="text-ink-faint">–</span>
    if (kind === 'player' && typeof value === 'string') {
      const character = players(value)
      return character ? <CharacterName character={character} className="max-w-full" /> : <span className="text-ink">{value}</span>
    }
    if (typeof value === 'number') {
      const text = formatValue(value, col)
      if (kind !== 'bar') return text
      const max = maxOf(col.key)
      return (
        <span className="flex items-center justify-end gap-2">
          <span className="text-ink">{text}</span>
          <span aria-hidden="true" className="hidden h-1.5 w-16 shrink-0 overflow-hidden rounded-full bg-surface-3 sm:block">
            <span
              className="block h-full rounded-full"
              style={{ width: `${max > 0 ? (Math.max(0, value) / max) * 100 : 0}%`, backgroundColor: SERIES_COLORS[0] }}
            />
          </span>
        </span>
      )
    }
    return value
  }
  return (
    <ChartFrame title={block.title} caption={block.caption}>
      {/* Text wraps and numbers stay whole; a table too wide even so scrolls sideways. */}
      <div ref={scroller} style={fade} className="scrollbar-thin -mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <table className="w-full text-sm">
          <thead>
            <tr>
              {block.columns.map((col, i) => (
                <th
                  key={col.key}
                  scope="col"
                  className={clsx(
                    'border-b border-line px-2 py-2 align-bottom text-xs font-medium text-ink-faint first:pl-0 last:pr-0',
                    kinds[i] === 'number' || kinds[i] === 'bar' ? 'text-right whitespace-nowrap' : 'text-left',
                  )}
                >
                  {col.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {block.rows.map((row, r) => (
              <tr key={r} className="border-b border-line/50 transition-colors last:border-0 hover:bg-surface-2/60">
                {block.columns.map((col, i) => (
                  <td
                    key={col.key}
                    className={clsx(
                      'px-2 py-1.5 align-middle first:pl-0 last:pr-0',
                      kinds[i] === 'number' || kinds[i] === 'bar'
                        ? 'text-right whitespace-nowrap tabular text-ink'
                        : 'min-w-28 break-words text-ink-muted',
                      kinds[i] === 'player' && 'max-w-48',
                    )}
                  >
                    {cell(row[col.key] ?? null, col, kinds[i]!)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </ChartFrame>
  )
}

// ---------------------------------------------------------------------------
// Timeline

const DOT_TONES: Record<RecapTone, string> = {
  neutral: 'bg-line-strong',
  gold: 'bg-gold',
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
  info: 'bg-info',
}

function Timeline({ block, players }: { block: RecapTimelineBlock; players: PlayerLookup }) {
  const items = [...block.items].sort((a, b) => a.at - b.at)
  return (
    <ChartFrame title={block.title} caption={block.caption}>
      <ol className="relative flex flex-col">
        {items.map((item, i) => (
          <li key={i} className="grid grid-cols-[3rem_1rem_minmax(0,1fr)] gap-x-2">
            <span className="pt-px text-right text-sm text-ink-muted tabular">{formatDuration(item.at)}</span>
            <span aria-hidden="true" className="relative flex justify-center">
              {i < items.length - 1 && <span className="absolute top-3 bottom-0 w-px bg-line" />}
              <span className={clsx('relative mt-1.5 size-2.5 rotate-45 rounded-[2px]', DOT_TONES[item.tone ?? 'neutral'])} />
            </span>
            <div className="min-w-0 pb-3">
              <p className="text-sm text-ink">{item.label}</p>
              {item.detail && <p className="mt-0.5 text-xs leading-relaxed text-pretty text-ink-muted">{renderInline(item.detail, players)}</p>}
            </div>
          </li>
        ))}
      </ol>
    </ChartFrame>
  )
}
