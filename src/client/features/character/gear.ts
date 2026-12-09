// Pure helpers for the character sheet: paper-doll layout, slot labels, gear source and
// freshness, talent summary, detected spec. No React here, so the tests run in node.

import { specBelongsTo } from '../../../shared/game/specs.ts'
import type { Character, ClassKey, GearItem, GearSlot, GearSnapshot, GearSource, SpecKey, TalentTree } from '../../../shared/types.ts'
import { formatRelative } from '../../lib/format.ts'

/** Slots in the order of the in-game character sheet. */
export const PAPER_DOLL = {
  left: ['head', 'neck', 'shoulder', 'back', 'chest', 'shirt', 'tabard', 'wrist'],
  right: ['hands', 'waist', 'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2'],
  bottom: ['mainhand', 'offhand', 'ranged'],
} as const satisfies Record<'left' | 'right' | 'bottom', readonly GearSlot[]>

export const SLOT_LABELS: Record<GearSlot, string> = {
  head: 'Tête',
  neck: 'Cou',
  shoulder: 'Épaules',
  back: 'Dos',
  chest: 'Torse',
  shirt: 'Chemise',
  tabard: 'Tabard',
  wrist: 'Poignets',
  hands: 'Mains',
  waist: 'Taille',
  legs: 'Jambes',
  feet: 'Pieds',
  finger1: 'Doigt 1',
  finger2: 'Doigt 2',
  trinket1: 'Bijou 1',
  trinket2: 'Bijou 2',
  mainhand: 'Main droite',
  offhand: 'Main gauche',
  ranged: 'À distance',
}

/** Wowhead icons of the empty slots, as drawn by the game (the cloak slot reuses the chest one). */
export const EMPTY_SLOT_ICONS: Record<GearSlot, string> = {
  head: 'inventoryslot_head',
  neck: 'inventoryslot_neck',
  shoulder: 'inventoryslot_shoulder',
  back: 'inventoryslot_chest',
  chest: 'inventoryslot_chest',
  shirt: 'inventoryslot_shirt',
  tabard: 'inventoryslot_tabard',
  wrist: 'inventoryslot_wrists',
  hands: 'inventoryslot_hands',
  waist: 'inventoryslot_waist',
  legs: 'inventoryslot_legs',
  feet: 'inventoryslot_feet',
  finger1: 'inventoryslot_finger',
  finger2: 'inventoryslot_finger',
  trinket1: 'inventoryslot_trinket',
  trinket2: 'inventoryslot_trinket',
  mainhand: 'inventoryslot_mainhand',
  offhand: 'inventoryslot_offhand',
  ranged: 'inventoryslot_ranged',
}

export interface SlotView {
  slot: GearSlot
  label: string
  item: GearItem | null
}

export interface PaperDollLayout {
  left: SlotView[]
  right: SlotView[]
  bottom: SlotView[]
  /** Number of filled slots. */
  equipped: number
  /** Number of slots on the sheet (19). */
  total: number
}

/** Places the items on the sheet. The first item of a slot wins; unknown slots are ignored. */
export function layoutGear(items: readonly GearItem[] | null | undefined): PaperDollLayout {
  const bySlot = new Map<GearSlot, GearItem>()
  for (const item of items ?? []) if (!bySlot.has(item.slot)) bySlot.set(item.slot, item)
  const view = (slot: GearSlot): SlotView => ({ slot, label: SLOT_LABELS[slot], item: bySlot.get(slot) ?? null })
  const left = PAPER_DOLL.left.map(view)
  const right = PAPER_DOLL.right.map(view)
  const bottom = PAPER_DOLL.bottom.map(view)
  const all = [...left, ...right, ...bottom]
  return { left, right, bottom, equipped: all.filter((s) => s.item).length, total: all.length }
}

/** French name first, then English, then the bare id. */
export function itemName(item: Pick<GearItem, 'nameFr' | 'name' | 'itemId'>): string {
  return item.nameFr?.trim() || item.name?.trim() || `Objet ${item.itemId}`
}

/** Enchant line shown under the item: its text, or a generic word when only the id is known. */
export function enchantLabel(item: Pick<GearItem, 'enchant' | 'enchantId'>): string | null {
  if (item.enchant?.trim()) return item.enchant.trim()
  return item.enchantId ? 'Enchanté' : null
}

export const GEAR_SOURCE_LABELS: Record<GearSource, string> = {
  armory: 'Armurerie Blizzard',
  raiderio: 'Raider.IO',
  addon: 'Add-on',
  manual: 'Saisie manuelle',
}

export function gearSourceLabel(source: GearSource | null | undefined): string {
  return source ? (GEAR_SOURCE_LABELS[source] ?? source) : 'Aucune'
}

/** Item level for display: rounded, or a dash when unknown. */
export function formatIlvl(ilvl: number | null | undefined): string {
  return ilvl == null || !Number.isFinite(ilvl) || ilvl <= 0 ? '–' : String(Math.round(ilvl))
}

// ---------------------------------------------------------------------------
// Freshness

export type Freshness = 'fresh' | 'aging' | 'stale' | 'none'

/** Raids reset weekly: gear older than a week may miss the last loot. */
export const FRESH_DAYS = 7
export const STALE_DAYS = 21
const DAY = 86_400_000

/** "à l’instant", "hier", "il y a 3 jours". A date in the future (clock skew) reads as now. */
export function updatedAgo(iso: string, now: number = Date.now()): string {
  const at = new Date(iso).getTime()
  if (Number.isNaN(at)) return 'à une date inconnue'
  const rel = formatRelative(iso, Math.max(now, at))
  return rel === 'maintenant' ? 'à l’instant' : rel
}

export function gearFreshness(updatedAt: string | null | undefined, now: number = Date.now()): Freshness {
  if (!updatedAt) return 'none'
  const at = new Date(updatedAt).getTime()
  if (Number.isNaN(at)) return 'none'
  const age = now - at
  if (age < FRESH_DAYS * DAY) return 'fresh'
  if (age < STALE_DAYS * DAY) return 'aging'
  return 'stale'
}

// ---------------------------------------------------------------------------
// Talents

/** Tree names of the French client, in the game's tree order. */
const TREES: Record<ClassKey, readonly { fr: string; en: readonly string[] }[]> = {
  WARRIOR: [
    { fr: 'Armes', en: ['arms'] },
    { fr: 'Fureur', en: ['fury'] },
    { fr: 'Protection', en: ['protection'] },
  ],
  PALADIN: [
    { fr: 'Sacré', en: ['holy'] },
    { fr: 'Protection', en: ['protection'] },
    { fr: 'Vindicte', en: ['retribution'] },
  ],
  HUNTER: [
    { fr: 'Maîtrise des bêtes', en: ['beast mastery'] },
    { fr: 'Précision', en: ['marksmanship'] },
    { fr: 'Survie', en: ['survival'] },
  ],
  ROGUE: [
    { fr: 'Assassinat', en: ['assassination'] },
    { fr: 'Combat', en: ['combat'] },
    { fr: 'Finesse', en: ['subtlety'] },
  ],
  PRIEST: [
    { fr: 'Discipline', en: ['discipline'] },
    { fr: 'Sacré', en: ['holy'] },
    { fr: 'Magie de l’ombre', en: ['shadow magic', 'shadow'] },
  ],
  SHAMAN: [
    { fr: 'Combat élémentaire', en: ['elemental combat', 'elemental'] },
    { fr: 'Amélioration', en: ['enhancement'] },
    { fr: 'Restauration', en: ['restoration'] },
  ],
  MAGE: [
    { fr: 'Arcanes', en: ['arcane'] },
    { fr: 'Feu', en: ['fire'] },
    { fr: 'Givre', en: ['frost'] },
  ],
  WARLOCK: [
    { fr: 'Affliction', en: ['affliction'] },
    { fr: 'Démonologie', en: ['demonology'] },
    { fr: 'Destruction', en: ['destruction'] },
  ],
  DRUID: [
    { fr: 'Équilibre', en: ['balance'] },
    { fr: 'Combat farouche', en: ['feral combat', 'feral'] },
    { fr: 'Restauration', en: ['restoration'] },
  ],
}

/**
 * French name of a talent tree. English names and armory slugs ("elemental-combat") are
 * translated; other names (already French) are kept; a missing name falls back to the
 * tree at that position.
 */
export function talentTreeName(cls: ClassKey, index: number, given: string | null | undefined): string {
  const trees = TREES[cls] ?? []
  const raw = given?.trim() ?? ''
  if (raw) {
    const key = raw.toLowerCase().replace(/[-_]+/g, ' ')
    const match = trees.find((t) => t.en.includes(key))
    return match ? match.fr : raw
  }
  return trees[index]?.fr ?? `Arbre ${index + 1}`
}

export interface TalentSummary {
  /** "31/20/0" */
  points: string
  trees: { name: string; points: number }[]
  total: number
}

export function summarizeTalents(talents: readonly TalentTree[] | null | undefined, cls: ClassKey): TalentSummary | null {
  if (!talents || talents.length === 0) return null
  const trees = talents.map((t, i) => ({
    name: talentTreeName(cls, i, t.name),
    points: Number.isFinite(t.points) ? Math.max(0, Math.round(t.points)) : 0,
  }))
  return {
    points: trees.map((t) => t.points).join('/'),
    trees,
    total: trees.reduce((sum, t) => sum + t.points, 0),
  }
}

// ---------------------------------------------------------------------------
// Detected spec

/** The spec read from the talents, when it differs from the main spec and fits the class. */
export function detectedSpecSuggestion(
  character: Pick<Character, 'class' | 'spec'>,
  gear: Pick<GearSnapshot, 'detectedSpec'> | null | undefined,
): SpecKey | null {
  const detected = gear?.detectedSpec
  if (!detected || detected === character.spec || !specBelongsTo(detected, character.class)) return null
  return detected
}

/** Patch that makes `spec` the main spec; the old main spec becomes the offspec when they swap. */
export function promoteSpecPatch(
  character: Pick<Character, 'spec' | 'offspec'>,
  spec: SpecKey,
): { spec: SpecKey; offspec?: SpecKey | null } {
  return character.offspec === spec ? { spec, offspec: character.spec } : { spec }
}
