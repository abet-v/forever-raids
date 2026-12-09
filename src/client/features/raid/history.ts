// History helpers: month grouping, instance filter, boss progress and the attendance
// ranking. Pure functions, tested in tests/client/raids-history.test.ts.

import { RAIDS, RAID_LIST } from '../../../shared/game/raids.ts'
import type { AttendanceStats, Raid, StatusCounts } from '../../../shared/types.ts'

export interface MonthGroup<T> {
  /** "2026-12" */
  key: string
  /** "Décembre 2026" */
  label: string
  items: T[]
}

/**
 * Groups items by the calendar month of `startsAt` (the browser's time zone unless one is
 * given), keeping the input order: a list sorted newest first gives the newest month first.
 */
export function groupByMonth<T extends { startsAt: string }>(items: readonly T[], timeZone?: string): MonthGroup<T>[] {
  const keyFmt = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone })
  const labelFmt = new Intl.DateTimeFormat('fr-FR', { month: 'long', year: 'numeric', timeZone })
  const groups: MonthGroup<T>[] = []
  const byKey = new Map<string, MonthGroup<T>>()
  for (const item of items) {
    const d = new Date(item.startsAt)
    if (Number.isNaN(d.getTime())) continue
    const parts = keyFmt.formatToParts(d)
    const key = `${parts.find((p) => p.type === 'year')?.value}-${parts.find((p) => p.type === 'month')?.value}`
    let group = byKey.get(key)
    if (!group) {
      const label = labelFmt.format(d)
      group = { key, label: label.charAt(0).toLocaleUpperCase('fr-FR') + label.slice(1), items: [] }
      byKey.set(key, group)
      groups.push(group)
    }
    group.items.push(item)
  }
  return groups
}

export function filterByInstance<T extends { instance: string }>(items: readonly T[], instance: string | null): T[] {
  return instance ? items.filter((r) => r.instance === instance) : [...items]
}

/** Instances that appear in the list, in the game data order (unknown keys last). */
export function instancesOf(items: readonly { instance: string }[]): string[] {
  const seen = new Set(items.map((r) => r.instance))
  const known = RAID_LIST.map((r) => r.key).filter((k) => seen.has(k))
  const unknown = [...seen].filter((k) => !RAIDS[k]).sort()
  return [...known, ...unknown]
}

/** Confirmed + late sign-ups. */
export function presentOf(counts: StatusCounts): number {
  return counts.confirmed + counts.late
}

/** Players of a past raid: those ticked present in the report once it is closed, else the sign-ups. */
export function attendedOf(raid: { status: string; counts: StatusCounts; attendedCount?: number }): number {
  return raid.status === 'done' && raid.attendedCount != null && raid.attendedCount > 0 ? raid.attendedCount : presentOf(raid.counts)
}

/** Bosses of the instance marked as killed, out of the instance's boss list. */
export function bossProgress(raid: Pick<Raid, 'instance' | 'bossesKilled'>): { killed: number; total: number } {
  const bosses = RAIDS[raid.instance]?.bosses ?? []
  const killed = new Set(raid.bossesKilled)
  return { killed: bosses.filter((b) => killed.has(b.key)).length, total: bosses.length }
}

/** Characters with at least one eligible raid, best attendance first (rate, then raids attended, then name). */
export function attendanceRanking<T extends { name: string; attendance: AttendanceStats }>(list: readonly T[]): T[] {
  return list
    .filter((c) => c.attendance.eligible > 0)
    .sort(
      (a, b) =>
        (b.attendance.rate ?? 0) - (a.attendance.rate ?? 0) ||
        b.attendance.attended - a.attendance.attended ||
        a.name.localeCompare(b.name, 'fr'),
    )
}

export type RateTone = 'ok' | 'warn' | 'bad' | 'none'

/** Colour band of an attendance rate: 75 % and more is good, under 50 % is low. */
export function rateTone(rate: number | null): RateTone {
  if (rate == null) return 'none'
  if (rate >= 0.75) return 'ok'
  return rate >= 0.5 ? 'warn' : 'bad'
}

const dayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' })

/** "mer. 9 déc." (the month heading carries the year). */
export function formatDay(iso: string): string {
  return dayFmt.format(new Date(iso))
}
