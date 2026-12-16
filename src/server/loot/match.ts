// Ties what the add-on saw in game to the site: players to roster characters, boss and zone
// names to the raid's instance (src/shared/game/raids.ts). Pure functions over plain data.

import { nameKey, parseFullName } from '../names.ts'
import { RAIDS, type BossInfo } from '../../shared/game/raids.ts'
import { CLASS_KEYS, type Character, type ClassKey } from '../../shared/types.ts'

/** Class token from the game ("PRIEST"), null when unknown or empty. */
export function classToken(raw: string | null | undefined): ClassKey | null {
  const v = raw?.trim().toUpperCase()
  return v && (CLASS_KEYS as readonly string[]).includes(v) ? (v as ClassKey) : null
}

/**
 * A game name in the site's display form: "Firstname Surname". The link form
 * "Firstname-Surname" is folded, spaces collapsed; null when it is not a character name.
 */
export function splitPlayerName(raw: string): { name: string; surname: string | null } | null {
  return parseFullName(raw.replace(/\s+/g, ' ').trim())
}

export function displayPlayerName(raw: string): string {
  const parsed = splitPlayerName(raw)
  if (!parsed) return raw.replace(/\s+/g, ' ').trim()
  return parsed.surname ? `${parsed.name} ${parsed.surname}` : parsed.name
}

/** Key grouping the same player whatever the spelling: "alicia-brisecorne", "alicia". */
export function playerKey(raw: string): string {
  const parsed = splitPlayerName(raw)
  return parsed ? nameKey(parsed.name, parsed.surname) : raw.normalize('NFC').trim().toLocaleLowerCase('fr-FR')
}

/** The roster, indexed once for many lookups (an import, a stats page). */
export interface MatchContext {
  /** name_key → character, archived ones included. */
  byKey: ReadonlyMap<string, Character>
  /** first name key → its characters, archived ones included. */
  byFirstName: ReadonlyMap<string, readonly Character[]>
  /** Characters signed up to the raid being filled: they win a tie on a first name. */
  signedUp: ReadonlySet<number> | null
}

export function matchContext(characters: readonly Character[], signedUp?: Iterable<number> | null): MatchContext {
  const byKey = new Map<string, Character>()
  const byFirstName = new Map<string, Character[]>()
  for (const c of characters) {
    byKey.set(nameKey(c.name, c.surname), c)
    const first = nameKey(c.name, null)
    const list = byFirstName.get(first)
    if (list) list.push(c)
    else byFirstName.set(first, [c])
  }
  return { byKey, byFirstName, signedUp: signedUp ? new Set(signedUp) : null }
}

/**
 * The roster character a game name stands for, or null.
 *
 * - "Firstname Surname": the character with exactly that name (archived ones too: their loot is
 *   history), else the only non-archived character with that first name and no surname yet (of
 *   the same class when the game says it), saved before surnames existed.
 * - "Firstname" alone: the only non-archived character with that first name; when several have
 *   it, the only one signed up to the raid, or the only one of the class the game says.
 */
export function matchCharacter(rawName: string, cls: string | null | undefined, ctx: MatchContext): Character | null {
  const parsed = splitPlayerName(rawName)
  if (!parsed) return null
  const klass = classToken(cls)
  const sameFirst = ctx.byFirstName.get(nameKey(parsed.name, null)) ?? []
  if (parsed.surname) {
    const exact = ctx.byKey.get(nameKey(parsed.name, parsed.surname))
    if (exact) return exact
    const surnameless = sameFirst.filter((c) => !c.archived && c.surname == null && (!klass || c.class === klass))
    return surnameless.length === 1 ? surnameless[0]! : null
  }
  const candidates = sameFirst.filter((c) => !c.archived)
  if (candidates.length <= 1) return candidates[0] ?? null
  const signedUp = ctx.signedUp
  const pools: Character[][] = []
  if (signedUp) pools.push(candidates.filter((c) => signedUp.has(c.id)))
  if (klass) {
    pools.push(candidates.filter((c) => c.class === klass))
    if (signedUp) pools.push(candidates.filter((c) => c.class === klass && signedUp.has(c.id)))
  }
  for (const pool of pools) if (pool.length === 1) return pool[0]!
  return null
}

// ---------------------------------------------------------------------------
// Boss and zone names

/** "Del’lynar Chantebois" → "del lynar chantebois": case, accents and punctuation aside. */
export function normalizeLabel(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLocaleLowerCase('fr-FR')
    .replace(/&/g, ' et ')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** The boss of the instance this in-game name stands for (French or English name, or the encounter's), or null. */
export function matchBoss(instance: string, rawName: string | null | undefined): BossInfo | null {
  const bosses = RAIDS[instance]?.bosses ?? []
  const name = normalizeLabel(rawName ?? '')
  if (!name || bosses.length === 0) return null
  const labels = (b: BossInfo) => [b.nameFr, b.nameEn, ...(b.aliases ?? [])].map(normalizeLabel)
  const exact = bosses.find((b) => labels(b).includes(name))
  if (exact) return exact
  // "Ravus and Darlissa" for "Ravus et Darlissa", "Onyxia" for "Onyxia la Noire"...: one name
  // holding the other, when only one boss fits.
  const close = bosses.filter((b) =>
    labels(b).some((label) => {
      const [short, long] = label.length <= name.length ? [label, name] : [name, label]
      return short.length >= 5 && ` ${long} `.includes(` ${short} `)
    }),
  )
  return close.length === 1 ? close[0]! : null
}

/** True when the zone the add-on saw is the raid's instance (or says nothing to compare). */
export function zoneMatches(instance: string, zoneName: string | null | undefined): boolean {
  const raid = RAIDS[instance]
  const zone = normalizeLabel(zoneName ?? '')
  if (!raid || raid.availability === 'custom' || !zone) return true
  return [raid.nameFr, raid.nameEn].some((n) => {
    const label = normalizeLabel(n)
    return label === zone || ` ${zone} `.includes(` ${label} `) || ` ${label} `.includes(` ${zone} `)
  })
}
