// Availability page helpers: labels, holidays, the guild's count per slot, raids in a week, the
// Christmas season, the save queue, and the journal's wording.

import { describe, expect, it } from 'vitest'
import { emptySlots, type SlotAnswer } from '../../src/shared/availability.ts'
import type { Raid } from '../../src/shared/types.ts'
import { SaveQueue, type SaveState } from '../../src/client/features/availability/autosave.ts'
import {
  bestSlots,
  byRole,
  defaultFirstWeek,
  holidayOf,
  holidayWeekKind,
  holidayWeekName,
  isFestive,
  nextAnswer,
  raidsBySlot,
  relativeWeek,
  slotName,
  slotNote,
  slotStartInput,
  summarize,
  weekDays,
  weekRange,
  weekShortTitle,
  weekSpan,
  weekTitle,
  weekdays,
  windowTitle,
  windowWeeks,
} from '../../src/client/features/availability/week.ts'
import { actionLabel, auditDetail } from '../../src/client/features/admin/audit.ts'

const PARIS = 'Europe/Paris'

function slots(...ticks: [number, SlotAnswer][]): SlotAnswer[] {
  const out = emptySlots()
  for (const [i, answer] of ticks) out[i] = answer
  return out
}

describe('labels', () => {
  it('cycle a slot through not available, available, maybe', () => {
    expect(nextAnswer('no')).toBe('yes')
    expect(nextAnswer('yes')).toBe('maybe')
    expect(nextAnswer('maybe')).toBe('no')
  })

  it('name a week by its dates and by where it stands', () => {
    // No-break spaces: a date or a range never splits across two lines.
    expect(weekRange('2026-12-23')).toBe('23\u00a0– 29\u00a0déc.')
    expect(weekRange('2026-12-30')).toBe('30\u00a0déc.\u00a0– 5\u00a0janv.')
    expect(relativeWeek('2026-12-16', '2026-12-16')).toBe('Cette semaine')
    expect(relativeWeek('2026-12-23', '2026-12-16')).toBe('Semaine prochaine')
    expect(relativeWeek('2027-01-06', '2026-12-16')).toBe('Dans 3 semaines')
    expect(relativeWeek('2026-12-09', '2026-12-16')).toBe('Semaine dernière')
  })

  it('list the days of a week, and the weekdays of the usual rhythm', () => {
    const days = weekDays('2026-12-23')
    expect(days.map((d) => `${d.short} ${d.number}`)).toEqual([
      'mer. 23',
      'jeu. 24',
      'ven. 25',
      'sam. 26',
      'dim. 27',
      'lun. 28',
      'mar. 29',
    ])
    expect(slotName(days[1]!, 'evening')).toBe('Jeudi 24 décembre, soir')
    expect(weekdays().map((d) => d.long)).toEqual(['mercredi', 'jeudi', 'vendredi', 'samedi', 'dimanche', 'lundi', 'mardi'])
    expect(slotName(weekdays()[0]!, 'afternoon')).toBe('Mercredi, après-midi')
  })
})

describe('holidays', () => {
  it('mark Christmas and New Year, and the two evenings nobody should raid', () => {
    expect(holidayOf('2026-12-24')).toBe('Réveillon')
    expect(holidayOf('2026-12-25')).toBe('Noël')
    expect(holidayOf('2027-01-01')).toBe('Jour de l’an')
    expect(holidayOf('2026-12-26')).toBeNull()
    expect(slotNote('2026-12-24', 'evening')).toBe('Faut pas déconner quand même')
    expect(slotNote('2026-12-31', 'evening')).toBe('Faut pas déconner quand même')
    expect(slotNote('2026-12-24', 'afternoon')).toBeNull()
    expect(slotNote('2026-12-25', 'evening')).toBeNull()
    const days = weekDays('2026-12-23')
    expect(days[1]!.notes).toEqual({ afternoon: null, evening: 'Faut pas déconner quand même' })
    expect(days[2]!.holiday).toBe('Noël')
  })

  it('name the weeks of Christmas and New Year', () => {
    expect(holidayWeekName('2026-12-23')).toBe('Semaine de Noël')
    expect(holidayWeekName('2026-12-30')).toBe('Semaine du Nouvel An')
    expect(holidayWeekName('2026-12-16')).toBeNull()
    expect(holidayWeekKind('2026-12-23')).toBe('christmas')
    expect(holidayWeekKind('2026-12-30')).toBe('newyear')
    expect(holidayWeekKind('2027-01-06')).toBeNull()
    expect(weekShortTitle('2026-12-23', '2026-12-16')).toBe('Noël')
    expect(weekShortTitle('2026-12-30', '2026-12-16')).toBe('Nouvel An')
    expect(weekShortTitle('2027-01-20', '2027-01-13')).toBe('Semaine prochaine')
    expect(weekSpan('2026-12-30')).toBe('du mercredi 30 décembre au mardi 5 janvier')
  })

  it('show Christmas and New Year together, and keep Christmas week in view while it runs', () => {
    // Sunday 20 December: the week of the 16th runs; next come Christmas and New Year.
    expect(defaultFirstWeek('2026-12-16')).toBe('2026-12-23')
    expect(windowWeeks('2026-12-23')).toEqual(['2026-12-23', '2026-12-30'])
    expect(windowTitle('2026-12-23', '2026-12-16')).toBe('Semaine de Noël et semaine du Nouvel An')
    expect(weekRange('2026-12-23', 2)).toBe('23\u00a0déc.\u00a0– 5\u00a0janv.')
    // After the reset of the 23rd, Christmas week is the current one and stays first.
    expect(defaultFirstWeek('2026-12-23')).toBe('2026-12-23')
    expect(windowTitle('2026-12-23', '2026-12-23')).toBe('Semaine de Noël et semaine du Nouvel An')
    // Outside the holidays: next week and the one after.
    expect(defaultFirstWeek('2027-01-13')).toBe('2027-01-20')
    expect(windowTitle('2027-01-20', '2027-01-13')).toBe('Les deux prochaines semaines')
    expect(windowTitle('2027-01-13', '2027-01-13')).toBe('Cette semaine et la suivante')
    expect(weekTitle('2026-12-30', '2026-12-16')).toBe('Semaine du Nouvel An')
    expect(weekTitle('2027-01-27', '2027-01-13')).toBe('Dans 2 semaines')
  })

  it('wear the Christmas look until the reset after New Year', () => {
    expect(isFestive(Date.parse('2026-12-20T10:00:00Z'))).toBe(true)
    expect(isFestive(Date.parse('2027-01-06T03:59:00Z'))).toBe(true)
    expect(isFestive(Date.parse('2027-01-06T04:00:00Z'))).toBe(false)
    expect(isFestive(Date.parse('2026-12-10T10:00:00Z'))).toBe(false)
  })
})

describe('the guild’s answers', () => {
  const answers = [
    { slots: slots([1, 'yes'], [3, 'yes']), character: { spec: 'prot', name: 'Varian' } },
    { slots: slots([1, 'yes'], [3, 'maybe']), character: { spec: 'disc', name: 'Anduin' } },
    { slots: slots([1, 'yes'], [5, 'yes']), character: { spec: 'frost', name: 'Jaina' } },
    { slots: slots([1, 'maybe']), character: { spec: 'arcane', name: 'Aegwynn' } },
  ]

  it('count the players per slot, with their roles', () => {
    const summary = summarize(answers)
    expect(summary).toHaveLength(14)
    expect(summary[1]).toEqual({ index: 1, yes: 3, maybe: 1, roles: { tank: 1, healer: 1, melee: 0, ranged: 1 } })
    expect(summary[3]).toMatchObject({ yes: 1, maybe: 1 })
    expect(summary[0]).toMatchObject({ yes: 0, maybe: 0 })
  })

  it('put the fullest slots first, maybes breaking ties', () => {
    const best = bestSlots(summarize(answers))
    expect(best.map((s) => s.index)).toEqual([1, 3, 5])
    expect(bestSlots(summarize([]))).toEqual([])
  })

  it('group players by the role of their main spec', () => {
    expect(byRole(answers).map((g) => [g.role, g.items.map((a) => a.character.name)])).toEqual([
      ['tank', ['Varian']],
      ['healer', ['Anduin']],
      ['ranged', ['Aegwynn', 'Jaina']],
    ])
  })
})

describe('raids in a week', () => {
  const raid = (id: number, startsAt: string, status: Raid['status'] = 'planned') => ({ id, startsAt, status }) as Raid

  it('sit in their slot, cancelled ones and other weeks left out', () => {
    const map = raidsBySlot(
      [
        raid(1, '2026-12-25T19:30:00Z'),
        raid(2, '2026-12-25T19:00:00Z'),
        raid(3, '2026-12-26T14:00:00Z', 'cancelled'),
        raid(4, '2026-12-27T13:00:00Z', 'done'),
        raid(5, '2026-12-18T19:15:00Z'),
      ],
      '2026-12-23',
      PARIS,
    )
    expect([...map.keys()].sort((a, b) => a - b)).toEqual([5, 8])
    expect(map.get(5)!.map((r) => r.id)).toEqual([2, 1])
    expect(map.get(8)!.map((r) => r.id)).toEqual([4])
  })

  it('start at 21:00 in the evening and 15:00 in the afternoon when created from a slot', () => {
    expect(slotStartInput('2026-12-26', 'evening')).toBe('2026-12-26T21:00')
    expect(slotStartInput('2026-12-26', 'afternoon')).toBe('2026-12-26T15:00')
  })
})

describe('save queue', () => {
  function deferred() {
    let resolve!: () => void
    let reject!: (e: unknown) => void
    const promise = new Promise<void>((res, rej) => {
      resolve = res
      reject = rej
    })
    return { promise, resolve, reject }
  }

  it('sends one value at a time, and only the latest of those that waited', async () => {
    const sent: number[] = []
    const pending: ReturnType<typeof deferred>[] = []
    const states: SaveState[] = []
    const queue = new SaveQueue<number>(
      (v) => {
        sent.push(v)
        const d = deferred()
        pending.push(d)
        return d.promise
      },
      (s) => states.push(s),
    )
    queue.push(1)
    queue.push(2)
    queue.push(3)
    expect(sent).toEqual([1])
    expect(queue.busy()).toBe(true)
    pending[0]!.resolve()
    await Promise.resolve()
    await Promise.resolve()
    expect(sent).toEqual([1, 3])
    pending[1]!.resolve()
    await queue.idle()
    expect(queue.busy()).toBe(false)
    expect(states.at(-1)).toBe('saved')
  })

  it('keeps a failed value for a retry', async () => {
    let fail = true
    const sent: string[] = []
    let state: SaveState = 'idle'
    let error: unknown = null
    const queue = new SaveQueue<string>(
      async (v) => {
        sent.push(v)
        if (fail) throw new Error('Serveur injoignable')
      },
      (s, e) => {
        state = s
        error = e
      },
    )
    queue.push('a')
    await queue.idle()
    expect(state).toBe('error')
    expect((error as Error).message).toBe('Serveur injoignable')
    fail = false
    queue.retry()
    await queue.idle()
    expect(sent).toEqual(['a', 'a'])
    expect(state).toBe('saved')
    // Nothing failed: retry does nothing.
    queue.retry()
    await queue.idle()
    expect(sent).toEqual(['a', 'a'])
  })
})

describe('journal', () => {
  it('says who gave whose availability, and for which week', () => {
    expect(actionLabel('availability.answer')).toBe('a donné les dispos de')
    expect(actionLabel('preferences.save')).toBe('a noté les préférences de raid de')
    expect(auditDetail({ action: 'availability.answer', details: '2026-12-23' })).toBe('semaine du 23 déc.')
    expect(auditDetail({ action: 'preferences.save', details: null })).toBeNull()
  })
})
