// Gear exports pasted by players: the code of our in-game add-on (/fraid) and the JSON of the
// WoWSims Exporter add-on (/wse). Both are checked against the roster character.

import { z } from 'zod'
import { ValidationError } from '../errors.ts'
import type { Character, ClassKey, SpecKey } from '../../shared/types.ts'
import { assertSameClass, assertSameName, classFromName, raceLabel } from './identity.ts'
import { at, isObject, posInt, str } from './json.ts'
import { slotFromInventoryId, sortBySlot, WOWSIMS_SLOT_ORDER } from './slots.ts'
import { KEY_TALENTS, treesFromPoints } from './talents.ts'
import type { DraftItem, DraftSnapshot } from './types.ts'

/** Our add-on's code: this prefix, then the JSON export in base64url. */
const ADDON_CODE_PREFIX = '!FR1!'
/** A code of any version, up to the first character base64 does not use. */
const ADDON_CODE_RE = /!FR\d+![A-Za-z0-9_\-+/=]*/

export interface ImportContext {
  faction: 'Alliance' | 'Horde'
  /** ISO timestamp used as capturedAt. */
  now: string
}

/** Recognises the format and parses it. Throws ValidationError with a message for the player. */
export function parseGearExport(text: string, character: Character, ctx: ImportContext): DraftSnapshot {
  const trimmed = text.trim()
  if (trimmed.startsWith('{')) return parseWowSimsExport(trimmed, character, ctx)
  const candidates = addonCodeCandidates(trimmed)
  if (candidates.length > 0) return parseAddonData(decodeFirst(candidates), character, ctx)
  throw new ValidationError('Colle le code affiché par /fraid en jeu, qui commence par !FR1!, ou un export WoWSims fait avec /wse.')
}

/**
 * Where the code may sit in the pasted text: wrapped over several lines (joined back without
 * the line breaks), or with words or punctuation around it (cut at the first space).
 */
function addonCodeCandidates(text: string): string[] {
  const found = [ADDON_CODE_RE.exec(text.replace(/\s+/g, ''))?.[0], ADDON_CODE_RE.exec(text)?.[0]]
  return [...new Set(found.filter((code): code is string => code != null))]
}

/** The first candidate that decodes; otherwise the first candidate's error. */
function decodeFirst(candidates: readonly string[]): unknown {
  let firstError: unknown = null
  for (const code of candidates) {
    try {
      return decodeAddonCode(code)
    } catch (err) {
      firstError ??= err
    }
  }
  throw firstError
}

// ---------------------------------------------------------------------------
// Item strings

export interface ParsedItemString {
  itemId: number
  enchantId: number | null
  suffixId: number | null
  bonusIds: number[]
}

/**
 * "item:itemID:enchantID:gem1:gem2:gem3:gem4:suffixID:uniqueID:linkLevel:specID:modifiersMask:
 * itemContext:numBonusIDs:bonusID1:..." (the "item:" prefix is optional). Forever's random
 * suffixes are bonus ids; the legacy suffix field is kept when an export fills it.
 */
export function parseItemString(raw: string): ParsedItemString | null {
  const fields = raw.trim().replace(/^.*?item:/, '').split(':')
  const int = (i: number): number => {
    const v = fields[i]
    return v && /^-?\d+$/.test(v) ? Number(v) : 0
  }
  const itemId = int(0)
  if (itemId <= 0) return null
  const bonusCount = Math.min(Math.max(int(12), 0), 16)
  const bonusIds: number[] = []
  for (let i = 0; i < bonusCount; i++) {
    const id = int(13 + i)
    if (id > 0) bonusIds.push(id)
  }
  const enchant = int(1)
  const suffix = int(6)
  return { itemId, enchantId: enchant > 0 ? enchant : null, suffixId: suffix !== 0 ? suffix : null, bonusIds }
}

/**
 * First name and surname of an export. Game names hold no space or hyphen, so a full name
 * given in one field ("Esteban Delsol") is split; a surname given on its own wins.
 */
function splitName(name: string, surname: string | null): { name: string; surname: string | null } {
  const [first = name, rest = null] = name.trim().split(/[\s-]+/)
  return { name: first, surname: surname ?? rest }
}

function draftItem(slot: DraftItem['slot'], parsed: ParsedItemString, itemLevel: number | null): DraftItem {
  return {
    slot,
    itemId: parsed.itemId,
    name: null,
    nameFr: null,
    quality: null,
    icon: null,
    itemLevel: itemLevel != null && itemLevel > 0 ? Math.round(itemLevel) : null,
    enchantId: parsed.enchantId,
    enchant: null,
    suffixId: parsed.suffixId,
    extra: parsed.bonusIds,
    twoHand: null,
  }
}

// ---------------------------------------------------------------------------
// Our add-on: "!FR1!" + base64url(JSON)

const addonSchema = z.object({
  v: z.literal(1),
  name: z.string().trim().min(1).max(40),
  surname: z.string().trim().max(40).optional(),
  class: z.string().max(20),
  race: z.string().max(40).optional(),
  /** Optional: ChrRaces id, which tells the two Skyborne races apart. */
  raceId: z.number().int().optional(),
  level: z.number().int().min(0).max(100),
  /** Optional: guild name. */
  guild: z.string().max(80).optional(),
  /** Points per tree, in the game's tree order. */
  talents: z.array(z.number().min(0).max(100)).max(3),
  /** Optional: [TraitDefinition id, rank] of every talent taken (bear and Shockadin detection). */
  ranks: z.array(z.tuple([z.number().int(), z.number().int()])).max(300).optional(),
  /** [inventory slot id 1-19, item string, item level from the game (0 when unknown)]. */
  items: z.array(z.tuple([z.number().int().min(0).max(19), z.string().max(500), z.number().min(0).max(2000)])).max(40),
})

const UNREADABLE = 'Code illisible. Recopie-le en entier depuis la fenêtre /fraid.'

/** Decodes an add-on code to its JSON object, without checking the fields. */
export function decodeAddonCode(code: string): unknown {
  const compact = code.replace(/\s+/g, '')
  const version = /^!FR(\d+)!/.exec(compact)?.[1]
  if (!version) throw new ValidationError(UNREADABLE)
  if (version !== '1')
    throw new ValidationError('Ce code vient d’une version plus récente de l’add-on, que le site ne sait pas encore lire')
  const payload = compact.slice(ADDON_CODE_PREFIX.length)
  if (!payload || !/^[A-Za-z0-9_\-+/]+=*$/.test(payload)) throw new ValidationError(UNREADABLE)
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  } catch {
    throw new ValidationError(UNREADABLE)
  }
}

function parseAddonData(json: unknown, character: Character, ctx: ImportContext): DraftSnapshot {
  const decoded = addonSchema.safeParse(json)
  if (!decoded.success) throw new ValidationError('Code incomplet. Relance /fraid en jeu et recopie le nouveau code.')
  const data = decoded.data
  assertSameName(character, splitName(data.name, data.surname || null))
  assertSameClass(character, classFromName(data.class), 'export')

  const warnings: string[] = []
  const items: DraftItem[] = []
  for (const [slotId, itemString, itemLevel] of data.items) {
    const slot = slotFromInventoryId(slotId)
    const parsed = parseItemString(itemString)
    if (!slot || !parsed) {
      if (slotId !== 0) warnings.push(`add-on item skipped (slot ${slotId})`)
      continue
    }
    items.push(draftItem(slot, parsed, itemLevel))
  }

  const ranks = data.ranks ? new Map(data.ranks.filter(([, rank]) => rank > 0)) : null
  return {
    source: 'addon',
    capturedAt: ctx.now,
    items: sortBySlot(items),
    level: data.level > 0 ? data.level : null,
    race: raceLabel(data.race || null, { raceId: data.raceId || null, faction: ctx.faction }),
    guild: data.guild?.trim() || null,
    talents: treesFromPoints(character.class, data.talents),
    ranks,
    specHint: null,
    reportedItemLevel: null,
    warnings,
  }
}

// ---------------------------------------------------------------------------
// WoWSims Exporter (/wse) JSON

const wowsimsSchema = z.object({
  name: z.string().trim().min(1).max(60),
  class: z.string().max(20),
  flavor: z.string().max(20).optional(),
  race: z.string().max(40).optional(),
  level: z.number().int().min(0).max(100).optional(),
  talents: z.string().max(200).optional(),
  spec: z.string().max(40).optional(),
  gear: z.object({ items: z.unknown() }),
})

/**
 * WoWSims tree positions of the talents that make a Shockadin (wowsims/forever talent trees:
 * Holy Shock is the 14th talent of Holy, Champion of the Light the 16th of Retribution).
 * Bears are recognised from the exporter's own "feral_bear" spec instead.
 */
const WOWSIMS_KEY_POSITIONS: Partial<Record<ClassKey, { tree: number; index: number; definitionId: number }[]>> = {
  PALADIN: [
    { tree: 0, index: 13, definitionId: KEY_TALENTS.holyShock.definitionId },
    { tree: 2, index: 15, definitionId: KEY_TALENTS.championOfTheLight.definitionId },
  ],
}

/** WoWSims spec names (Env.AddSpec in the exporter) mapped to our keys. */
function wowsimsSpecHint(cls: ClassKey, spec: string | undefined): SpecKey | null {
  const key = spec?.toLowerCase()
  switch (key) {
    case 'arms':
      return 'arms'
    case 'fury':
      return 'fury'
    case 'protection':
      return cls === 'PALADIN' ? 'pprot' : 'prot'
    case 'holy':
      return cls === 'PRIEST' ? 'disc' : 'hpal'
    case 'retribution':
      return 'ret'
    case 'beast_mastery':
      return 'bm'
    case 'marksman':
    case 'marksmanship':
      return 'mm'
    case 'survival':
      return 'sv'
    case 'assassination':
      return 'assa'
    case 'combat':
      return 'combat'
    case 'subtlety':
      return 'sub'
    case 'holy_disc':
    case 'discipline':
      return 'disc'
    case 'shadow':
      return 'shadow'
    case 'elemental':
      return 'ele'
    case 'enhancement':
      return 'enh'
    case 'restoration':
      return cls === 'DRUID' ? 'rdruid' : 'rsham'
    case 'arcane':
    case 'fire':
    case 'frost':
    case 'balance':
    case 'feral':
      return key
    case 'affliction':
      return 'affli'
    case 'demonology':
      return 'demo'
    case 'destruction':
      return 'destro'
    case 'feral_bear':
      return 'bear'
    default:
      return null
  }
}

/** "0500032-05-3": one digit per talent rank, trees separated by "-". */
function wowsimsTalents(talents: string | undefined): string[] | null {
  if (!talents || !/^[0-9-]+$/.test(talents)) return null
  return talents.split('-').slice(0, 3)
}

export function parseWowSimsExport(text: string, character: Character, ctx: ImportContext): DraftSnapshot {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new ValidationError('Export WoWSims illisible. Recopie tout le texte affiché par /wse.')
  }
  const parsed = wowsimsSchema.safeParse(json)
  if (!parsed.success) throw new ValidationError('Cet export WoWSims ne contient pas d’équipement. Refais /wse en jeu.')
  const data = parsed.data
  if (data.flavor && data.flavor.toLowerCase() !== 'forever') throw new ValidationError('Cet export WoWSims ne vient pas de WoW Forever')
  // The exporter takes UnitFullName, so the surname is usually missing.
  assertSameName(character, splitName(data.name, null))
  assertSameClass(character, classFromName(data.class), 'export')

  const rawItems = data.gear.items
  const items: DraftItem[] = []
  WOWSIMS_SLOT_ORDER.forEach((slot, i) => {
    const raw = Array.isArray(rawItems) ? rawItems[i] : isObject(rawItems) ? rawItems[String(i + 1)] : undefined
    const itemId = posInt(at(raw, 'id'))
    if (!itemId) return
    const enchant = posInt(at(raw, 'enchant'))
    const suffix = at(raw, 'random_suffix')
    items.push(
      draftItem(
        slot,
        {
          itemId,
          enchantId: enchant,
          suffixId: typeof suffix === 'number' && Number.isInteger(suffix) && suffix !== 0 ? suffix : null,
          bonusIds: [],
        },
        null,
      ),
    )
  })

  const trees = wowsimsTalents(data.talents)
  const points = trees?.map((t) => [...t].reduce((sum, d) => sum + Number(d), 0)) ?? []
  const positions = WOWSIMS_KEY_POSITIONS[character.class]
  const ranks = trees && positions ? new Map<number, number>() : null
  if (trees && positions && ranks)
    for (const p of positions) {
      const rank = Number(trees[p.tree]?.[p.index] ?? 0)
      if (rank > 0) ranks.set(p.definitionId, rank)
    }

  return {
    source: 'addon',
    capturedAt: ctx.now,
    items: sortBySlot(items),
    level: data.level && data.level > 0 ? data.level : null,
    race: raceLabel(str(data.race), { faction: ctx.faction }),
    guild: null,
    talents: treesFromPoints(character.class, points),
    ranks,
    specHint: wowsimsSpecHint(character.class, data.spec),
    reportedItemLevel: null,
    warnings: [],
  }
}
