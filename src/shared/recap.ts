// Raid recap: what happened in a raid, read from its logs and published by an officer through the
// API once the analysis is done (scripts/recap.ts, docs/recap-api.md). A document of sections and
// typed blocks: text, stat tiles, tables, bar and line charts, pull comparisons, timelines and
// callouts. The site draws it and never computes it. Shared by the server (validation, storage)
// and the client (drawing). Keep this file free of runtime dependencies.

/** Colour of a stat, a callout or a timeline event: neutral, the site's gold, or a state. */
export const RECAP_TONES = ['neutral', 'gold', 'ok', 'warn', 'bad', 'info'] as const
export type RecapTone = (typeof RECAP_TONES)[number]

/**
 * How a number shows. number: 12 345. compact: 12,3 k. percent: the value is already a
 * percentage (29.1 → 29,1 %). duration: seconds (220 → 3:40, 3960 → 1 h 06).
 */
export const RECAP_FORMATS = ['number', 'compact', 'percent', 'duration'] as const
export type RecapFormat = (typeof RECAP_FORMATS)[number]

/** Number display options shared by stats, columns, bars and chart axes. */
export interface RecapNumberStyle {
  format?: RecapFormat
  /** Shown after the number: "PV", "stacks". Not with percent or duration. */
  unit?: string
  /** Decimals (0 to 2). Default: none for integers, one otherwise. */
  decimals?: number
}

/** A headline number: label, value, and a line of context. */
export interface RecapStat extends RecapNumberStyle {
  label: string
  /** A number (shown with format, unit, decimals) or ready-made text ("5/8", "Kill au 4e pull"). */
  value: number | string
  /** Context under the value: "3 wipes avant", "+41 % vs pull 1". */
  hint?: string
  tone?: RecapTone
}

/** Two consecutive half blocks sit side by side on wide screens. */
export type RecapSpan = 'full' | 'half'

interface BlockBase {
  span?: RecapSpan
}

interface TitledBlock extends BlockBase {
  title?: string
  /** One line under the title: what is measured, where it comes from. */
  caption?: string
}

/**
 * Paragraphs separated by a blank line. "- " starts a point, indented by two spaces a sub-point.
 * **bold**, *italic*, [[Player Name]] for a player (class colour, link to the character),
 * [text](https://…) for a link.
 */
export interface RecapTextBlock extends BlockBase {
  type: 'text'
  text: string
}

/** A framed message: what to remember, what went wrong. Same syntax as text. */
export interface RecapCalloutBlock extends BlockBase {
  type: 'callout'
  tone?: RecapTone
  title?: string
  text: string
}

export interface RecapStatsBlock extends BlockBase {
  type: 'stats'
  items: RecapStat[]
}

export type RecapCell = string | number | null

export interface RecapColumn extends RecapNumberStyle {
  /** Key of the value in each row. */
  key: string
  label: string
  /**
   * text (default for strings), number (default for numbers, right-aligned), player (a character
   * name, in its class colour when the raid knows it), bar (a number with a bar scaled to the
   * column's largest value).
   */
  kind?: 'text' | 'number' | 'player' | 'bar'
}

export interface RecapTableBlock extends TitledBlock {
  type: 'table'
  columns: RecapColumn[]
  /** One object per row, keyed by column key; a missing key is an empty cell. */
  rows: Record<string, RecapCell>[]
}

export interface RecapBar {
  label: string
  value: number
  /** Extra words for the tooltip and the table view: "2 morts", "dont 51 k sur les autres". */
  note?: string
}

/** A horizontal line (charts) or mark (bars) at a value: a target, a limit, an average. */
export interface RecapReference {
  value: number
  label: string
}

/** Ranked horizontal bars, in the order given. */
export interface RecapBarsBlock extends TitledBlock, RecapNumberStyle {
  type: 'bars'
  items: RecapBar[]
  /**
   * The labels are players: bars take their class colour and names open the character. Without
   * it, labels matching the raid's players are treated so.
   */
  players?: boolean
  /**
   * ordinal: the bars follow each other (pull 1 → kill) and go from dim to bright gold, like an
   * ordinal chart and the pulls block, so a pull keeps its colour through the section. Without
   * it, one amber (or the players' class colours).
   */
  palette?: 'ordinal'
  reference?: RecapReference
}

export interface RecapAxis extends RecapNumberStyle {
  label?: string
  min?: number
  max?: number
}

export interface RecapSeries {
  name: string
  /** [x, y] pairs; drawn in x order. */
  points: [number, number][]
}

/** A vertical line on a chart at an x: an event ("Vague 3", "Enrage"). */
export interface RecapMarker {
  x: number
  label: string
}

/** Lines over a shared x axis (time, usually seconds into the fight). */
export interface RecapChartBlock extends TitledBlock {
  type: 'chart'
  /**
   * categorical (default): one colour per series, for distinct things (two healers). ordinal:
   * the series follow each other (pull 1 → kill), from dim to bright gold; the last one is the
   * story.
   */
  palette?: 'categorical' | 'ordinal'
  x: RecapAxis
  y: RecapAxis
  series: RecapSeries[]
  markers?: RecapMarker[]
  reference?: RecapReference
}

export interface RecapPull {
  /** Default "Pull n". */
  label?: string
  outcome: 'kill' | 'wipe'
  /** Seconds. */
  duration: number
  /** Boss health left at the end, in percent: 0 for a kill. */
  bossHealth: number
  deaths?: number
  /** Start time or anything short: "21:23". */
  at?: string
  note?: string
}

/** Tries on one boss, side by side: how far each went, how long, how many deaths. */
export interface RecapPullsBlock extends TitledBlock {
  type: 'pulls'
  items: RecapPull[]
  /** Enrage timer in seconds, shown beside the durations. */
  enrage?: number
}

export interface RecapTimelineItem {
  /** Seconds into the fight. */
  at: number
  label: string
  detail?: string
  tone?: RecapTone
}

export interface RecapTimelineBlock extends TitledBlock {
  type: 'timeline'
  items: RecapTimelineItem[]
}

/**
 * A sub-heading that splits a long section in parts (one section per fight, its parts under
 * headings); the contents list it under its section. Always the whole width.
 */
export interface RecapHeadingBlock extends BlockBase {
  type: 'heading'
  text: string
  subtitle?: string
}

export type RecapBlock =
  | RecapHeadingBlock
  | RecapTextBlock
  | RecapCalloutBlock
  | RecapStatsBlock
  | RecapTableBlock
  | RecapBarsBlock
  | RecapChartBlock
  | RecapPullsBlock
  | RecapTimelineBlock

export type RecapBlockType = RecapBlock['type']

export const RECAP_BLOCK_TYPES = ['heading', 'text', 'callout', 'stats', 'table', 'bars', 'chart', 'pulls', 'timeline'] as const satisfies readonly RecapBlockType[]

/**
 * One fight, or one topic such as consumables. Each claim comes as a sentence before the blocks
 * that prove it; a long section splits into parts with heading blocks (docs/recap-api.md).
 */
export interface RecapSection {
  title: string
  subtitle?: string
  /** Key of a boss of the raid's instance: the section shows the boss and whether it died. */
  boss?: string
  blocks: RecapBlock[]
}

/** What an officer sends (PUT /api/raids/:id/recap). */
export interface RecapDocument {
  /** Headline of the night: "Améthrax et le Puits du chagrin tombent". */
  title: string
  /** One or two sentences (600 characters at most): it opens the first screen, above the figures. */
  summary?: string
  /** Headline numbers under the summary; four or five read best. */
  stats?: RecapStat[]
  /**
   * What to change next time: two or three short points, shown in the lead under the bosses so
   * nobody has to scroll for them. Same marks as text (**bold**, [[Player]]).
   */
  takeaways?: string[]
  sections: RecapSection[]
  /** Where the numbers come from, usually the Warcraft Logs report. */
  source?: { label?: string; url: string }
}

/** A published recap, as the site serves it. */
export interface RaidRecap extends RecapDocument {
  raidId: number
  createdAt: string
  updatedAt: string
  updatedBy: string
}

export const RECAP_LIMITS = {
  title: 120,
  summary: 600,
  /** Labels, names, captions, hints, notes. */
  label: 160,
  text: 6000,
  stats: 8,
  takeaways: 5,
  /** One point of the takeaways. */
  takeaway: 240,
  sections: 24,
  blocksPerSection: 16,
  columns: 8,
  rows: 100,
  cell: 300,
  bars: 50,
  series: 8,
  points: 1500,
  markers: 30,
  pulls: 40,
  timeline: 80,
  /** Characters of the whole document once stored. */
  json: 240_000,
} as const

/** "Puits du chagrin" → "puits-du-chagrin": lower case, no accents, dashes. */
function slug(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
}

/** Ids from bases, "-2", "-3" on repeats; never twice the same. */
function uniqueIds(bases: readonly string[], prefix: string): string[] {
  const seen = new Map<string, number>()
  const used = new Set<string>()
  return bases.map((base) => {
    let n = seen.get(base) ?? 1
    let id = n === 1 ? `${prefix}${base}` : `${prefix}${base}-${n}`
    // "Puits", "Puits" then "Puits 2": the third must not take the second's id.
    while (used.has(id)) id = `${prefix}${base}-${++n}`
    seen.set(base, n + 1)
    used.add(id)
    return id
  })
}

/** Anchor ids of the sections, stable for a title: "recap-puits-du-chagrin", "-2" on repeats. */
export function recapSectionIds(sections: readonly Pick<RecapSection, 'title'>[]): string[] {
  return uniqueIds(
    sections.map((s, i) => slug(s.title) || `section-${i + 1}`),
    'recap-',
  )
}

/**
 * Anchor ids of a section's headings, in block order (null for other blocks):
 * "recap-puits-du-chagrin--dps-sur-le-boss". The double dash keeps them apart from section ids.
 */
export function recapHeadingIds(sectionId: string, blocks: readonly RecapBlock[]): (string | null)[] {
  const headings = blocks.flatMap((b, i) => (b.type === 'heading' ? [{ i, base: slug(b.text) || `partie-${i + 1}` }] : []))
  const ids = uniqueIds(
    headings.map((h) => h.base),
    `${sectionId}--`,
  )
  const out: (string | null)[] = blocks.map(() => null)
  headings.forEach((h, k) => {
    out[h.i] = ids[k]!
  })
  return out
}

/**
 * French typography of a recap's text, applied when it is saved: no line break inside a number
 * ("2 716"), before % or before : ; ! ? and inside « ».
 */
export function frenchSpaces(text: string): string {
  return text
    .replace(/(\d)[ \u00a0](?=\d{3}(?!\d))/g, '$1\u202f')
    .replace(/(\d)[ \u00a0]%/g, '$1\u202f%')
    .replace(/(\S) :(?=\s|$)/g, '$1\u00a0:')
    .replace(/(\S) ([;!?])/g, '$1\u202f$2')
    .replace(/« /g, '«\u00a0')
    .replace(/ »/g, '\u00a0»')
}
