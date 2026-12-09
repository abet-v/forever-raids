// Pure roster helpers: search, filters, sorting, role summary and attendance tone.

import { roleOf } from '../../../shared/game/specs.ts'
import { ROLES, type CharacterListItem, type ClassKey, type Role } from '../../../shared/types.ts'

export type RosterRow = Pick<
  CharacterListItem,
  'id' | 'name' | 'surname' | 'class' | 'spec' | 'offspec' | 'ilvl' | 'discordName' | 'attendance'
>

export type RosterSortKey = 'name' | 'ilvl' | 'attendance'
export type SortDir = 'asc' | 'desc'

export interface RosterFilters {
  q: string
  cls: ClassKey | 'all'
  role: Role | 'all'
}

export const EMPTY_FILTERS: RosterFilters = { q: '', cls: 'all', role: 'all' }

/** Lower case without accents, so "eleonore" finds "Éléonore". */
export function foldText(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLocaleLowerCase('fr-FR').trim()
}

export function hasFilters(f: RosterFilters): boolean {
  return f.q.trim() !== '' || f.cls !== 'all' || f.role !== 'all'
}

/**
 * Search on first name, surname (or both: "jaina port", or the armory slug "jaina-portvaillant")
 * and Discord name; filters on class and main-spec role.
 */
export function filterRoster<T extends RosterRow>(list: readonly T[], f: RosterFilters): T[] {
  const words = foldText(f.q).split(/[\s\-_.]+/).filter(Boolean)
  return list.filter((c) => {
    if (f.cls !== 'all' && c.class !== f.cls) return false
    if (f.role !== 'all' && roleOf(c.spec) !== f.role) return false
    if (words.length === 0) return true
    const hay = foldText([c.name, c.surname ?? '', c.discordName ?? ''].join(' '))
    return words.every((w) => hay.includes(w))
  })
}

/** Direction a column sorts in on first click: names A to Z, numbers highest first. */
export function defaultSortDir(key: RosterSortKey): SortDir {
  return key === 'name' ? 'asc' : 'desc'
}

const collator = new Intl.Collator('fr-FR', { sensitivity: 'base' })

function byName(a: RosterRow, b: RosterRow): number {
  return collator.compare(a.name, b.name) || collator.compare(a.surname ?? '', b.surname ?? '') || a.id - b.id
}

/** Unknown values (no gear, no finished raid) always go last, whatever the direction. */
function byNumber(a: number | null, b: number | null, dir: SortDir): number {
  if (a == null && b == null) return 0
  if (a == null) return 1
  if (b == null) return -1
  return dir === 'asc' ? a - b : b - a
}

export function sortRoster<T extends RosterRow>(list: readonly T[], key: RosterSortKey, dir: SortDir): T[] {
  const sorted = [...list]
  sorted.sort((a, b) => {
    if (key === 'ilvl') return byNumber(a.ilvl, b.ilvl, dir) || byName(a, b)
    if (key === 'attendance')
      return (
        byNumber(a.attendance.rate, b.attendance.rate, dir) ||
        byNumber(a.attendance.attended, b.attendance.attended, dir) ||
        byName(a, b)
      )
    return dir === 'asc' ? byName(a, b) : byName(b, a)
  })
  return sorted
}

/** Main-spec roles of a list. */
export function roleSummary(list: readonly Pick<RosterRow, 'spec'>[]): Record<Role, number> {
  const counts = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>
  for (const c of list) counts[roleOf(c.spec)] += 1
  return counts
}

export type AttendanceTone = 'ok' | 'warn' | 'bad' | 'none'

export function attendanceTone(rate: number | null | undefined): AttendanceTone {
  if (rate == null || Number.isNaN(rate)) return 'none'
  if (rate >= 0.75) return 'ok'
  if (rate >= 0.5) return 'warn'
  return 'bad'
}
