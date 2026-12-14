// Pure helpers of the strategy tab: who does what player by player, how an assigned player
// stands in the raid, and the players offered when filling a line.

import { RAIDS, type BossInfo } from '../../../shared/game/raids.ts'
import { roleOf } from '../../../shared/game/specs.ts'
import { defaultTasks } from '../../../shared/game/strats.ts'
import type { AssignmentRow, RaidStrat, StratCharacter } from '../../../shared/strat.ts'
import { PRESENT_STATUSES, ROLES, type Role, type Signup } from '../../../shared/types.ts'

/** The wing that starts at this boss of the list (Hyjal's paths), or null. */
export function wingStart(bosses: readonly BossInfo[], i: number): string | null {
  const wing = bosses[i]?.wing
  return wing && wing !== bosses[i - 1]?.wing ? wing : null
}

/** How an assigned player stands in this raid. */
export type Presence = 'present' | 'tentative' | 'bench' | 'absent' | 'missing'

/** Shown next to a player who may not be there. */
export const PRESENCE_LABELS: Record<Exclude<Presence, 'present'>, string> = {
  tentative: 'incertain',
  bench: 'remplaçant',
  absent: 'absent',
  missing: 'pas inscrit',
}

export function presenceOf(characterId: number, signups: readonly Signup[]): Presence {
  const su = signups.find((s) => s.characterId === characterId)
  if (!su) return 'missing'
  if (PRESENT_STATUSES.includes(su.status)) return 'present'
  if (su.status === 'tentative' || su.status === 'bench') return su.status
  return 'absent'
}

export interface PlayerTask {
  bossKey: string
  bossName: string
  /** Place of the boss in the instance's order, from 1. */
  bossNo: number
  label: string
}

export interface PlayerAssignments {
  character: StratCharacter
  presence: Presence
  tasks: PlayerTask[]
}

/** Who does what, player by player: the visitor first, then by name. Tasks in boss order. */
export function playerSummary(strat: RaidStrat, signups: readonly Signup[], meId: number | null): PlayerAssignments[] {
  const bosses = RAIDS[strat.instance]?.bosses ?? []
  const characters = new Map(strat.characters.map((c) => [c.id, c]))
  const players = new Map<number, PlayerAssignments>()
  for (const a of strat.assignments) {
    const bossNo = bosses.findIndex((b) => b.key === a.bossKey) + 1
    const boss = bosses[bossNo - 1]
    if (!boss) continue
    for (const row of a.rows)
      for (const id of row.characterIds) {
        const character = characters.get(id)
        if (!character) continue
        let entry = players.get(id)
        if (!entry) {
          entry = { character, presence: presenceOf(id, signups), tasks: [] }
          players.set(id, entry)
        }
        entry.tasks.push({ bossKey: boss.key, bossName: boss.nameFr, bossNo, label: row.label })
      }
  }
  return [...players.values()].sort(
    (a, b) =>
      Number(b.character.id === meId) - Number(a.character.id === meId) ||
      a.character.name.localeCompare(b.character.name, 'fr'),
  )
}

/** Role whose players come first for a line: the one of the default line with that label. */
export function roleHint(instance: string, bossKey: string, label: string): Role | undefined {
  const key = label.trim().toLowerCase()
  return defaultTasks(instance, bossKey).find((t) => t.label.toLowerCase() === key)?.role
}

export interface PickerGroup {
  role: Role
  signups: Signup[]
}

/**
 * Sign-ups that can take a line, grouped by the role they play in this raid: everyone except
 * the absent and those already on the line. The hinted role comes first; inside a group,
 * players coming before the others, then by name.
 */
export function pickerGroups(signups: readonly Signup[], taken: readonly number[], hint?: Role): PickerGroup[] {
  const used = new Set(taken)
  const order = hint ? [hint, ...ROLES.filter((r) => r !== hint)] : [...ROLES]
  return order
    .map((role) => ({
      role,
      signups: signups
        .filter((su) => su.status !== 'absent' && !used.has(su.characterId) && roleOf(su.spec) === role)
        .sort(
          (a, b) =>
            Number(PRESENT_STATUSES.includes(b.status)) - Number(PRESENT_STATUSES.includes(a.status)) ||
            a.character.name.localeCompare(b.character.name, 'fr'),
        ),
    }))
    .filter((g) => g.signups.length > 0)
}

/** Same lines, same players in the same order. */
export function sameRows(a: readonly AssignmentRow[], b: readonly AssignmentRow[]): boolean {
  return (
    a.length === b.length &&
    a.every(
      (row, i) =>
        row.label.trim() === b[i]!.label.trim() &&
        row.characterIds.length === b[i]!.characterIds.length &&
        row.characterIds.every((id, j) => id === b[i]!.characterIds[j]),
    )
  )
}
