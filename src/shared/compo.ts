// Composition analysis: who is in the raid, which buffs / debuffs / utilities the roster
// brings, what is missing, and where one caster would have to choose (curses, blessings,
// totems of the same element). Pure functions, shared by the web client and the bot.

import { CLASS_KEYS, PRESENT_STATUSES, ROLES, type ClassKey, type Role, type Signup, type SignupStatus, type SpecKey } from './types.ts'
import { EFFECTS, type EffectInfo, type EffectProvider, type ExclusiveSlot } from './game/effects.ts'
import { roleOf } from './game/specs.ts'

export type Coverage = 'covered' | 'maybe' | 'missing'

export interface ProviderMatch {
  signupId: number
  characterId: number
  name: string
  class: ClassKey
  spec: SpecKey
  status: SignupStatus
  /** true: the spec normally has it. false: only with a hybrid talent build. */
  certain: boolean
  groupNo: number | null
}

export interface EffectCoverage {
  effect: EffectInfo
  /** Coverage by the players who will be there (confirmed + late). */
  coverage: Coverage
  /** Present players able to provide it. */
  providers: ProviderMatch[]
  /** Tentative or bench players able to provide it (would help if they come). */
  standby: ProviderMatch[]
  /** For party-scoped effects: groups holding at least one certain provider. */
  groups: number[]
  /**
   * Keys of other effects of the same non-stacking group that are covered. When the effect
   * itself is missing but this is not empty, nothing is lost (e.g. Expose Armor while Sunder
   * Armor is up).
   */
  groupSatisfiedBy: string[]
}

export interface SlotPressure {
  slot: ExclusiveSlot
  class: ClassKey
  /** Present players of that class able to fill the slot. */
  casters: number
  /** Effects of that slot the class could provide, most important first. */
  wanted: EffectInfo[]
}

export interface CompoAnalysis {
  present: Signup[]
  standby: Signup[]
  roleCounts: Record<Role, number>
  classCounts: Record<ClassKey, number>
  specCounts: Record<SpecKey, number>
  effects: EffectCoverage[]
  /** Slots where the class has fewer casters than useful effects. */
  pressures: SlotPressure[]
}

const STANDBY_STATUSES: readonly SignupStatus[] = ['tentative', 'bench']

export function isPresent(s: Pick<Signup, 'status'>): boolean {
  return PRESENT_STATUSES.includes(s.status)
}

/** How a signed-up player relates to one provider entry: certain, possible, or not at all. */
export function matchProvider(p: EffectProvider, cls: ClassKey, spec: SpecKey): 'certain' | 'maybe' | null {
  if (p.class !== cls) return null
  if (p.specs === 'all' || p.specs.includes(spec)) return 'certain'
  if (p.maybeSpecs?.includes(spec)) return 'maybe'
  return null
}

/** Best match of a player for an effect, across its providers. */
export function matchEffect(effect: EffectInfo, cls: ClassKey, spec: SpecKey): 'certain' | 'maybe' | null {
  let best: 'certain' | 'maybe' | null = null
  for (const p of effect.providers) {
    const m = matchProvider(p, cls, spec)
    if (m === 'certain') return 'certain'
    if (m === 'maybe') best = 'maybe'
  }
  return best
}

function toMatch(s: Signup, certain: boolean): ProviderMatch {
  return {
    signupId: s.id,
    characterId: s.characterId,
    name: s.character.name,
    class: s.character.class,
    spec: s.spec,
    status: s.status,
    certain,
    groupNo: s.groupNo,
  }
}

const IMPORTANCE_ORDER = { core: 0, useful: 1, niche: 2 } as const

export function analyzeComposition(signups: readonly Signup[], effects: readonly EffectInfo[] = EFFECTS): CompoAnalysis {
  const present = signups.filter(isPresent)
  const standby = signups.filter((s) => STANDBY_STATUSES.includes(s.status))

  const roleCounts = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>
  const classCounts = Object.fromEntries(CLASS_KEYS.map((c) => [c, 0])) as Record<ClassKey, number>
  const specCounts: Record<SpecKey, number> = {}
  for (const s of present) {
    roleCounts[roleOf(s.spec)] += 1
    classCounts[s.character.class] += 1
    specCounts[s.spec] = (specCounts[s.spec] ?? 0) + 1
  }

  const coverages: EffectCoverage[] = effects.map((effect) => {
    const providers: ProviderMatch[] = []
    for (const s of present) {
      const m = matchEffect(effect, s.character.class, s.spec)
      if (m) providers.push(toMatch(s, m === 'certain'))
    }
    const standbyProviders: ProviderMatch[] = []
    for (const s of standby) {
      const m = matchEffect(effect, s.character.class, s.spec)
      if (m) standbyProviders.push(toMatch(s, m === 'certain'))
    }
    providers.sort((a, b) => Number(b.certain) - Number(a.certain) || a.name.localeCompare(b.name, 'fr'))
    const coverage: Coverage = providers.some((p) => p.certain) ? 'covered' : providers.length > 0 ? 'maybe' : 'missing'
    const groups =
      effect.scope === 'party'
        ? [...new Set(providers.filter((p) => p.certain && p.groupNo != null).map((p) => p.groupNo!))].sort((a, b) => a - b)
        : []
    return { effect, coverage, providers, standby: standbyProviders, groups, groupSatisfiedBy: [] as string[] }
  })

  // Non-stacking groups: a covered member satisfies the others.
  for (const c of coverages) {
    const g = c.effect.group
    if (!g) continue
    c.groupSatisfiedBy = coverages
      .filter((o) => o !== c && o.effect.group === g && o.coverage === 'covered')
      .map((o) => o.effect.key)
  }

  // Slot pressure: per (class, slot), present casters vs effects of the slot that class could give.
  const pressures: SlotPressure[] = []
  const slotEffects = new Map<string, EffectInfo[]>()
  for (const e of effects) {
    if (!e.slot || e.importance === 'niche') continue
    for (const p of e.providers) {
      const k: string = `${p.class}|${e.slot}`
      const list: EffectInfo[] = slotEffects.get(k) ?? []
      if (!list.includes(e)) list.push(e)
      slotEffects.set(k, list)
    }
  }
  for (const [k, list] of slotEffects) {
    const [cls, slot] = k.split('|') as [ClassKey, ExclusiveSlot]
    // Grouped effects (e.g. two ranks of the same family) need one caster per group, not per entry.
    const distinct = new Map<string, EffectInfo>()
    for (const e of list) {
      const id = e.group ?? e.key
      const cur = distinct.get(id)
      if (!cur || IMPORTANCE_ORDER[e.importance] < IMPORTANCE_ORDER[cur.importance]) distinct.set(id, e)
    }
    const wanted = [...distinct.values()].sort((a, b) => IMPORTANCE_ORDER[a.importance] - IMPORTANCE_ORDER[b.importance])
    const casters = present.filter(
      (s) => s.character.class === cls && list.some((e) => matchEffect(e, s.character.class, s.spec) != null),
    ).length
    if (casters > 0 && casters < wanted.length) pressures.push({ slot, class: cls, casters, wanted })
  }
  pressures.sort((a, b) => a.class.localeCompare(b.class) || a.slot.localeCompare(b.slot))

  return { present, standby, roleCounts, classCounts, specCounts, effects: coverages, pressures }
}

/** Party-scoped effects one group gets from its own members (certain providers only). */
export function partyEffectsOf(groupMembers: readonly Signup[], effects: readonly EffectInfo[] = EFFECTS): EffectInfo[] {
  return effects.filter(
    (e) =>
      e.scope === 'party' &&
      groupMembers.some((s) => isPresent(s) && matchEffect(e, s.character.class, s.spec) === 'certain'),
  )
}

/**
 * Effects grouped by category, in the order the categories first appear in the data. Effects keep
 * the data order inside a category; the UI sorts gaps first.
 */
export function byCategory(coverages: readonly EffectCoverage[]): { category: string; items: EffectCoverage[] }[] {
  const out: { category: string; items: EffectCoverage[] }[] = []
  for (const c of coverages) {
    let bucket = out.find((b) => b.category === c.effect.category)
    if (!bucket) {
      bucket = { category: c.effect.category, items: [] }
      out.push(bucket)
    }
    bucket.items.push(c)
  }
  return out
}

export const SLOT_LABELS: Record<ExclusiveSlot, string> = {
  curse: 'malédictions',
  blessing: 'bénédictions',
  aura: 'auras',
  judgement: 'jugements',
  totem_air: 'totems d’air',
  totem_earth: 'totems de terre',
  totem_water: 'totems d’eau',
  totem_fire: 'totems de feu',
  sting: 'piqûres',
}
