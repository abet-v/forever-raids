// Validation of a recap document (PUT /api/raids/:id/recap, scripts/recap.ts check). Strict:
// an unknown key is refused, so a typo ("colums") fails loudly instead of drawing nothing.
// Boss keys are checked by the store, against the raid's instance. Text comes out trimmed and
// with French spaces.

import { z } from 'zod'
import {
  frenchSpaces,
  RECAP_FORMATS,
  RECAP_LIMITS as L,
  RECAP_TONES,
  type RecapDocument,
} from '../../shared/recap.ts'

/** Text shown on the page: trimmed, with French spaces (no "2 / 716" split over two lines). */
const text = (max: number) => z.string().trim().min(1).max(max).transform(frenchSpaces)
const label = text(L.label)
const optionalLabel = label.optional()
const tone = z.enum(RECAP_TONES).optional()
// JSON has no Infinity nor NaN, and zod refuses them anyway.
const finite = z.number()

const numberStyle = {
  format: z.enum(RECAP_FORMATS).optional(),
  unit: z.string().trim().min(1).max(20).optional(),
  decimals: z.number().int().min(0).max(2).optional(),
}

const span = { span: z.enum(['full', 'half']).optional() }
const titled = { ...span, title: optionalLabel, caption: optionalLabel }

const stat = z.strictObject({
  label,
  value: z.union([finite, label]),
  hint: optionalLabel,
  tone,
  ...numberStyle,
})

const reference = z.strictObject({ value: finite, label })

const headingBlock = z.strictObject({ type: z.literal('heading'), ...span, text: label, subtitle: optionalLabel })

const textBlock = z.strictObject({ type: z.literal('text'), ...span, text: text(L.text) })

const calloutBlock = z.strictObject({
  type: z.literal('callout'),
  ...span,
  tone,
  title: optionalLabel,
  text: text(L.text),
})

const statsBlock = z.strictObject({
  type: z.literal('stats'),
  ...span,
  items: z.array(stat).min(1).max(L.stats),
})

const columnKey = z
  .string()
  .regex(/^[A-Za-z0-9_-]{1,32}$/, 'clé de colonne : lettres, chiffres, - et _ (32 au plus)')

const tableBlock = z
  .strictObject({
    type: z.literal('table'),
    ...titled,
    columns: z
      .array(
        z.strictObject({
          key: columnKey,
          label,
          kind: z.enum(['text', 'number', 'player', 'bar']).optional(),
          ...numberStyle,
        }),
      )
      .min(1)
      .max(L.columns),
    rows: z
      .array(z.record(z.string(), z.union([finite, z.string().trim().max(L.cell).transform(frenchSpaces), z.null()])))
      .max(L.rows),
  })
  .superRefine((table, ctx) => {
    const keys = new Set<string>()
    table.columns.forEach((col, i) => {
      if (keys.has(col.key)) ctx.addIssue({ code: 'custom', message: `colonne « ${col.key} » en double`, path: ['columns', i, 'key'] })
      keys.add(col.key)
    })
    table.rows.forEach((row, i) => {
      for (const key of Object.keys(row))
        if (!keys.has(key)) ctx.addIssue({ code: 'custom', message: `pas de colonne « ${key} »`, path: ['rows', i, key] })
    })
    for (const col of table.columns) {
      if (col.kind !== 'bar' && col.kind !== 'number') continue
      const bad = table.rows.findIndex((row) => row[col.key] != null && typeof row[col.key] !== 'number')
      if (bad >= 0)
        ctx.addIssue({ code: 'custom', message: `la colonne « ${col.key} » attend des nombres`, path: ['rows', bad, col.key] })
    }
  })

const barsBlock = z.strictObject({
  type: z.literal('bars'),
  ...titled,
  ...numberStyle,
  items: z
    .array(z.strictObject({ label, value: finite, note: optionalLabel }))
    .min(1)
    .max(L.bars),
  players: z.boolean().optional(),
  palette: z.enum(['ordinal']).optional(),
  reference: reference.optional(),
})

const axis = z.strictObject({
  label: optionalLabel,
  min: finite.optional(),
  max: finite.optional(),
  ...numberStyle,
})

const chartBlock = z
  .strictObject({
    type: z.literal('chart'),
    ...titled,
    palette: z.enum(['categorical', 'ordinal']).optional(),
    x: axis,
    y: axis,
    series: z
      .array(
        z.strictObject({
          name: label,
          points: z.array(z.tuple([finite, finite])).min(1).max(L.points),
        }),
      )
      .min(1)
      .max(L.series),
    markers: z.array(z.strictObject({ x: finite, label })).max(L.markers).optional(),
    reference: reference.optional(),
  })
  .superRefine((chart, ctx) => {
    for (const [name, a] of [['x', chart.x], ['y', chart.y]] as const)
      if (a.min != null && a.max != null && a.min >= a.max)
        ctx.addIssue({ code: 'custom', message: 'min doit être plus petit que max', path: [name, 'max'] })
  })

const pullsBlock = z.strictObject({
  type: z.literal('pulls'),
  ...titled,
  items: z
    .array(
      z.strictObject({
        label: optionalLabel,
        outcome: z.enum(['kill', 'wipe']),
        duration: finite.min(0).max(24 * 3600),
        bossHealth: finite.min(0).max(100),
        deaths: z.number().int().min(0).max(100).optional(),
        at: z.string().trim().min(1).max(20).optional(),
        note: optionalLabel,
      }),
    )
    .min(1)
    .max(L.pulls),
  enrage: finite.min(1).max(24 * 3600).optional(),
})

const timelineBlock = z.strictObject({
  type: z.literal('timeline'),
  ...titled,
  items: z
    .array(z.strictObject({ at: finite.min(0).max(24 * 3600), label, detail: optionalLabel, tone }))
    .min(1)
    .max(L.timeline),
})

const block = z.discriminatedUnion('type', [
  headingBlock,
  textBlock,
  calloutBlock,
  statsBlock,
  tableBlock,
  barsBlock,
  chartBlock,
  pullsBlock,
  timelineBlock,
])

const section = z.strictObject({
  title: label,
  subtitle: optionalLabel,
  boss: z.string().trim().min(1).max(40).optional(),
  blocks: z.array(block).min(1).max(L.blocksPerSection),
})

export const recapDocumentSchema = z.strictObject({
  title: text(L.title),
  summary: text(L.summary).optional(),
  stats: z.array(stat).max(L.stats).optional(),
  takeaways: z.array(text(L.takeaway)).min(1).max(L.takeaways).optional(),
  sections: z.array(section).max(L.sections),
  source: z
    .strictObject({
      label: optionalLabel,
      url: z.url({ protocol: /^https$/, error: 'lien https attendu' }).max(500),
    })
    .optional(),
})

// The schema and the shared type must describe the same document.
type Parsed = z.infer<typeof recapDocumentSchema>
const sameShape: [Parsed] extends [RecapDocument] ? ([RecapDocument] extends [Parsed] ? true : false) : false = true
void sameShape

/** Problems of a document, as "sections.0.blocks.2.items : …"; empty when it is valid. */
export function recapProblems(data: unknown): string[] {
  const res = recapDocumentSchema.safeParse(data)
  if (res.success) return []
  return res.error.issues.map((issue) => `${issue.path.join('.') || 'document'} : ${issue.message}`)
}
