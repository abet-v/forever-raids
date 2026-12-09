// Talent trees and spec detection. Forever keeps the three vanilla trees per class. Sources
// name the trees in English or French (Battle.net follows the request locale), so trees are
// matched by a normalised name and stored in the class's own tree order.

import type { ClassKey, SpecKey, TalentTree } from '../../shared/types.ts'
import { specBelongsTo } from '../../shared/game/specs.ts'

/** Tree names shown on the site, in the game's tree order. */
const TREE_NAMES_FR: Record<ClassKey, readonly [string, string, string]> = {
  WARRIOR: ['Armes', 'Fureur', 'Protection'],
  PALADIN: ['Sacré', 'Protection', 'Vindicte'],
  HUNTER: ['Maîtrise des bêtes', 'Précision', 'Survie'],
  ROGUE: ['Assassinat', 'Combat', 'Finesse'],
  PRIEST: ['Discipline', 'Sacré', 'Magie de l’ombre'],
  SHAMAN: ['Combat élémentaire', 'Amélioration', 'Restauration'],
  MAGE: ['Arcanes', 'Feu', 'Givre'],
  WARLOCK: ['Affliction', 'Démonologie', 'Destruction'],
  DRUID: ['Équilibre', 'Combat farouche', 'Restauration'],
}

/** Accepted names per tree, already normalised (see normalizeTreeName). */
const TREE_ALIASES: Record<ClassKey, readonly [string[], string[], string[]]> = {
  WARRIOR: [['arms', 'armes'], ['fury', 'fureur'], ['protection']],
  PALADIN: [['holy', 'sacre'], ['protection'], ['retribution', 'vindicte']],
  HUNTER: [['beast mastery', 'beastmastery', 'maitrise des betes'], ['marksmanship', 'precision'], ['survival', 'survie']],
  ROGUE: [['assassination', 'assassinat'], ['combat'], ['subtlety', 'finesse']],
  PRIEST: [['discipline'], ['holy', 'sacre'], ['shadow magic', 'shadow', 'magie de l ombre', 'ombre']],
  SHAMAN: [
    ['elemental combat', 'elemental', 'combat elementaire', 'elementaire'],
    ['enhancement', 'amelioration'],
    ['restoration', 'restauration'],
  ],
  MAGE: [['arcane', 'arcanes'], ['fire', 'feu'], ['frost', 'givre']],
  WARLOCK: [['affliction'], ['demonology', 'demonologie'], ['destruction']],
  DRUID: [['balance', 'equilibre'], ['feral combat', 'feral', 'combat farouche', 'farouche'], ['restoration', 'restauration']],
}

/** Spec key of each tree when it holds the most points. */
const TREE_SPECS: Record<ClassKey, readonly [SpecKey, SpecKey, SpecKey]> = {
  WARRIOR: ['arms', 'fury', 'prot'],
  PALADIN: ['hpal', 'pprot', 'ret'],
  HUNTER: ['bm', 'mm', 'sv'],
  ROGUE: ['assa', 'combat', 'sub'],
  PRIEST: ['disc', 'disc', 'shadow'],
  SHAMAN: ['ele', 'enh', 'rsham'],
  MAGE: ['arcane', 'fire', 'frost'],
  WARLOCK: ['affli', 'demo', 'destro'],
  DRUID: ['balance', 'feral', 'rdruid'],
}

/**
 * Talents that tell builds of the same leading tree apart, by TraitDefinition id (the id the
 * Profile API returns as talent.id and C_Traits as definitionID). Spell ids and names are
 * fallbacks for sources that only give those.
 */
export const KEY_TALENTS = {
  thickHide: { definitionId: 134403, spellId: 16929, names: ['thick hide', 'peau epaisse'] },
  shreddingAttacks: { definitionId: 134406, spellId: 16966, names: ['shredding attacks', 'attaques lacerantes'] },
  holyShock: { definitionId: 134818, spellId: 1311606, names: ['holy shock', 'horion sacre'] },
  championOfTheLight: { definitionId: 142634, spellId: 1311084, names: ['champion of the light', 'champion de la lumiere'] },
} as const

/** "Magie de l'ombre" → "magie de l ombre": no accents, no case, no punctuation. */
function normalizeTreeName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[’'`ʼ_-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** Position of a tree in the class's order (0, 1, 2), or null when the name is unknown. */
export function treeIndex(cls: ClassKey, name: string | null): number | null {
  if (!name) return null
  const key = normalizeTreeName(name)
  const index = TREE_ALIASES[cls].findIndex((aliases) => aliases.includes(key))
  return index === -1 ? null : index
}

/** Trees with their canonical French names; null when no point is spent anywhere. */
export function treesFromPoints(cls: ClassKey, points: readonly (number | null | undefined)[]): TalentTree[] | null {
  const trees = TREE_NAMES_FR[cls].map((name, i) => {
    const p = points[i]
    return { name, points: typeof p === 'number' && Number.isFinite(p) && p > 0 ? Math.round(p) : 0 }
  })
  return trees.some((t) => t.points > 0) ? trees : null
}

/**
 * Trees from named entries (Battle.net specializations). Names are matched in English or
 * French; an unknown name takes the first tree left, in the order the source listed them.
 */
export function treesFromNamed(
  cls: ClassKey,
  entries: readonly { name: string | null; points: number }[],
): { trees: TalentTree[] | null; unknownNames: string[] } {
  const points: (number | null)[] = [null, null, null]
  const unmatched: { name: string | null; points: number }[] = []
  for (const entry of entries) {
    const index = treeIndex(cls, entry.name)
    if (index != null && points[index] == null) points[index] = entry.points
    else unmatched.push(entry)
  }
  for (const entry of unmatched) {
    const free = points.findIndex((p) => p == null)
    if (free === -1) break
    points[free] = entry.points
  }
  return {
    trees: treesFromPoints(cls, points),
    unknownNames: unmatched.map((e) => e.name ?? '(sans nom)'),
  }
}

/** Index of the tree with the most points; a tie goes to the leftmost tree. Null when none. */
function leadingTree(trees: readonly TalentTree[] | null): number | null {
  if (!trees) return null
  let best: number | null = null
  let bestPoints = 0
  for (let i = 0; i < Math.min(trees.length, 3); i++) {
    const points = trees[i]?.points ?? 0
    if (points > bestPoints) {
      best = i
      bestPoints = points
    }
  }
  return best
}

export interface SpecDetectionInput {
  trees: readonly TalentTree[] | null
  /** Talent definition id → rank, when individual talents are known. */
  ranks?: ReadonlyMap<number, number> | null
  /** Spec the source itself names, used when the trees cannot tell. */
  hint?: SpecKey | null
}

/**
 * Spec key from the points per tree: the leading tree decides. Holy and Discipline priests are
 * both "disc". A feral druid is "bear" with Thick Hide and without Shredding Attacks (the
 * WoWSims rule). A paladin with Holy Shock and Champion of the Light is "shock" (best effort).
 */
export function detectSpec(cls: ClassKey, input: SpecDetectionInput): SpecKey | null {
  const hint = input.hint && specBelongsTo(input.hint, cls) ? input.hint : null
  const lead = leadingTree(input.trees)
  const leadSpec = lead == null ? undefined : TREE_SPECS[cls][lead]
  if (leadSpec == null) return hint
  const ranks = input.ranks ?? null
  const rank = (talent: { definitionId: number }) => ranks?.get(talent.definitionId) ?? 0
  let spec: SpecKey = leadSpec
  if (cls === 'DRUID' && spec === 'feral') {
    if (ranks) {
      if (rank(KEY_TALENTS.thickHide) > 0 && rank(KEY_TALENTS.shreddingAttacks) === 0) spec = 'bear'
    } else if (hint === 'bear') {
      spec = 'bear'
    }
  }
  if (cls === 'PALADIN' && rank(KEY_TALENTS.holyShock) > 0 && rank(KEY_TALENTS.championOfTheLight) > 0) spec = 'shock'
  return spec
}

/**
 * Records a talent under its definition id, and under a key talent's id when the entry only
 * matches it by spell id or name. Used for Battle.net talents.
 */
export function addTalentRank(
  ranks: Map<number, number>,
  talent: { definitionId: number | null; spellId: number | null; name: string | null; rank: number },
): void {
  if (talent.rank <= 0) return
  if (talent.definitionId != null) ranks.set(talent.definitionId, talent.rank)
  const name = talent.name ? normalizeTreeName(talent.name) : null
  for (const key of Object.values(KEY_TALENTS)) {
    if (talent.definitionId === key.definitionId) continue
    const bySpell = talent.spellId != null && talent.spellId === key.spellId
    const byName = name != null && (key.names as readonly string[]).includes(name)
    if (bySpell || byName) ranks.set(key.definitionId, Math.max(ranks.get(key.definitionId) ?? 0, talent.rank))
  }
}
