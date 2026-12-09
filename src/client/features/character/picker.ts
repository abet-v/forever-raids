// Character picker of the "add a character" flows (sign-up form, Roster, an officer adding
// someone to a raid): autocomplete fed by the roster and the armory, then the armory's own
// record of the character picked, so nobody picks a class by hand. Pure helpers, tested in
// tests/client/character-picker.test.ts.

import { DEFAULT_SPEC, specBelongsTo } from '../../../shared/game/specs.ts'
import type { ArmoryCharacter, ArmoryLookup, ArmorySuggestion, Character, ClassKey, SpecKey } from '../../../shared/types.ts'
import { parseCharacterName, type ClassSpecValue } from './characterForm.ts'
import { foldText } from './roster.ts'

/** A first name and a surname, as typed or as the armory spells them. */
export interface NameTarget {
  name: string
  surname: string
}

/** What the manual form starts with when the armory cannot help. */
export interface ManualPrefill {
  name: string
  surname: string
  /** Class a suggestion gave (guild roster, Raider.IO), null when unknown. */
  cls: ClassKey | null
}

/** Pause in typing before the server is asked. */
export const SEARCH_DEBOUNCE_MS = 250
/** The server searches from this many letters on. */
export const SEARCH_MIN_LETTERS = 2
/** A first name and a surname are 49 letters at most. */
export const SEARCH_MAX_LENGTH = 50
export const ROSTER_SUGGESTION_LIMIT = 8
export const SUGGESTION_LIMIT = 20

/** What is sent to the server: one space between words, 50 characters at most. */
export function searchTerm(text: string): string {
  return text.normalize('NFC').trim().replace(/\s+/g, ' ').slice(0, SEARCH_MAX_LENGTH).trim()
}

export function letterCount(text: string): number {
  return text.match(/\p{L}/gu)?.length ?? 0
}

export function canSearchArmory(term: string): boolean {
  return letterCount(term) >= SEARCH_MIN_LETTERS
}

/** Lower case, no accents, no apostrophes (the armory drops them too). */
function fold(s: string): string {
  return foldText(s).replace(/['’ʼ]/g, '')
}

function queryWords(text: string): string[] {
  return fold(text)
    .split(/[\s\-_.]+/)
    .filter(Boolean)
}

/**
 * How well a name matches what was typed, accents and case aside: 0 the exact name, 1 the
 * words start the first name then the surname ("jai port"), 2 each word starts one of them
 * ("port"), 3 each word appears somewhere ("ina"); null for no match.
 */
export function nameMatchScore(name: string, surname: string | null, text: string): number | null {
  const words = queryWords(text)
  if (words.length === 0) return null
  const parts = surname ? [fold(name), fold(surname)] : [fold(name)]
  if (words.length === parts.length && words.every((w, i) => w === parts[i])) return 0
  if (words.length <= parts.length && words.every((w, i) => parts[i]!.startsWith(w))) return 1
  if (words.every((w) => parts.some((p) => p.startsWith(w)))) return 2
  const hay = parts.join(' ')
  if (words.every((w) => hay.includes(w))) return 3
  return null
}

export type RosterEntry = Pick<Character, 'id' | 'name' | 'surname' | 'class' | 'level'> & { archived?: boolean }

const collator = new Intl.Collator('fr-FR', { sensitivity: 'base' })

/**
 * Roster characters matching the text, best matches first, shown at once while the server
 * answers. Guild membership is unknown here: the server's answer fills it in (mergeSuggestions).
 */
export function rosterSuggestions(
  roster: readonly RosterEntry[],
  text: string,
  limit = ROSTER_SUGGESTION_LIMIT,
): ArmorySuggestion[] {
  const scored: { c: RosterEntry; score: number }[] = []
  for (const c of roster) {
    const score = nameMatchScore(c.name, c.surname, text)
    if (score != null) scored.push({ c, score })
  }
  scored.sort(
    (a, b) =>
      a.score - b.score ||
      collator.compare(a.c.name, b.c.name) ||
      collator.compare(a.c.surname ?? '', b.c.surname ?? '') ||
      a.c.id - b.c.id,
  )
  return scored.slice(0, limit).map(({ c }) => ({
    name: c.name,
    surname: c.surname,
    class: c.class,
    level: c.level,
    inGuild: false,
    characterId: c.id,
    archived: c.archived ?? false,
    source: 'roster',
  }))
}

type Named = { name: string; surname: string | null }

/**
 * Identity of a character, as the server has it (characterSlug, names.ts nameKey): case aside,
 * accents kept, apostrophes dropped. "Élise Durand" and "Elise Durand" are two characters; the
 * armory has such twins (an accent is how a taken name gets reused).
 */
function identityKey(c: Named): string {
  const part = (s: string) => s.normalize('NFC').trim().toLocaleLowerCase('fr-FR').replace(/['’ʼ]/g, '')
  return `${part(c.name)} ${part(c.surname ?? '')}`.trim()
}

/** The name with accents and case aside: for matching what was typed, never for telling characters apart. */
function foldedKey(c: Named): string {
  return `${fold(c.name)} ${fold(c.surname ?? '')}`.trim()
}

/** Stable identity of a row (the list is deduplicated on it), so the highlight survives new results. */
export function optionKey(option: SearchOption): string {
  switch (option.kind) {
    case 'suggestion': {
      const s = option.suggestion
      return s.characterId != null ? `id:${s.characterId}` : `name:${identityKey(s)}`
    }
    case 'lookup':
      return 'lookup'
    case 'manual':
      return 'manual'
  }
}

/** Same character: same name, case aside, accents kept. */
export function sameName(a: Named, b: Named): boolean {
  return identityKey(a) === identityKey(b)
}

/**
 * The suggestion carrying the name typed: the same name (accents kept), else the only one with
 * that name accents aside ("elise" typed for "Élise"); -1 when there is none, or two characters
 * differ by their accents only and the text does not say which.
 */
export function exactSuggestionIndex(suggestions: readonly ArmorySuggestion[], text: string): number {
  const parsed = parseCharacterName(text, '')
  if (!parsed.ok) return -1
  const same = suggestions.findIndex((s) => sameName(s, parsed))
  if (same >= 0) return same
  const typed = foldedKey(parsed)
  const folded = suggestions.flatMap((s, i) => (foldedKey(s) === typed ? [i] : []))
  return folded.length === 1 ? folded[0]! : -1
}

/**
 * The roster matches first, then the server's suggestions in its order (roster, guild,
 * Raider.IO). A character both lists have (same id, or same identity: accents kept, as on the
 * server) shows once, with what the server knows on top (guild membership, archived).
 */
export function mergeSuggestions(
  local: readonly ArmorySuggestion[],
  remote: readonly ArmorySuggestion[],
  limit = SUGGESTION_LIMIT,
): ArmorySuggestion[] {
  const out: ArmorySuggestion[] = []
  const byId = new Map<number, number>()
  const byName = new Map<string, number>()
  const add = (s: ArmorySuggestion) => {
    if (s.characterId != null) byId.set(s.characterId, out.length)
    byName.set(identityKey(s), out.length)
    out.push(s)
  }
  for (const s of local) add(s)
  for (const s of remote) {
    const at = (s.characterId != null ? byId.get(s.characterId) : undefined) ?? byName.get(identityKey(s))
    if (at == null) {
      add(s)
      continue
    }
    const mine = out[at]!
    out[at] = {
      ...mine,
      inGuild: mine.inGuild || s.inGuild,
      archived: mine.characterId != null && mine.characterId === s.characterId ? s.archived : mine.archived,
      level: mine.level ?? s.level,
      class: mine.class ?? s.class,
    }
  }
  return out.slice(0, limit)
}

/** Server suggestions for an older text that still match the current one (shown while it loads). */
export function stillMatching(list: readonly ArmorySuggestion[], text: string): ArmorySuggestion[] {
  return list.filter((s) => nameMatchScore(s.name, s.surname, text) != null)
}

/** The text as a first name and a surname, when it is a valid full name ("Jaina Portvaillant"). */
export function fullNameTarget(text: string): NameTarget | null {
  const parsed = parseCharacterName(text, '')
  return parsed.ok && parsed.surname ? { name: parsed.name, surname: parsed.surname } : null
}

/** A suggestion carries the name typed (a full name, or a first name alone): see exactSuggestionIndex. */
export function hasExactSuggestion(suggestions: readonly ArmorySuggestion[], text: string): boolean {
  return exactSuggestionIndex(suggestions, text) >= 0
}

/** The manual form's starting values from what was typed. */
export function typedPrefill(text: string): ManualPrefill {
  const parsed = parseCharacterName(text, '')
  if (parsed.ok) return { name: parsed.name, surname: parsed.surname ?? '', cls: null }
  return { name: searchTerm(text), surname: '', cls: null }
}

/** One row of the autocomplete list. */
export type SearchOption =
  | { kind: 'suggestion'; suggestion: ArmorySuggestion }
  /** "Chercher « Prénom Nom » sur l’armurerie": no suggestion has the full name typed. */
  | { kind: 'lookup'; target: NameTarget }
  /** No lookup available: the character is entered by hand. */
  | { kind: 'manual'; prefill: ManualPrefill }

export interface SearchMode {
  /** Characters can be looked up on the armory (PublicConfig.armory.lookup). */
  lookup: boolean
  /** Roster characters only: no lookup row, no manual row. */
  rosterOnly: boolean
}

/**
 * The suggestions, then one last row when the name typed is not among them: look it up on
 * the armory, or enter it by hand when there is no armory.
 */
export function searchOptions(suggestions: readonly ArmorySuggestion[], text: string, mode: SearchMode): SearchOption[] {
  const options: SearchOption[] = suggestions.map((suggestion) => ({ kind: 'suggestion', suggestion }))
  if (mode.rosterOnly || letterCount(text) < SEARCH_MIN_LETTERS || hasExactSuggestion(suggestions, text)) return options
  if (mode.lookup) {
    const target = fullNameTarget(text)
    if (target) options.push({ kind: 'lookup', target })
  } else {
    options.push({ kind: 'manual', prefill: typedPrefill(text) })
  }
  return options
}

/**
 * Row Enter picks when none is highlighted: the suggestion with the name typed (see
 * exactSuggestionIndex), or the last row when it is the only one. -1 when there is no obvious choice.
 */
export function defaultOptionIndex(options: readonly SearchOption[], text: string): number {
  // Suggestions come first in the options, in the same order.
  const suggestions = options.flatMap((o) => (o.kind === 'suggestion' ? [o.suggestion] : []))
  const exact = exactSuggestionIndex(suggestions, text)
  if (exact >= 0) return exact
  return options.length === 1 && options[0]!.kind !== 'suggestion' ? 0 : -1
}

// ---------------------------------------------------------------------------
// Picker steps

export type PickerState =
  | { step: 'search'; text: string }
  /** A character already on the site. */
  | { step: 'roster'; text: string; characterId: number; suggestion: ArmorySuggestion | null }
  /** Asking the armory for this exact name. */
  | { step: 'lookup'; text: string; target: NameTarget; suggestion: ArmorySuggestion | null }
  | { step: 'manual'; text: string; prefill: ManualPrefill; notice: ManualNotice | null }

export const PICKER_START: PickerState = { step: 'search', text: '' }

/** Where picking a row leads. `text` is kept so "Changer" brings it back. */
export function pickState(option: SearchOption, text: string): PickerState {
  switch (option.kind) {
    case 'lookup':
      return { step: 'lookup', text, target: option.target, suggestion: null }
    case 'manual':
      return { step: 'manual', text, prefill: option.prefill, notice: null }
    case 'suggestion': {
      const s = option.suggestion
      if (s.characterId != null) return { step: 'roster', text, characterId: s.characterId, suggestion: s }
      if (s.surname) return { step: 'lookup', text, target: { name: s.name, surname: s.surname }, suggestion: s }
      // Without a surname the armory cannot be asked: confirm by hand, class preset.
      return {
        step: 'manual',
        text,
        prefill: { name: s.name, surname: '', cls: s.class },
        notice: { tone: 'info', message: NO_SURNAME_TEXT, retry: false },
      }
    }
  }
}

/** Why the manual form is shown. */
export interface ManualNotice {
  tone: 'info' | 'warn' | 'bad'
  message: string
  /** The lookup failed (network, too many requests): it can be tried again. */
  retry: boolean
  /** What to do next, when the message does not say. */
  hint?: string
}

/** After "not found": the name may be wrong, or the profile hidden. */
export const NOT_FOUND_HINT = 'Si le nom est bien écrit, indique la classe à la main ci-dessous. Sinon, corrige-le avec « Changer ».'
/** The armory did not answer: the server's message says when to try again, this says what to do meanwhile. */
export const UNAVAILABLE_HINT = 'En attendant, indique la classe à la main ci-dessous.'

export type PickerResolution =
  | { kind: 'search' }
  | { kind: 'loading'; target: NameTarget }
  /** Found on the armory and not on the site yet: it can be added. */
  | { kind: 'found'; character: ArmoryCharacter }
  /** Found, but it cannot raid with the guild (other faction or ruleset). */
  | { kind: 'blocked'; character: ArmoryCharacter; message: string }
  /** Already on the site (picked from the roster, or the lookup says so). */
  | { kind: 'existing'; characterId: number; character: ArmoryCharacter | null; suggestion: ArmorySuggestion | null }
  /** Entered by hand: no armory, or the armory does not know the character. */
  | { kind: 'manual'; prefill: ManualPrefill; notice: ManualNotice | null }

export const PROBLEM_TEXT: Record<NonNullable<ArmoryCharacter['problem']>, string> = {
  wrong_faction: 'Ce perso n’est pas de la faction de la guilde : il ne peut pas raider avec elle.',
  wrong_ruleset: 'Ce perso joue sur un autre type de royaume que la guilde : il ne peut pas raider avec elle.',
}

const NOT_FOUND_TEXT = 'L’armurerie ne connaît pas ce perso. Indique sa classe à la main.'
const UNAVAILABLE_TEXT = 'L’armurerie ne répond pas pour le moment.'
const NO_SURNAME_TEXT = 'Sans nom de famille, l’armurerie ne peut pas confirmer ce perso : complète-le à la main.'

export interface LookupAnswer {
  data: ArmoryLookup | undefined
  /**
   * Error of the last attempt, kept while a retry runs: the manual form shown after it must
   * stay (with what was typed in it) until an answer replaces it.
   */
  error: unknown
  /** A request is running (first try, or a retry). */
  fetching: boolean
}

/**
 * What to show for a picker state, given the lookup's answer when one was asked. Once the
 * manual form is shown, a retry keeps it until a new answer arrives: only an answer the user
 * asked for (pick, "Réessayer") may replace it.
 */
export function resolvePick(pick: PickerState, lookup: LookupAnswer): PickerResolution {
  switch (pick.step) {
    case 'search':
      return { kind: 'search' }
    case 'roster':
      return { kind: 'existing', characterId: pick.characterId, character: null, suggestion: pick.suggestion }
    case 'manual':
      return { kind: 'manual', prefill: pick.prefill, notice: pick.notice }
    case 'lookup': {
      const prefill: ManualPrefill = { ...pick.target, cls: pick.suggestion?.class ?? null }
      const data = lookup.data
      if (data?.status === 'found') {
        const c = data.character
        if (c.characterId != null) return { kind: 'existing', characterId: c.characterId, character: c, suggestion: pick.suggestion }
        if (c.problem) return { kind: 'blocked', character: c, message: c.problemMessage || PROBLEM_TEXT[c.problem] }
        return { kind: 'found', character: c }
      }
      if (data?.status === 'not_found')
        return {
          kind: 'manual',
          prefill,
          notice: { tone: 'warn', message: data.message || NOT_FOUND_TEXT, retry: false, hint: NOT_FOUND_HINT },
        }
      if (data?.status === 'unavailable')
        return {
          kind: 'manual',
          prefill,
          notice: { tone: 'info', message: data.message || UNAVAILABLE_TEXT, retry: true, hint: UNAVAILABLE_HINT },
        }
      if (lookup.error) {
        const message = lookup.error instanceof Error ? lookup.error.message : String(lookup.error)
        return { kind: 'manual', prefill, notice: { tone: 'bad', message, retry: true } }
      }
      return { kind: 'loading', target: pick.target }
    }
  }
}

/** Identity of what the follow-up form is about: the form starts over when it changes. */
export function resolutionKey(r: PickerResolution): string {
  switch (r.kind) {
    case 'found':
    case 'blocked':
      return `${r.kind}:${identityKey(r.character)}`
    case 'existing':
      return `existing:${r.characterId}`
    case 'manual':
      return `manual:${r.prefill.name}|${r.prefill.surname}|${r.prefill.cls ?? ''}`
    case 'loading':
      return `loading:${identityKey(r.target)}`
    case 'search':
      return 'search'
  }
}

/** Where the talents behind detectedSpec were read, for "D’après tes talents …". */
export function talentsWhere(c: Pick<ArmoryCharacter, 'source'>): string {
  return c.source === 'raiderio' ? 'sur Raider.IO' : 'sur l’armurerie'
}

/** Spec preset for an armory character: the one its talents show, else the class default. */
export function armorySpec(c: Pick<ArmoryCharacter, 'class' | 'detectedSpec'>): SpecKey {
  return c.detectedSpec && specBelongsTo(c.detectedSpec, c.class) ? c.detectedSpec : DEFAULT_SPEC[c.class]
}

/** Class and specs the add form starts with for an armory character. */
export function armoryClassSpec(c: Pick<ArmoryCharacter, 'class' | 'detectedSpec'>): ClassSpecValue {
  return { cls: c.class, spec: armorySpec(c), offspec: null }
}

/** "Jaina Portvaillant", or the first name alone. */
export function displayName(c: { name: string; surname: string | null }): string {
  return c.surname ? `${c.name} ${c.surname}` : c.name
}
