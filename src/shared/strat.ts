// Strategy tab of a raid: notes per boss (what not to forget) and who does what on each boss.
// Notes belong to an instance (every raid of the Barrow Deeps shows the same ones). Assignment
// lines are saved per raid, and a raid without lines for a boss takes those of the latest
// earlier raid of the same instance. Shared by the server and the client.

import type { Character } from './types.ts'

/** Section of the notes that is not a boss: entrance, keys, general advice. */
export const GENERAL_SECTION = 'general'

export const STRAT_LIMITS = {
  /** Assignment lines per boss. */
  rows: 20,
  /** Players on one line. */
  playersPerRow: 10,
  /** Characters of a line's label. */
  label: 80,
  /** Characters of one section of notes. */
  notes: 4000,
} as const

/** One assignment line: a task and the players who do it ("Tank rond" → Bigout). */
export interface AssignmentRow {
  label: string
  characterIds: number[]
}

export interface StratNote {
  /** GENERAL_SECTION or a boss key. */
  section: string
  /** Text shown: the officers' version, else the site's default ('' when there is none). */
  text: string
  /** Officers rewrote it; false means the site's default. */
  custom: boolean
  /** Default text of the site, to go back to it ('' when there is none). */
  defaultText: string
  updatedAt: string | null
  updatedBy: string | null
}

export interface BossAssignments {
  bossKey: string
  rows: AssignmentRow[]
  /** Saved for this raid; false means the lines of `from`, else the default ones with nobody. */
  saved: boolean
  /**
   * Latest raid of the same instance, started before this one, with lines saved for this boss:
   * the lines shown while this raid has none of its own, and the ones a reset goes back to.
   */
  from: RaidStratRef | null
  updatedAt: string | null
  updatedBy: string | null
}

export interface RaidStratRef {
  raidId: number
  title: string
  startsAt: string
}

export type StratCharacter = Pick<Character, 'id' | 'name' | 'surname' | 'class' | 'spec'>

export interface RaidStrat {
  raidId: number
  instance: string
  /** General section first, then the bosses in the instance's order. */
  notes: StratNote[]
  /** The bosses in the instance's order. */
  assignments: BossAssignments[]
  /** Every character named in the lines (some may not be signed up to this raid). */
  characters: StratCharacter[]
}

export interface NoteLine {
  text: string
  /** 0 for a point, 1 for a sub-point (indented line). */
  depth: 0 | 1
}

/** Lines of a note as points: "- ", "• " and "* " are dropped, an indented line is a sub-point. */
export function noteLines(text: string): NoteLine[] {
  const lines: NoteLine[] = []
  for (const raw of text.split(/\r?\n/)) {
    if (!raw.trim()) continue
    const indented = /^(\s{2,}|\t)/.test(raw)
    const body = raw.trim().replace(/^[-•*](\s+|$)/, '').trim()
    if (!body) continue
    // A sub-point needs a point above it.
    lines.push({ text: body, depth: indented && lines.length > 0 ? 1 : 0 })
  }
  return lines
}
