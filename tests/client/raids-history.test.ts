import { describe, expect, it } from 'vitest'
import {
  attendanceRanking,
  bossProgress,
  filterByInstance,
  groupByMonth,
  instancesOf,
  presentOf,
  rateTone,
} from '../../src/client/features/raid/history.ts'
import type { AttendanceStats } from '../../src/shared/types.ts'

const raids = [
  { id: 4, instance: 'hs', startsAt: '2026-12-16T20:00:00.000Z' },
  { id: 3, instance: 'ony', startsAt: '2026-12-09T20:00:00.000Z' },
  // 00:30 on 1 December in Paris, still November in UTC.
  { id: 2, instance: 'hs', startsAt: '2026-11-30T23:30:00.000Z' },
  { id: 1, instance: 'zz', startsAt: '2026-11-25T20:00:00.000Z' },
]

describe('groupByMonth', () => {
  it('groups by month in order, with French labels', () => {
    const groups = groupByMonth(raids, 'Europe/Paris')
    expect(groups.map((g) => g.label)).toEqual(['Décembre 2026', 'Novembre 2026'])
    expect(groups.map((g) => g.key)).toEqual(['2026-12', '2026-11'])
    expect(groups[0]!.items.map((r) => r.id)).toEqual([4, 3, 2])
    expect(groups[1]!.items.map((r) => r.id)).toEqual([1])
  })

  it('uses the given time zone for the month boundary', () => {
    const groups = groupByMonth(raids, 'UTC')
    expect(groups[1]!.items.map((r) => r.id)).toEqual([2, 1])
  })

  it('skips invalid dates and handles empty lists', () => {
    expect(groupByMonth([{ startsAt: 'nope' }])).toEqual([])
    expect(groupByMonth([])).toEqual([])
  })
})

describe('filters', () => {
  it('filters by instance', () => {
    expect(filterByInstance(raids, 'hs').map((r) => r.id)).toEqual([4, 2])
    expect(filterByInstance(raids, null)).toHaveLength(4)
  })

  it('lists the instances present, game order first', () => {
    expect(instancesOf(raids)).toEqual(['hs', 'ony', 'zz'])
    expect(instancesOf([])).toEqual([])
  })
})

describe('raid numbers', () => {
  it('counts present players and bosses', () => {
    expect(presentOf({ confirmed: 15, late: 2, tentative: 3, bench: 1, absent: 4 })).toBe(17)
    expect(bossProgress({ instance: 'hs', bossesKilled: ['bandalar', 'nythus', 'not-a-boss'] })).toEqual({ killed: 2, total: 13 })
    expect(bossProgress({ instance: 'ony', bossesKilled: ['onyxia'] })).toEqual({ killed: 1, total: 1 })
    expect(bossProgress({ instance: 'other', bossesKilled: [] })).toEqual({ killed: 0, total: 0 })
  })
})

describe('attendanceRanking', () => {
  const stats = (attended: number, eligible: number): AttendanceStats => ({
    attended,
    eligible,
    signedUp: attended,
    rate: eligible > 0 ? attended / eligible : null,
  })

  it('keeps eligible characters, best rate then most raids first', () => {
    const ranked = attendanceRanking([
      { name: 'Zoé', attendance: stats(2, 4) },
      { name: 'Nouveau', attendance: stats(0, 0) },
      { name: 'Anaïs', attendance: stats(3, 3) },
      { name: 'Bruno', attendance: stats(6, 6) },
      { name: 'Alain', attendance: stats(3, 3) },
      { name: 'Paul', attendance: stats(0, 5) },
    ])
    expect(ranked.map((c) => c.name)).toEqual(['Bruno', 'Alain', 'Anaïs', 'Zoé', 'Paul'])
  })

  it('bands the rates', () => {
    expect(rateTone(null)).toBe('none')
    expect(rateTone(0.9)).toBe('ok')
    expect(rateTone(0.75)).toBe('ok')
    expect(rateTone(0.5)).toBe('warn')
    expect(rateTone(0.2)).toBe('bad')
  })
})
