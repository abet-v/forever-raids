import { describe, expect, it } from 'vitest'
import {
  defaultStartInput,
  formatDaysUntil,
  formatDuration,
  formatOpeningDate,
  instanceLabel,
  moveToDate,
  nextWeekdayAt,
  opensLater,
  raidEnd,
  raidNamesWithSize,
  raidPhase,
  sizeEditable,
  startsBeforeOpening,
  suggestTitle,
  upcomingOpenings,
} from '../../src/client/features/raid/schedule.ts'
import {
  changedFields,
  draftFromRaid,
  newDraft,
  validateDraft,
  withInstance,
  withStart,
  withTitle,
  type RaidDraft,
  type RaidFields,
} from '../../src/client/features/raid/draft.ts'
import { RAIDS } from '../../src/shared/game/raids.ts'
import type { Raid } from '../../src/shared/types.ts'

// Dates are built from local parts so the tests pass in any time zone.
const local = (y: number, m: number, d: number, h = 0, min = 0) => new Date(y, m - 1, d, h, min)

describe('nextWeekdayAt', () => {
  it('finds the next Wednesday at 21:00', () => {
    const sunday = local(2026, 11, 29, 10)
    expect(nextWeekdayAt(sunday)).toEqual(local(2026, 12, 2, 21))
  })

  it('keeps today when the slot is still ahead, else jumps a week', () => {
    expect(nextWeekdayAt(local(2026, 12, 2, 18))).toEqual(local(2026, 12, 2, 21))
    expect(nextWeekdayAt(local(2026, 12, 2, 21))).toEqual(local(2026, 12, 9, 21))
    expect(nextWeekdayAt(local(2026, 12, 2, 23, 30))).toEqual(local(2026, 12, 9, 21))
    expect(nextWeekdayAt(local(2026, 12, 3, 9))).toEqual(local(2026, 12, 9, 21))
  })

  it('keeps the wall-clock hour across a DST change', () => {
    const slot = nextWeekdayAt(local(2026, 3, 28, 12))
    expect(slot.getDate()).toBe(1)
    expect(slot.getMonth()).toBe(3)
    expect(slot.getHours()).toBe(21)
  })

  it('accepts another weekday and hour', () => {
    expect(nextWeekdayAt(local(2026, 11, 29, 10), 5, 20, 30)).toEqual(local(2026, 12, 4, 20, 30))
  })

  it('gives the datetime-local default', () => {
    expect(defaultStartInput(local(2026, 11, 29, 10))).toBe('2026-12-02T21:00')
  })
})

describe('suggestTitle', () => {
  it('uses the instance short name and the weekday', () => {
    expect(suggestTitle('hs', local(2026, 12, 9, 21))).toBe('Hyjal du mercredi')
    expect(suggestTitle('mc', local(2026, 12, 8, 21))).toBe('MC du mardi')
    expect(suggestTitle('ony', local(2026, 12, 12, 21))).toBe('Onyxia du samedi')
  })

  it('names free-form events "Sortie" and survives a missing date', () => {
    expect(suggestTitle('other', local(2026, 12, 13, 15))).toBe('Sortie du dimanche')
    expect(suggestTitle('hs', null)).toBe('Hyjal')
    expect(suggestTitle('hs', new Date('nope'))).toBe('Hyjal')
    expect(suggestTitle('unknown', local(2026, 12, 9))).toBe('Sortie du mercredi')
  })
})

describe('instances and openings', () => {
  const before = local(2026, 11, 29, 10)
  const openingDay = local(2026, 12, 9, 8)

  it('labels the instance options', () => {
    expect(instanceLabel(RAIDS.hs!, before)).toBe('Sommet d’Hyjal · 20 · ouvre le 9 déc.')
    expect(instanceLabel(RAIDS.hs!, openingDay)).toBe('Sommet d’Hyjal · 20')
    expect(instanceLabel(RAIDS.mc!, before)).toBe('Cœur du Magma · à venir')
    expect(instanceLabel(RAIDS.other!, before)).toBe('Autre sortie · taille libre')
  })

  it('knows which instances open later', () => {
    expect(opensLater(RAIDS.bd!, before)).toBe(true)
    expect(opensLater(RAIDS.bd!, local(2026, 12, 8, 23, 59))).toBe(true)
    expect(opensLater(RAIDS.bd!, openingDay)).toBe(false)
    expect(opensLater(RAIDS.mc!, before)).toBe(false)
  })

  it('groups the coming openings by date', () => {
    const openings = upcomingOpenings(before)
    expect(openings).toHaveLength(1)
    expect(openings[0]!.date).toBe('2026-12-09')
    expect(openings[0]!.raids.map((r) => r.key)).toEqual(['bd', 'hs', 'ony'])
    expect(upcomingOpenings(openingDay)).toEqual([])
  })

  it('counts calendar days to the opening', () => {
    expect(formatDaysUntil('2026-12-09', local(2026, 11, 29, 15, 30))).toBe('dans 10 jours')
    expect(formatDaysUntil('2026-12-09', local(2026, 11, 29, 23, 59))).toBe('dans 10 jours')
    expect(formatDaysUntil('2026-12-09', local(2026, 12, 8, 1))).toBe('demain')
    expect(formatDaysUntil('2026-12-09', local(2026, 12, 9, 20))).toBe('aujourd’hui')
    expect(formatDaysUntil('nope', before)).toBe('')
  })

  it('writes the opening sentence parts', () => {
    expect(formatOpeningDate('2026-12-09')).toBe('mercredi 9 décembre')
    expect(formatOpeningDate('2026-12-09', 'short')).toBe('9 déc.')
    expect(raidNamesWithSize([RAIDS.bd!, RAIDS.hs!, RAIDS.ony!])).toBe(
      'Profondeurs des Saisons (10), Sommet d’Hyjal (20) et Repaire d’Onyxia (40)',
    )
  })

  it('warns about raids planned before the opening', () => {
    expect(startsBeforeOpening('hs', local(2026, 12, 2, 21))).toBe('2026-12-09')
    expect(startsBeforeOpening('hs', local(2026, 12, 9, 21))).toBeNull()
    expect(startsBeforeOpening('mc', local(2026, 12, 2, 21))).toBeNull()
    expect(startsBeforeOpening('hs', null)).toBeNull()
    expect(moveToDate('2026-12-02T20:45', '2026-12-09')).toBe('2026-12-09T20:45')
    expect(moveToDate('', '2026-12-09')).toBe('2026-12-09T21:00')
  })

  it('lets only free-form and unconfirmed raids change size', () => {
    expect(sizeEditable('hs')).toBe(false)
    expect(sizeEditable('other')).toBe(true)
    expect(sizeEditable('mc')).toBe(true)
  })
})

describe('durations and phases', () => {
  it('formats durations', () => {
    expect(formatDuration(180)).toBe('3 h')
    expect(formatDuration(150)).toBe('2 h 30')
    expect(formatDuration(65)).toBe('1 h 05')
    expect(formatDuration(45)).toBe('45 min')
  })

  const start = '2026-12-09T20:00:00.000Z'
  const at = (iso: string) => Date.parse(iso)
  const raid = (status: Raid['status'], durationMinutes: number | null = 180) => ({ status, startsAt: start, durationMinutes })

  it('computes the end of a raid', () => {
    expect(raidEnd(raid('planned'))).toBe('2026-12-09T23:00:00.000Z')
    expect(raidEnd(raid('planned', null))).toBeNull()
  })

  it('tells planned, live and unclosed raids apart', () => {
    expect(raidPhase(raid('planned'), at('2026-12-09T19:00:00Z'))).toBe('planned')
    expect(raidPhase(raid('planned'), at('2026-12-09T21:00:00Z'))).toBe('live')
    expect(raidPhase(raid('planned'), at('2026-12-09T23:30:00Z'))).toBe('unclosed')
    expect(raidPhase(raid('planned', null), at('2026-12-09T22:30:00Z'))).toBe('live')
    expect(raidPhase(raid('done'), at('2026-12-01T00:00:00Z'))).toBe('done')
    expect(raidPhase(raid('cancelled'), at('2026-12-10T00:00:00Z'))).toBe('cancelled')
  })
})

describe('raid form draft', () => {
  const now = local(2026, 11, 29, 10)

  it('prefills a new raid', () => {
    const d = newDraft(now, true)
    expect(d).toMatchObject({
      instance: 'bd',
      start: '2026-12-02T21:00',
      title: 'Profondeurs du mercredi',
      titleEdited: false,
      duration: '180',
      size: '10',
      announce: true,
    })
  })

  it('follows the instance and the date until the title is typed', () => {
    let d = withInstance(newDraft(now, false), 'hs')
    expect(d.title).toBe('Hyjal du mercredi')
    expect(d.size).toBe('20')
    d = withStart(d, '2026-12-08T21:00')
    expect(d.title).toBe('Hyjal du mardi')
    d = withTitle(d, 'Full clear')
    d = withInstance(d, 'ony')
    expect(d.title).toBe('Full clear')
    expect(d.size).toBe('40')
    d = withTitle(d, '  ')
    expect(d.titleEdited).toBe(false)
    d = withStart(d, '2026-12-12T21:00')
    expect(d.title).toBe('Onyxia du samedi')
  })

  it('validates with the server limits', () => {
    const ok = validateDraft(withInstance(newDraft(now, false), 'hs'))
    expect(ok.ok).toBe(true)
    if (ok.ok) {
      expect(ok.value).toMatchObject({ title: 'Hyjal du mercredi', instance: 'hs', size: 20, durationMinutes: 180, leader: null })
      expect(ok.value.startsAt).toBe(local(2026, 12, 2, 21).toISOString())
    }

    const fixed = validateDraft({ ...newDraft(now, false), instance: 'hs', size: '35' })
    expect(fixed.ok && fixed.value.size).toBe(20)

    const bad = validateDraft({ ...newDraft(now, false), instance: 'other', size: '50', duration: '10', start: '' })
    expect(bad.ok).toBe(false)
    if (!bad.ok) expect(Object.keys(bad.errors).sort()).toEqual(['duration', 'size', 'start'])

    const noDuration = validateDraft({ ...newDraft(now, false), duration: '' })
    expect(noDuration.ok && noDuration.value.durationMinutes).toBeNull()

    const emptyTitle = validateDraft({ ...newDraft(now, false), title: '', titleEdited: false, leader: ' Esteban ' })
    expect(emptyTitle.ok && emptyTitle.value).toMatchObject({ title: 'Profondeurs du mercredi', leader: 'Esteban' })
  })

  it('loads an existing raid', () => {
    const raid: Raid = {
      id: 1, title: 'Ony du jeudi', instance: 'ony', size: 40, startsAt: local(2026, 12, 10, 21).toISOString(),
      durationMinutes: null, description: 'Amulette !', leader: null, status: 'planned', signupsLocked: false,
      discordChannelId: null, discordMessageId: null, discordEventId: null, logUrl: null, report: null, bossesKilled: [],
      createdAt: '', updatedAt: '',
    }
    expect(draftFromRaid(raid)).toMatchObject({
      instance: 'ony', title: 'Ony du jeudi', titleEdited: true, start: '2026-12-10T21:00', duration: '', size: '40',
      description: 'Amulette !', leader: '', announce: false,
    })
  })

  it('lets a raid that kept its suggested title follow a new day', () => {
    const raid: Raid = {
      id: 2, title: 'Hyjal du mercredi', instance: 'hs', size: 20, startsAt: local(2026, 12, 9, 21).toISOString(),
      durationMinutes: 180, description: null, leader: null, status: 'planned', signupsLocked: false,
      discordChannelId: null, discordMessageId: null, discordEventId: null, logUrl: null, report: null, bossesKilled: [],
      createdAt: '', updatedAt: '',
    }
    const d = draftFromRaid(raid)
    expect(d.titleEdited).toBe(false)
    expect(withStart(d, '2026-12-10T21:00').title).toBe('Hyjal du jeudi')
  })
})

describe('raid edit', () => {
  const raid: Raid = {
    id: 3, title: 'Hyjal du mercredi', instance: 'hs', size: 20, startsAt: local(2026, 12, 9, 21).toISOString(),
    durationMinutes: 180, description: 'Flasques', leader: 'Esteban', status: 'planned', signupsLocked: false,
    discordChannelId: null, discordMessageId: null, discordEventId: null, logUrl: null, report: null, bossesKilled: [],
    createdAt: '', updatedAt: '',
  }
  const fields = (d: RaidDraft): RaidFields => {
    const check = validateDraft(d)
    if (!check.ok) throw new Error(JSON.stringify(check.errors))
    return check.value
  }
  const opened = draftFromRaid(raid)

  it('sends nothing when the officer changed nothing', () => {
    expect(changedFields(fields(opened), fields(opened))).toEqual({})
    // Blank space around a text is no change.
    expect(changedFields(fields(opened), fields({ ...opened, description: ' Flasques ' }))).toEqual({})
  })

  it('sends only the fields the officer changed', () => {
    // The description another officer may have changed meanwhile stays out of the patch.
    expect(changedFields(fields(opened), fields({ ...opened, leader: 'Brug' }))).toEqual({ leader: 'Brug' })
    expect(changedFields(fields(opened), fields({ ...opened, description: '', duration: '' }))).toEqual({
      description: null,
      durationMinutes: null,
    })
    // A suggested title follows the new day.
    expect(changedFields(fields(opened), fields(withStart(opened, '2026-12-10T21:00')))).toEqual({
      startsAt: local(2026, 12, 10, 21).toISOString(),
      title: 'Hyjal du jeudi',
    })
  })
})
