// "Remplir automatiquement": places the present players who have no slot yet and keeps every
// existing placement. Forever made most buffs raid-wide, so only the party-only effects decide
// where people go: Mana Spring and Concentration Aura for healers and casters, Devotion Aura for
// tanks and melee, Blood Pact and Vampiric Embrace for whoever shares the group.
//
// Order of the passes: tanks together, a paladin with them, healers grouped around the shamans,
// a shaman for every healer group, the other paladins and shamans spread out, warlocks and shadow
// priests spread over the caster groups, then melee with melee and casters with casters.
// Pure and deterministic: the same players give the same groups, whatever the input order.

import { isPresent, matchEffect } from '../../../shared/compo.ts'
import { CLASSES } from '../../../shared/game/classes.ts'
import { EFFECTS_BY_KEY } from '../../../shared/game/effects.ts'
import { groupCount } from '../../../shared/game/raids.ts'
import { roleOf } from '../../../shared/game/specs.ts'
import type { Signup } from '../../../shared/types.ts'
import { GROUP_SIZE, isOnBoard, type Slot } from './layout.ts'

export type PlayerKind = 'tank' | 'healer' | 'melee' | 'caster' | 'ranged'
type Side = 'melee' | 'caster'

/** Role for group building: ranged hunters apart from the casters, since they need no mana buffs. */
export function playerKind(s: Pick<Signup, 'spec' | 'character'>): PlayerKind {
  switch (roleOf(s.spec)) {
    case 'tank':
      return 'tank'
    case 'healer':
      return 'healer'
    case 'melee':
      return 'melee'
    case 'ranged':
      return s.character.class === 'HUNTER' ? 'ranged' : 'caster'
  }
}

function sideOf(kind: PlayerKind): Side {
  return kind === 'tank' || kind === 'melee' ? 'melee' : 'caster'
}

const PARTY_KEYS = ['mana_spring', 'devotion_aura', 'concentration_aura', 'blood_pact', 'vampiric_embrace'] as const
type PartyKey = (typeof PARTY_KEYS)[number]

/** At most this many tanks per group, so a paladin still fits for Devotion Aura. */
const TANKS_PER_GROUP = 4

interface Player {
  id: number
  kind: PlayerKind
  present: boolean
  gives: ReadonlySet<PartyKey>
}

interface Group {
  no: number
  members: Player[]
  /** Free positions, ascending. */
  free: number[]
  side: Side | null
}

function toPlayer(s: Signup): Player {
  const gives = new Set<PartyKey>()
  for (const key of PARTY_KEYS) {
    const effect = EFFECTS_BY_KEY[key]
    if (effect && matchEffect(effect, s.character.class, s.spec) === 'certain') gives.add(key)
  }
  return { id: s.id, kind: playerKind(s), present: isPresent(s), gives }
}

/** Placement order: class, spec, name, id. Makes the result independent of the input order. */
function compareForPlacement(a: Signup, b: Signup): number {
  return (
    (CLASSES[a.character.class]?.order ?? 99) - (CLASSES[b.character.class]?.order ?? 99) ||
    a.spec.localeCompare(b.spec) ||
    a.character.name.localeCompare(b.character.name, 'fr') ||
    a.id - b.id
  )
}

const has = (g: Group, key: PartyKey): boolean => g.members.some((m) => m.present && m.gives.has(key))
const count = (g: Group, kind: PlayerKind): number => g.members.filter((m) => m.kind === kind).length
const sideCount = (g: Group, side: Side): number => g.members.filter((m) => sideOf(m.kind) === side).length
/** 0: the group is on that side, 1: undecided, 2: the other side. */
const sideRank = (g: Group, side: Side): number => (g.side === side ? 0 : g.side == null ? 1 : 2)

function lexLess(a: readonly number[], b: readonly number[]): boolean {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0
    const y = b[i] ?? 0
    if (x !== y) return x < y
  }
  return false
}

/** Group with a free slot and the lowest rank; ties go to the lowest group number. */
function bestGroup(groups: readonly Group[], rank: (g: Group) => number[]): Group | null {
  let best: Group | null = null
  let bestRank: number[] = []
  for (const g of groups) {
    if (g.free.length === 0) continue
    const r = rank(g)
    if (!best || lexLess(r, bestRank)) {
      best = g
      bestRank = r
    }
  }
  return best
}

/** Existing members decide a group's side; ties stay open unless a tank is there. */
function inferSides(groups: Group[]): void {
  for (const g of groups) {
    const melee = sideCount(g, 'melee')
    const caster = sideCount(g, 'caster')
    g.side = melee > caster ? 'melee' : caster > melee ? 'caster' : count(g, 'tank') > 0 ? 'melee' : null
  }
}

/**
 * Shares the open groups between the melee and caster sides by demand, melee groups first. A side
 * that still needs room gets at least one group, so a lone tank never lands among the healers.
 */
function allocateSides(groups: Group[], todo: readonly Player[]): void {
  const freeOn = (side: Side) => groups.filter((g) => g.side === side).reduce((n, g) => n + g.free.length, 0)
  const demand: Record<Side, number> = {
    melee: todo.filter((p) => sideOf(p.kind) === 'melee').length - freeOn('melee'),
    caster: todo.filter((p) => sideOf(p.kind) === 'caster').length - freeOn('caster'),
  }
  const open = groups.filter((g) => g.side == null && g.free.length > 0)
  const picks: (Side | null)[] = []
  open.forEach((g, i) => {
    const needy = (['melee', 'caster'] as const).filter((s) => demand[s] > 0)
    if (needy.length === 0) {
      picks.push(null)
      return
    }
    // A needy side without any group yet is served before the open groups run out.
    const unserved = needy.filter((s) => !picks.includes(s) && !groups.some((other) => other.side === s))
    const side = unserved.length > 0 && unserved.length >= open.length - i ? unserved[0]! : demand.melee >= demand.caster ? 'melee' : 'caster'
    picks.push(side)
    demand[side] -= g.free.length
  })
  // Melee groups take the lowest numbers, so the tanks usually end up in group 1.
  const ordered = [...picks.filter((s) => s === 'melee'), ...picks.filter((s) => s === 'caster'), ...picks.filter((s) => s == null)]
  open.forEach((g, i) => {
    g.side = ordered[i] ?? null
  })
}

/**
 * Returns the slot of every player who has one after the fill: existing placements unchanged,
 * plus the present players placed now. Present players beyond the raid's capacity (its size,
 * which can be smaller than its groups for a custom outing), tentative players without a slot,
 * and bench or absent players are left out.
 */
export function autoAssignGroups(signups: readonly Signup[], size: number): Map<number, Slot> {
  const groups: Group[] = Array.from({ length: groupCount(size) }, (_, i) => ({
    no: i + 1,
    members: [],
    free: Array.from({ length: GROUP_SIZE }, (_, pos) => pos),
    side: null,
  }))
  const result = new Map<number, Slot>()
  const board = signups.filter(isOnBoard).sort((a, b) => a.id - b.id)

  // Existing placements stay (first come, first served if two claim the same slot).
  for (const s of board) {
    if (s.groupNo == null || s.groupPos == null) continue
    const g = groups[s.groupNo - 1]
    const i = g ? g.free.indexOf(s.groupPos) : -1
    if (!g || i < 0) continue
    g.free.splice(i, 1)
    g.members.push(toPlayer(s))
    result.set(s.id, { groupNo: g.no, groupPos: s.groupPos })
  }

  const todo = board
    .filter((s) => isPresent(s) && !result.has(s.id))
    .sort(compareForPlacement)
    .map(toPlayer)
  // A 12-player outing has 3 groups of 5 but only 12 places.
  let room = Math.max(0, size - result.size)
  if (todo.length === 0 || room === 0) return result

  inferSides(groups)
  allocateSides(groups, todo)

  const placed = new Set<number>()
  const left = (): Player[] => todo.filter((p) => !placed.has(p.id))
  const put = (g: Group, p: Player): void => {
    if (room === 0) return
    const pos = g.free.shift()
    if (pos == null) return
    room -= 1
    g.members.push(p)
    placed.add(p.id)
    result.set(p.id, { groupNo: g.no, groupPos: pos })
  }
  const place = (p: Player, rank: (g: Group) => number[]): void => {
    const g = bestGroup(groups, rank)
    if (g) put(g, p)
  }
  const isShaman = (p: Player) => p.gives.has('mana_spring')
  const isPaladin = (p: Player) => p.gives.has('devotion_aura')

  // 1. Tanks together.
  for (const p of left().filter((p) => p.kind === 'tank'))
    place(p, (g) => [sideRank(g, 'melee'), count(g, 'tank') >= TANKS_PER_GROUP ? 1 : 0, -count(g, 'tank')])

  // 2. A paladin with the tanks (Devotion Aura), a melee one if possible.
  const paladinPreference: Record<PlayerKind, number> = { melee: 0, tank: 1, healer: 2, caster: 3, ranged: 4 }
  const tankGroups = groups
    .filter((g) => count(g, 'tank') > 0)
    .sort((a, b) => count(b, 'tank') - count(a, 'tank') || a.no - b.no)
  for (const g of tankGroups) {
    if (has(g, 'devotion_aura') || g.free.length === 0) continue
    const paladin = left()
      .filter(isPaladin)
      .sort((a, b) => paladinPreference[a.kind] - paladinPreference[b.kind])[0]
    if (!paladin) break
    put(g, paladin)
  }

  // 3. Healers, shamans first and spread out, the others grouped where Mana Spring is.
  const spareShamans = () => left().filter((p) => isShaman(p) && p.kind !== 'healer').length
  const healerOrder = (p: Player) => (isShaman(p) ? 0 : isPaladin(p) ? 1 : 2)
  for (const p of left()
    .filter((p) => p.kind === 'healer')
    .sort((a, b) => healerOrder(a) - healerOrder(b)))
    place(p, (g) => [
      sideRank(g, 'caster'),
      isShaman(p) && has(g, 'mana_spring') ? 1 : 0,
      isPaladin(p) && has(g, 'devotion_aura') ? 1 : 0,
      // Keep the last slot of a group without Mana Spring for a shaman still to come.
      !isShaman(p) && !has(g, 'mana_spring') && g.free.length === 1 && spareShamans() > 0 ? 1 : 0,
      has(g, 'mana_spring') ? 0 : 1,
      -count(g, 'healer'),
    ])

  // 4. A shaman for every healer group still without Mana Spring.
  const shamanPreference: Record<PlayerKind, number> = { caster: 0, melee: 1, ranged: 2, tank: 3, healer: 4 }
  const healerGroups = groups
    .filter((g) => count(g, 'healer') > 0 && g.side !== 'melee')
    .sort((a, b) => count(b, 'healer') - count(a, 'healer') || a.no - b.no)
  for (const g of healerGroups) {
    if (has(g, 'mana_spring') || g.free.length === 0) continue
    const shaman = left()
      .filter(isShaman)
      .sort((a, b) => shamanPreference[a.kind] - shamanPreference[b.kind])[0]
    if (!shaman) break
    put(g, shaman)
  }

  // 5. Other paladins: one per group where possible, on their own side first.
  for (const p of left().filter(isPaladin))
    place(p, (g) => [has(g, 'devotion_aura') ? 1 : 0, sideRank(g, sideOf(p.kind)), -sideCount(g, sideOf(p.kind))])

  // 6. Other shamans: Mana Spring for a caster group that lacks it, else their own side.
  for (const p of left().filter(isShaman))
    place(p, (g) => [
      g.side === 'caster' && !has(g, 'mana_spring') ? 0 : 1,
      sideRank(g, sideOf(p.kind)),
      has(g, 'mana_spring') ? 1 : 0,
    ])

  // 7. Warlocks (Blood Pact) and shadow priests (Vampiric Embrace) spread over the caster groups.
  const spread = (p: Player): PartyKey[] => (['blood_pact', 'vampiric_embrace'] as const).filter((k) => p.gives.has(k))
  for (const p of left().filter((p) => p.kind === 'caster' && spread(p).length > 0))
    place(p, (g) => [
      sideRank(g, 'caster'),
      spread(p).some((k) => has(g, k)) ? 1 : 0,
      has(g, 'mana_spring') ? 0 : 1,
      has(g, 'concentration_aura') ? 0 : 1,
      -count(g, 'caster'),
    ])

  // 8. Melee with melee, next to Devotion Aura when there is one.
  for (const p of left().filter((p) => p.kind === 'melee'))
    place(p, (g) => [sideRank(g, 'melee'), has(g, 'devotion_aura') ? 0 : 1, -sideCount(g, 'melee')])

  // 9. Casters with casters, where the mana buffs are.
  for (const p of left().filter((p) => p.kind === 'caster'))
    place(p, (g) => [
      sideRank(g, 'caster'),
      has(g, 'mana_spring') ? 0 : 1,
      has(g, 'concentration_aura') ? 0 : 1,
      -sideCount(g, 'caster'),
    ])

  // 10. Ranged hunters fill the rest, with the casters first.
  for (const p of left()) place(p, (g) => [sideRank(g, sideOf(p.kind)), -sideCount(g, sideOf(p.kind))])

  return result
}
