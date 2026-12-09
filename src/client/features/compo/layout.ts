// Pure helpers for the group board: where everyone sits, the officer's unsaved moves, and what
// to send to the server. No React here, so it is unit-tested in node.
//
// Model: the server placement of each sign-up, plus "overrides" (the moves the officer has not
// saved yet). With no override the board is exactly the server data, so it re-syncs by itself.

import { isPresent } from '../../../shared/compo.ts'
import { CLASSES } from '../../../shared/game/classes.ts'
import { groupCount } from '../../../shared/game/raids.ts'
import { roleOf } from '../../../shared/game/specs.ts'
import { ROLES, type Role, type Signup } from '../../../shared/types.ts'

export const GROUP_SIZE = 5

export interface Slot {
  groupNo: number
  /** 0..4 */
  groupPos: number
}

/** Unsaved moves: sign-up id → new slot, or null for "back to the pool". */
export type Overrides = ReadonlyMap<number, Slot | null>

/** Same shape as the API's GroupAssignmentInput. */
export interface Assignment {
  signupId: number
  groupNo: number | null
  groupPos: number | null
}

export interface BoardGroup {
  no: number
  /** GROUP_SIZE entries, null for a free slot. */
  slots: (Signup | null)[]
}

export interface Board {
  groups: BoardGroup[]
  /** Present players (confirmed or late) without a slot. */
  pool: Signup[]
  /** Tentative players without a slot. */
  maybe: Signup[]
}

export function sameSlot(a: Slot | null | undefined, b: Slot | null | undefined): boolean {
  if (!a || !b) return !a && !b
  return a.groupNo === b.groupNo && a.groupPos === b.groupPos
}

function slotKey(s: Slot): string {
  return `${s.groupNo}:${s.groupPos}`
}

/** Players shown on the board: the present ones and the "peut-être". */
export function isOnBoard(s: Pick<Signup, 'status'>): boolean {
  return isPresent(s) || s.status === 'tentative'
}

export function serverSlot(s: Pick<Signup, 'groupNo' | 'groupPos'>): Slot | null {
  return s.groupNo != null && s.groupPos != null ? { groupNo: s.groupNo, groupPos: s.groupPos } : null
}

function isValidSlot(slot: Slot, groups: number): boolean {
  return (
    Number.isInteger(slot.groupNo) &&
    slot.groupNo >= 1 &&
    slot.groupNo <= groups &&
    Number.isInteger(slot.groupPos) &&
    slot.groupPos >= 0 &&
    slot.groupPos < GROUP_SIZE
  )
}

const ROLE_ORDER = Object.fromEntries(ROLES.map((r, i) => [r, i])) as Record<Role, number>

/** Display order: role, then class, then name. */
export function comparePlayers(a: Signup, b: Signup): number {
  return (
    ROLE_ORDER[roleOf(a.spec)] - ROLE_ORDER[roleOf(b.spec)] ||
    (CLASSES[a.character.class]?.order ?? 99) - (CLASSES[b.character.class]?.order ?? 99) ||
    a.character.name.localeCompare(b.character.name, 'fr') ||
    a.id - b.id
  )
}

/**
 * Slot of every board player once the overrides are applied. A moved player wins its slot over
 * a player the server put there meanwhile; the loser shows up in the pool. Invalid slots (group
 * beyond the raid size) and duplicates are dropped.
 */
export function effectivePlacements(signups: readonly Signup[], size: number, overrides: Overrides = new Map()): Map<number, Slot> {
  const groups = groupCount(size)
  const board = signups.filter(isOnBoard).sort((a, b) => a.id - b.id)
  const ordered = [...board.filter((s) => overrides.has(s.id)), ...board.filter((s) => !overrides.has(s.id))]
  const out = new Map<number, Slot>()
  const taken = new Set<string>()
  for (const s of ordered) {
    const slot = overrides.has(s.id) ? (overrides.get(s.id) ?? null) : serverSlot(s)
    if (!slot || !isValidSlot(slot, groups) || taken.has(slotKey(slot))) continue
    taken.add(slotKey(slot))
    out.set(s.id, { groupNo: slot.groupNo, groupPos: slot.groupPos })
  }
  return out
}

export function buildBoard(signups: readonly Signup[], size: number, placements: ReadonlyMap<number, Slot>): Board {
  const groups: BoardGroup[] = Array.from({ length: groupCount(size) }, (_, i) => ({
    no: i + 1,
    slots: Array.from({ length: GROUP_SIZE }, (): Signup | null => null),
  }))
  const pool: Signup[] = []
  const maybe: Signup[] = []
  for (const s of signups) {
    if (!isOnBoard(s)) continue
    const slot = placements.get(s.id)
    const group = slot ? groups[slot.groupNo - 1] : undefined
    if (slot && group && slot.groupPos >= 0 && slot.groupPos < GROUP_SIZE && !group.slots[slot.groupPos]) {
      group.slots[slot.groupPos] = s
    } else if (isPresent(s)) pool.push(s)
    else maybe.push(s)
  }
  pool.sort(comparePlayers)
  maybe.sort(comparePlayers)
  return { groups, pool, maybe }
}

/** Sign-ups with the board's slots instead of the server's (input of autoAssignGroups). */
export function withPlacements(signups: readonly Signup[], placements: ReadonlyMap<number, Slot>): Signup[] {
  return signups.map((s) => {
    const p = placements.get(s.id)
    return { ...s, groupNo: p?.groupNo ?? null, groupPos: p?.groupPos ?? null }
  })
}

/**
 * Sign-ups whose server slot differs from the board. Sending exactly these makes the server match
 * the board: unlisted sign-ups keep a slot the board already shows them in, so nothing collides.
 * Players off the board (bench, absent) are unplaced if the server still has them somewhere.
 */
export function diffAssignments(signups: readonly Signup[], placements: ReadonlyMap<number, Slot>): Assignment[] {
  const out: Assignment[] = []
  for (const s of signups) {
    const target = placements.get(s.id) ?? null
    if (sameSlot(target, serverSlot(s))) continue
    out.push({ signupId: s.id, groupNo: target?.groupNo ?? null, groupPos: target?.groupPos ?? null })
  }
  return out
}

/**
 * Overrides after moving one player. To a slot: a player already there swaps with the mover (and
 * goes to the pool when the mover came from the pool). To null: back to the pool.
 */
export function moveTo(
  placements: ReadonlyMap<number, Slot>,
  overrides: Overrides,
  signupId: number,
  target: Slot | null,
): Map<number, Slot | null> {
  const next = new Map(overrides)
  const from = placements.get(signupId) ?? null
  if (sameSlot(from, target)) return next
  if (target) {
    for (const [id, slot] of placements) {
      if (id !== signupId && sameSlot(slot, target)) {
        next.set(id, from)
        break
      }
    }
  }
  next.set(signupId, target)
  return next
}

/** Overrides that send every placed player back to the pool. */
export function clearedOverrides(placements: ReadonlyMap<number, Slot>, overrides: Overrides): Map<number, Slot | null> {
  const next = new Map(overrides)
  for (const id of placements.keys()) next.set(id, null)
  return next
}

/** Drops overrides that match the server (an undone move) or point at players no longer on the board. */
export function normalizeOverrides(overrides: Overrides, signups: readonly Signup[]): Map<number, Slot | null> {
  const byId = new Map(signups.map((s) => [s.id, s]))
  const out = new Map<number, Slot | null>()
  for (const [id, slot] of overrides) {
    const s = byId.get(id)
    if (!s || !isOnBoard(s) || sameSlot(slot, serverSlot(s))) continue
    out.set(id, slot)
  }
  return out
}

/** Compact fingerprint of the server layout, to notice someone else's changes during an edit. */
export function placementSignature(signups: readonly Signup[]): string {
  return signups
    .filter((s) => s.groupNo != null && s.groupPos != null)
    .map((s) => `${s.id}@${s.groupNo}:${s.groupPos}`)
    .sort()
    .join(',')
}

// ---------------------------------------------------------------------------
// Drag-and-drop ids

export const POOL_DROP_ID = 'pool'

export function chipDragId(signupId: number): string {
  return `chip:${signupId}`
}

export function parseChipDragId(id: string | number): number | null {
  const m = /^chip:(\d+)$/.exec(String(id))
  return m ? Number(m[1]) : null
}

export function slotDropId(slot: Slot): string {
  return `slot:${slot.groupNo}:${slot.groupPos}`
}

/** Slot for a slot id, null for the pool, undefined for anything else. */
export function parseDropId(id: string | number | null | undefined): Slot | null | undefined {
  if (id == null) return undefined
  if (id === POOL_DROP_ID) return null
  const m = /^slot:(\d+):(\d+)$/.exec(String(id))
  return m ? { groupNo: Number(m[1]), groupPos: Number(m[2]) } : undefined
}
