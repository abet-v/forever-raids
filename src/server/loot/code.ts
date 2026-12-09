// The in-game add-on's loot code (/butin export): "!FRL1!" then the base64url (no padding) of
// a JSON session (src/shared/loot.ts, LootExport). The add-on's JSON is written by hand in Lua,
// so the reader is lenient where Lua is clumsy: a missing key reads as null or "", an empty
// list may come as {}, booleans may come as 0/1. Anything else wrong is refused with a French
// sentence for the officer who pasted it.

import { z } from 'zod'
import { ValidationError } from '../errors.ts'
import { isLootKind, type LootExport, type LootExportPlayer } from '../../shared/loot.ts'

export const LOOT_CODE_PREFIX = '!FRL1!'
/** A loot code of any version, up to the first character that is neither base64 nor a space. */
const LOOT_CODE_RE = /!FRL(\d+)!([A-Za-z0-9_\-+/=\s]*)/
/** The gear code of /fraid, pasted by mistake. */
const GEAR_CODE_RE = /!FR\d+!/

/** Longest pasted text read; the API refuses bigger bodies anyway. */
const MAX_TEXT = 1_000_000
/** Words after the code ("merci !") that the reader drops to find where the code ends. */
const MAX_TRAILING_WORDS = 20
export const LOOT_LIMITS = { awards: 2000, players: 200, bosses: 100, reserves: 2000 } as const

const NOT_A_CODE = 'Colle le code affiché en jeu par /butin export : il commence par !FRL1!.'
const GEAR_CODE =
  'Ce code est celui du stuff (/fraid). Pour le butin, copie le code de /butin export, qui commence par !FRL1!.'
const NEWER = 'Ce code vient d’une version plus récente de l’add-on, que le site ne sait pas encore lire.'
const UNREADABLE = 'Code illisible ou incomplet. Recopie-le en entier depuis la fenêtre /butin export.'

// ---------------------------------------------------------------------------
// Lenient field readers

/** Lua writes an empty table as {}: read it as an empty list. */
const list = <T extends z.ZodType>(item: T, max: number) =>
  z.preprocess(
    (v) => (v == null || (typeof v === 'object' && !Array.isArray(v) && Object.keys(v).length === 0) ? [] : v),
    z.array(item).max(max),
  )

/** Text with a length cap: missing reads as "", longer is cut (never refused for its length). */
const text = (max: number) =>
  z.preprocess(
    (v) => (v == null ? '' : typeof v === 'number' ? String(v) : v),
    z.string().transform((s) => s.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max)),
  )

/** Player name: required, spaces collapsed. */
const playerName = z
  .string()
  .transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, 60))
  .pipe(z.string().min(1))

const nullableInt = (min: number, max: number) =>
  z.preprocess((v) => (v === undefined ? null : v), z.number().int().min(min).max(max).nullable())

/** Unix seconds up to 2100. */
const unixTime = z.number().int().min(0).max(4_102_444_800)

const bool = z.preprocess((v) => (v === 1 ? true : v === 0 ? false : v), z.boolean())

const zoneSchema = z.preprocess(
  (v) => v ?? {},
  z.object({
    name: text(120),
    instanceId: nullableInt(0, 10_000_000),
    size: nullableInt(0, 100),
  }),
)

/** ["Name Surname", "CLASS"], or {name, class} from a differently written add-on. */
const playerSchema = z.preprocess(
  (v) => (v && typeof v === 'object' && !Array.isArray(v) ? [(v as Record<string, unknown>).name, (v as Record<string, unknown>).class] : v),
  z.tuple([playerName, text(20).optional()]).rest(z.unknown()),
)

const bossSchema = z.object({
  id: nullableInt(0, 10_000_000),
  name: text(120),
  at: unixTime.optional(),
})

const reserveSchema = z.object({
  item: z.number().int().positive().max(10_000_000),
  player: playerName,
  class: text(20),
  plus: z.preprocess((v) => v ?? 0, z.number().int().min(0).max(1000)),
  note: text(200),
})

const awardSchema = z.object({
  uid: z.string().trim().min(1).max(80),
  item: z.number().int().positive().max(10_000_000),
  itemString: text(500),
  name: text(120),
  quality: nullableInt(0, 7),
  ilvl: z.preprocess((v) => v ?? 0, z.number().int().min(0).max(10_000)),
  player: playerName,
  class: text(20),
  kind: z.preprocess((v) => (isLootKind(v) ? v : 'free'), z.enum(['sr', 'ms', 'os', 'free', 'de'])),
  roll: nullableInt(0, 1_000_000),
  boss: nullableInt(0, 10_000_000),
  bossName: text(120),
  at: unixTime.optional(),
  by: text(60),
  traded: z.preprocess((v) => v ?? true, bool),
  note: text(200),
})

const exportSchema = z.object({
  v: z.literal(1),
  kind: z.literal('loot').optional(),
  addon: text(20),
  id: z.string().regex(/^[A-Za-z0-9]{6,32}$/),
  startedAt: unixTime,
  endedAt: z.preprocess((v) => (v === undefined || v === 0 ? null : v), unixTime.nullable()),
  zone: zoneSchema,
  exportedBy: text(60),
  players: list(playerSchema, LOOT_LIMITS.players),
  bosses: list(bossSchema, LOOT_LIMITS.bosses),
  reserves: list(reserveSchema, LOOT_LIMITS.reserves),
  awards: list(awardSchema, LOOT_LIMITS.awards),
})

// ---------------------------------------------------------------------------

/** The JSON of a base64 or base64url payload, padded or not; undefined when it does not read. */
function readPayload(raw: string): unknown {
  const payload = raw.replace(/=+$/, '').replace(/-/g, '+').replace(/_/g, '/')
  if (!payload || payload.length % 4 === 1 || payload.includes('=')) return undefined
  try {
    return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.from(payload, 'base64'))) as unknown
  } catch {
    return undefined
  }
}

/** The JSON object of a pasted code, unchecked. Throws ValidationError. */
function decodeJson(pasted: string): unknown {
  if (typeof pasted !== 'string' || pasted.length > MAX_TEXT) throw new ValidationError(UNREADABLE)
  // Spaces and line breaks inside the code are fine; a prefix cut by a line break is found once
  // the spaces are gone.
  const compact = pasted.replace(/\s+/g, '')
  const match = LOOT_CODE_RE.exec(pasted) ?? LOOT_CODE_RE.exec(compact)
  if (!match) throw new ValidationError(GEAR_CODE_RE.test(compact) ? GEAR_CODE : NOT_A_CODE)
  if (match[1] !== '1') throw new ValidationError(NEWER)
  // Words typed after the code look like more of it: drop them one at a time until it reads.
  const chunks = (match[2] ?? '').trim().split(/\s+/).filter(Boolean)
  const shortest = Math.max(1, chunks.length - MAX_TRAILING_WORDS)
  for (let end = chunks.length; end >= shortest; end -= 1) {
    const json = readPayload(chunks.slice(0, end).join(''))
    if (json !== undefined) return json
  }
  throw new ValidationError(UNREADABLE)
}

/**
 * Decodes and checks a loot code pasted by an officer (whitespace and line breaks anywhere are
 * fine). Throws ValidationError with a French message when it is not a valid version 1 code.
 */
export function decodeLootCode(code: string): LootExport {
  const json = decodeJson(code)
  if (json && typeof json === 'object' && 'v' in json && (json as { v: unknown }).v !== 1 && typeof (json as { v: unknown }).v === 'number')
    throw new ValidationError(NEWER)
  const parsed = exportSchema.safeParse(json)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    const where = issue && issue.path.length > 0 ? ` (champ ${issue.path.join('.')})` : ''
    throw new ValidationError(`Code de butin incomplet ou abîmé${where}. Refais /butin export en jeu et recopie le nouveau code.`)
  }
  const d = parsed.data
  const startedAt = d.startedAt
  const players: LootExportPlayer[] = []
  const seen = new Set<string>()
  for (const p of d.players) {
    const name = p[0]
    const key = name.toLocaleLowerCase('fr-FR')
    if (seen.has(key)) continue
    seen.add(key)
    players.push([name, p[1] ?? ''])
  }
  const uids = new Set<string>()
  for (const a of d.awards) {
    if (uids.has(a.uid)) throw new ValidationError(`Code de butin abîmé : l’attribution ${a.uid} y figure deux fois.`)
    uids.add(a.uid)
  }
  return {
    v: 1,
    kind: 'loot',
    addon: d.addon,
    id: d.id,
    startedAt,
    endedAt: d.endedAt,
    zone: d.zone,
    exportedBy: d.exportedBy,
    players,
    bosses: d.bosses.map((b) => ({ id: b.id, name: b.name, at: b.at ?? startedAt })),
    reserves: d.reserves,
    awards: d.awards.map((a) => ({ ...a, at: a.at && a.at > 0 ? a.at : startedAt })),
  }
}

/** The code the add-on would show for this session (tests, fixtures). */
export function encodeLootCode(data: unknown): string {
  return LOOT_CODE_PREFIX + Buffer.from(JSON.stringify(data), 'utf8').toString('base64url')
}
