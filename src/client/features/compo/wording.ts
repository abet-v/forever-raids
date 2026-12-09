// French wording of the Compo and Groupes tabs. Pure, so the sentences are unit-tested.

import { SLOT_LABELS, type EffectCoverage, type SlotPressure } from '../../../shared/compo.ts'
import { CLASSES } from '../../../shared/game/classes.ts'
import type { EffectInfo, ExclusiveSlot } from '../../../shared/game/effects.ts'
import { SPECS } from '../../../shared/game/specs.ts'
import type { ClassKey, Signup } from '../../../shared/types.ts'

const CLASS_NOUNS: Record<ClassKey, readonly [one: string, many: string]> = {
  WARRIOR: ['guerrier', 'guerriers'],
  PALADIN: ['paladin', 'paladins'],
  HUNTER: ['chasseur', 'chasseurs'],
  ROGUE: ['voleur', 'voleurs'],
  PRIEST: ['prêtre', 'prêtres'],
  SHAMAN: ['chaman', 'chamans'],
  MAGE: ['mage', 'mages'],
  WARLOCK: ['démoniste', 'démonistes'],
  DRUID: ['druide', 'druides'],
}

/** "démoniste" / "démonistes", lower case, for use inside a sentence. */
export function classNoun(cls: ClassKey, count: number): string {
  const [one, many] = CLASS_NOUNS[cls]
  return count > 1 ? many : one
}

const SLOT_PREFIX = /^(?:Malédiction|Bénédiction|Aura|Jugement|Totem|Piqûre)\s+(?:de la\s+|de l’|des\s+|du\s+|de\s+|d’)?/u

/** Name without its family word: "Malédiction des éléments" → "Éléments", "Totem Furie-des-vents" → "Furie-des-vents". */
export function shortEffectName(effect: Pick<EffectInfo, 'nameFr'>): string {
  const rest = effect.nameFr.replace(SLOT_PREFIX, '')
  if (!rest || rest === effect.nameFr) return effect.nameFr
  return rest.charAt(0).toLocaleUpperCase('fr-FR') + rest.slice(1)
}

/** "2 démonistes pour 3 malédictions : Témérité, Éléments, Faiblesse" */
export function pressureSentence(p: Pick<SlotPressure, 'slot' | 'class' | 'casters' | 'wanted'>): string {
  const names = p.wanted.map(shortEffectName).join(', ')
  return `${p.casters} ${classNoun(p.class, p.casters)} pour ${p.wanted.length} ${SLOT_LABELS[p.slot]} : ${names}`
}

/** Why a slot forces a choice, shown after the pressure sentence. */
export const SLOT_HINTS: Record<ExclusiveSlot, string> = {
  curse: 'Une malédiction par démoniste et par cible.',
  blessing: 'Une bénédiction par paladin et par joueur.',
  aura: 'Une aura active par paladin.',
  judgement: 'Un jugement par paladin et par cible.',
  totem_air: 'Un totem de chaque élément par chaman.',
  totem_earth: 'Un totem de chaque élément par chaman.',
  totem_water: 'Un totem de chaque élément par chaman.',
  totem_fire: 'Un totem de chaque élément par chaman.',
  sting: 'Une piqûre par chasseur et par cible.',
}

/** Scope badge: Raid / Groupe / Par classe / Une cible / Boss. */
export function scopeLabel(effect: Pick<EffectInfo, 'scope' | 'kind'>): string {
  switch (effect.scope) {
    case 'raid':
      return 'Raid'
    case 'party':
      return 'Groupe'
    case 'class_wide':
      return 'Par classe'
    case 'single_target':
      return 'Une cible'
    case 'self':
      return 'Personnel'
    case 'enemy':
      return effect.kind === 'debuff' ? 'Boss' : 'Ennemi'
  }
}

export function scopeHint(effect: Pick<EffectInfo, 'scope' | 'kind'>): string {
  switch (effect.scope) {
    case 'raid':
      return 'Touche tout le raid'
    case 'party':
      return 'Seulement le groupe du lanceur'
    case 'class_wide':
      return 'Une classe entière à la fois'
    case 'single_target':
      return 'Un allié à la fois'
    case 'self':
      return 'Le lanceur seulement'
    case 'enemy':
      return effect.kind === 'debuff' ? 'Posé sur le boss' : 'Utilisé sur un ennemi'
  }
}

/** "a", "a et b", "a, b et c". */
export function listFr(items: readonly string[], conjunction = 'et'): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} ${conjunction} ${items[items.length - 1]}`
}

/** Separators to put between n names: [], [" ou "], [", ", " ou "]... */
export function listSeparators(n: number, conjunction = 'ou'): string[] {
  return Array.from({ length: Math.max(0, n - 1) }, (_, i) => (i === n - 2 ? ` ${conjunction} ` : ', '))
}

/** "si Bob vient", "si Bob ou Alice vient". */
export function standbyText(names: readonly string[]): string {
  return names.length === 0 ? '' : `si ${listFr(names, 'ou')} vient`
}

/** "Dans le groupe 2", "Dans les groupes 1, 3 et 4". */
export function groupsText(groups: readonly number[]): string {
  if (groups.length === 0) return ''
  return groups.length === 1 ? `Dans le groupe ${groups[0]}` : `Dans les groupes ${listFr(groups.map(String))}`
}

// ---------------------------------------------------------------------------
// Role counters

export type Tone = 'ok' | 'warn' | 'bad'

/** Count against the instance's guideline: in range ok, one short warn, more than one short bad, above warn. */
export function roleTone(count: number, target: readonly [number, number] | undefined): Tone | null {
  if (!target) return null
  const [min, max] = target
  if (count < min) return min - count >= 2 || count === 0 ? 'bad' : 'warn'
  if (count > max) return 'warn'
  return 'ok'
}

/** "2", "4 à 6" */
export function rangeText([min, max]: readonly [number, number]): string {
  return min === max ? String(min) : `${min} à ${max}`
}

/** Text twin of the tone colour: "dans le repère", "il en manque 2", "1 de plus". */
export function roleGap(count: number, [min, max]: readonly [number, number]): string {
  if (count < min) return `il en manque ${min - count}`
  if (count > max) return `${count - max} de plus`
  return 'dans le repère'
}

// ---------------------------------------------------------------------------
// Effect statuses and filters

/** covered, maybe (talent-dependent), satisfied (a non-stacking twin is covered), missing. */
export type EffectStatus = 'covered' | 'maybe' | 'satisfied' | 'missing'

export function effectStatus(c: Pick<EffectCoverage, 'coverage' | 'groupSatisfiedBy'>): EffectStatus {
  if (c.coverage === 'covered') return 'covered'
  if (c.groupSatisfiedBy.length > 0) return 'satisfied'
  return c.coverage
}

export type EffectFilter = 'essentials' | 'all' | 'missing'

export const FILTER_LABELS: Record<EffectFilter, string> = {
  essentials: 'Essentiels',
  all: 'Tout',
  missing: 'Ce qui manque',
}

/** essentials: core and useful. all: adds niche. missing: essentials not covered (missing or talent-dependent). */
export function filterEffects<T extends Pick<EffectCoverage, 'effect' | 'coverage' | 'groupSatisfiedBy'>>(
  list: readonly T[],
  filter: EffectFilter,
): T[] {
  return list.filter((c) => {
    if (filter !== 'all' && c.effect.importance === 'niche') return false
    if (filter === 'missing') {
      const s = effectStatus(c)
      return s === 'missing' || s === 'maybe'
    }
    return true
  })
}

// ---------------------------------------------------------------------------
// Group board

/** "groupe 2, place 3" (positions counted from 1). */
export function slotLabel(slot: { groupNo: number; groupPos: number }): string {
  return `groupe ${slot.groupNo}, place ${slot.groupPos + 1}`
}

/** "Bob, Fureur (Guerrier), en retard": a player of the board, for screen readers. */
export function describePlayer(s: Pick<Signup, 'spec' | 'status' | 'character'>): string {
  const spec = SPECS[s.spec]?.nameFr ?? s.spec
  const cls = CLASSES[s.character.class]?.nameFr
  const status = s.status === 'late' ? ', en retard' : s.status === 'tentative' ? ', peut-être' : ''
  return `${s.character.name}, ${cls ? `${spec} (${cls})` : spec}${status}`
}

/** Drop target in the drag-and-drop announcements: a slot, the pool (null), or anything else. */
export function dropTargetText(target: { groupNo: number; groupPos: number } | null | undefined): string {
  if (target === null) return 'la liste « À placer »'
  if (!target) return 'cette zone'
  return `la place ${target.groupPos + 1} du groupe ${target.groupNo}`
}

/** Screen-reader announcement after a move. */
export function moveMessage(
  mover: string,
  target: { groupNo: number; groupPos: number } | null,
  occupant: string | null,
  cameFromGroup: boolean,
): string {
  if (!target) return `${mover} remis à placer.`
  if (occupant && cameFromGroup) return `${mover} et ${occupant} échangés.`
  if (occupant) return `${mover} placé dans le groupe ${target.groupNo}, ${occupant} remis à placer.`
  return `${mover} placé dans le groupe ${target.groupNo}.`
}
