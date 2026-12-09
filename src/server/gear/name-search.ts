// Character name search for the "add a character" flows: what was typed, which names match it,
// and how suggestions from the roster, the guild's armory roster and Raider.IO merge and rank.
// Pure and free of network code: the site uses searchRoster() alone when the gear module is
// missing, and the armory directory (directory.ts) adds the other sources.

import { normalizeName } from '../names.ts'
import { characterSlug } from '../../shared/armory.ts'
import type { ArmorySuggestion, ArmorySuggestionSource, Character, ClassKey } from '../../shared/types.ts'

/** Longer input is cut to this many characters. */
export const MAX_QUERY_LENGTH = 50
export const DEFAULT_SUGGESTIONS = 10
/** Discord's autocomplete shows 25 choices at most. */
export const MAX_SUGGESTIONS = 25
/** Fewer letters than this give no suggestion. */
export const MIN_QUERY_LETTERS = 2

export interface NameQuery {
  /** NFC, trimmed, single spaces, at most MAX_QUERY_LENGTH characters. */
  text: string
  /** Typed words, folded (see foldName), in order. */
  words: string[]
  /** Letters typed, accents included. */
  letters: number
}

/** "Écarlate" → "ecarlate": no accents, no case, ligatures spelt out. Used for matching only. */
export function foldName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('fr-FR')
    .replace(/œ/g, 'oe')
    .replace(/æ/g, 'ae')
    .replace(/ß/g, 'ss')
    .replace(/ø/g, 'o')
}

/** What was typed, or null when it holds fewer than two letters. */
export function parseQuery(raw: string): NameQuery | null {
  const collapsed = raw.normalize('NFC').replace(/\s+/g, ' ').trim()
  const text = Array.from(collapsed).slice(0, MAX_QUERY_LENGTH).join('').trim()
  const letters = text.match(/\p{L}/gu)?.length ?? 0
  if (letters < MIN_QUERY_LETTERS) return null
  // Names are letters only: anything else ("Prénom-Nom", "Prénom.Nom") separates words.
  const words = foldName(text)
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
  return words.length > 0 ? { text, words, letters } : null
}

/** 0: the full name as typed. 1: the first word starts the first name. 2: anything else that matches. */
export type MatchTier = 0 | 1 | 2

/**
 * How well a character matches: every typed word must start the first name or the surname
 * ("est d" and "delso" both find Esteban Delsol). Null when it does not match.
 */
export function matchTier(query: NameQuery, name: string, surname: string | null): MatchTier | null {
  const first = foldName(name)
  const last = surname ? foldName(surname) : null
  if (!query.words.every((w) => first.startsWith(w) || (last != null && last.startsWith(w)))) return null
  const full = last != null ? [first, last] : [first]
  if (query.words.length === full.length && query.words.every((w, i) => w === full[i])) return 0
  return first.startsWith(query.words[0]!) ? 1 : 2
}

export function clampLimit(limit: number | undefined): number {
  if (limit == null || !Number.isFinite(limit)) return DEFAULT_SUGGESTIONS
  return Math.min(Math.max(Math.trunc(limit), 1), MAX_SUGGESTIONS)
}

/** The roster fields a suggestion needs. */
export type RosterEntry = Pick<Character, 'id' | 'name' | 'surname' | 'class' | 'level' | 'archived'>

/** A character from the guild's armory roster or Raider.IO's search. */
export interface ArmoryEntry {
  name: string
  surname: string | null
  cls: ClassKey | null
  level: number | null
}

export interface SuggestionSources {
  roster: readonly RosterEntry[]
  /** Members of the guild set in Réglages, from its armory roster. */
  guild?: readonly ArmoryEntry[]
  raiderio?: readonly ArmoryEntry[]
}

interface Ranked {
  suggestion: ArmorySuggestion
  tier: MatchTier
}

/** Roster first, then guild members, then Raider.IO; archived roster characters last. */
function groupOf(s: ArmorySuggestion): number {
  if (s.source === 'roster') return s.archived ? 3 : 0
  return s.source === 'guild' ? 1 : 2
}

const collator = new Intl.Collator('fr')

function compare(a: Ranked, b: Ranked): number {
  return (
    groupOf(a.suggestion) - groupOf(b.suggestion) ||
    a.tier - b.tier ||
    collator.compare(a.suggestion.name, b.suggestion.name) ||
    collator.compare(a.suggestion.surname ?? '', b.suggestion.surname ?? '')
  )
}

/**
 * Merges the sources, one suggestion per character (same slug): a roster character found in
 * the guild is marked inGuild (and takes its level when the roster has none); a guild member
 * found by Raider.IO stays a guild suggestion. Characters without a surname have no slug and
 * are never merged. Names that are not valid character names (normalizeName) are skipped.
 */
export function rankSuggestions(query: NameQuery, sources: SuggestionSources, limit?: number): ArmorySuggestion[] {
  const bySlug = new Map<string, Ranked>()
  const ranked: Ranked[] = []
  const add = (r: Ranked, slug: string | null) => {
    ranked.push(r)
    if (slug) bySlug.set(slug, r)
  }

  for (const c of sources.roster) {
    const tier = matchTier(query, c.name, c.surname)
    if (tier == null) continue
    const suggestion: ArmorySuggestion = {
      name: c.name,
      surname: c.surname,
      class: c.class,
      level: c.level,
      inGuild: false,
      characterId: c.id,
      archived: c.archived,
      source: 'roster',
    }
    add({ suggestion, tier }, characterSlug(c.name, c.surname))
  }

  const addArmory = (entries: readonly ArmoryEntry[] | undefined, source: ArmorySuggestionSource) => {
    for (const entry of entries ?? []) {
      const name = normalizeName(entry.name)
      const surname = entry.surname ? normalizeName(entry.surname) : null
      if (!name || (entry.surname && !surname)) continue
      const tier = matchTier(query, name, surname)
      if (tier == null) continue
      const slug = characterSlug(name, surname)
      const known = slug ? bySlug.get(slug) : undefined
      if (known) {
        if (source === 'guild') {
          known.suggestion.inGuild = true
          known.suggestion.level ??= entry.level
        }
        known.suggestion.class ??= entry.cls
        continue
      }
      const suggestion: ArmorySuggestion = {
        name,
        surname,
        class: entry.cls,
        level: entry.level,
        inGuild: source === 'guild',
        characterId: null,
        archived: false,
        source,
      }
      add({ suggestion, tier }, slug)
    }
  }
  addArmory(sources.guild, 'guild')
  addArmory(sources.raiderio, 'raiderio')

  return ranked
    .sort(compare)
    .slice(0, clampLimit(limit))
    .map((r) => r.suggestion)
}

/**
 * Suggestions from the site's roster alone (archived characters included, flagged and last).
 * Used when no armory can be asked.
 */
export function searchRoster(roster: readonly RosterEntry[], query: string, opts: { limit?: number } = {}): ArmorySuggestion[] {
  const parsed = parseQuery(query)
  return parsed ? rankSuggestions(parsed, { roster }, opts.limit) : []
}
