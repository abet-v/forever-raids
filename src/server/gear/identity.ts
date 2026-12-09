// Checks that a fetched or pasted profile belongs to the roster character, and the labels
// (class, race, ruleset) the sources give in their own way.

import { HttpError, ValidationError } from '../errors.ts'
import { CLASSES, isClassKey } from '../../shared/game/classes.ts'
import type { Character, ClassKey } from '../../shared/types.ts'
import { deName, fullName, queName } from './text.ts'

/** Blizzard playable class ids. */
const BLIZZARD_CLASS_IDS: Record<number, ClassKey> = {
  1: 'WARRIOR',
  2: 'PALADIN',
  3: 'HUNTER',
  4: 'ROGUE',
  5: 'PRIEST',
  7: 'SHAMAN',
  8: 'MAGE',
  9: 'WARLOCK',
  11: 'DRUID',
}

export function classFromBlizzardId(id: number | null): ClassKey | null {
  return id == null ? null : (BLIZZARD_CLASS_IDS[id] ?? null)
}

/** "MAGE" (UnitClass token), "mage" (WoWSims), "Mage" or "Démoniste" (display names). */
export function classFromName(name: string | null): ClassKey | null {
  if (!name) return null
  const upper = name.trim().toUpperCase()
  if (isClassKey(upper)) return upper
  const lower = name.trim().toLocaleLowerCase('fr-FR')
  const found = Object.values(CLASSES).find(
    (c) => c.nameEn.toLocaleLowerCase('fr-FR') === lower || c.nameFr.toLocaleLowerCase('fr-FR') === lower,
  )
  return found?.key ?? null
}

/** Forever's playable races by race id (ChrRaces), in French. */
const RACES_BY_ID: Record<number, string> = {
  1: 'Humain',
  2: 'Orc',
  3: 'Nain',
  4: 'Elfe de la nuit',
  5: 'Mort-vivant',
  6: 'Tauren',
  7: 'Gnome',
  8: 'Troll',
  95: 'Éolide de l’Ordre suprême',
  96: 'Éolide sculpte-vents',
}

/** Race tokens and English names, squashed (lower case, letters only). */
const RACES_BY_TOKEN: Record<string, string> = {
  human: 'Humain',
  orc: 'Orc',
  dwarf: 'Nain',
  nightelf: 'Elfe de la nuit',
  scourge: 'Mort-vivant',
  undead: 'Mort-vivant',
  tauren: 'Tauren',
  gnome: 'Gnome',
  troll: 'Troll',
  highorderskyborne: 'Éolide de l’Ordre suprême',
  windshaperskyborne: 'Éolide sculpte-vents',
}

/**
 * French race name from whatever the source gives: a race id, a UnitRace token ("NightElf",
 * "Skyborne"), a WoWSims name ("HighOrderSkyborne") or an English name ("Night Elf"). A bare
 * "Skyborne" is told apart by faction. Anything else (already French) is kept as it is.
 */
export function raceLabel(race: string | null, opts: { raceId?: number | null; faction?: 'Alliance' | 'Horde' } = {}): string | null {
  if (opts.raceId != null && RACES_BY_ID[opts.raceId]) return RACES_BY_ID[opts.raceId] ?? null
  if (!race) return null
  const token = race.toLowerCase().replace(/[^a-z]/g, '')
  if (token === 'skyborne') return opts.faction === 'Horde' ? 'Éolide sculpte-vents' : 'Éolide de l’Ordre suprême'
  return RACES_BY_TOKEN[token] ?? race.trim()
}

/** Ruleset ids of the Profile API, by the slug used in our config. */
export const RULESET_IDS: Record<string, number> = { pvp: 1, normal: 2, roleplay: 3, 'roleplay-pvp': 15 }

const RULESET_LABELS: Record<string, string> = { pvp: 'JcJ', normal: 'Normal', roleplay: 'JdR', 'roleplay-pvp': 'JdR-JcJ' }

export function rulesetLabel(slug: string): string {
  return RULESET_LABELS[slug] ?? slug
}

export function rulesetSlugFromId(id: number): string | null {
  return Object.entries(RULESET_IDS).find(([, v]) => v === id)?.[0] ?? null
}

function same(a: string, b: string): boolean {
  return a.normalize('NFC').trim().toLocaleLowerCase('fr-FR') === b.normalize('NFC').trim().toLocaleLowerCase('fr-FR')
}

/**
 * Refuses an export made on another character: the first name must match (case-insensitive),
 * and the surname too when both sides know it.
 */
export function assertSameName(character: Character, exported: { name: string; surname: string | null }): void {
  const sameName = same(character.name, exported.name)
  const sameSurname = !character.surname || !exported.surname || same(character.surname, exported.surname)
  if (sameName && sameSurname) return
  const theirs = fullName(exported.name, exported.surname)
  const ours = fullName(character.name, character.surname)
  throw new ValidationError(`Cet export est celui ${deName(theirs)}, pas ${deName(ours)}`)
}

/** Refuses a profile of another class: the roster's class (and so its specs) would be wrong. */
export function assertSameClass(character: Character, cls: ClassKey | null, origin: 'export' | 'armory'): void {
  if (!cls || cls === character.class) return
  const theirs = CLASSES[cls].nameFr
  const ours = CLASSES[character.class].nameFr
  if (origin === 'export')
    throw new ValidationError(`Cet export vient d’un ${theirs}, alors ${queName(character.name)} est ${ours} dans le roster. Corrige sa classe d’abord.`)
  throw new HttpError(
    409,
    'armory_wrong_class',
    `Sur l’armurerie, ${fullName(character.name, character.surname)} est ${theirs}, pas ${ours} comme dans le roster. Corrige sa classe d’abord.`,
  )
}
