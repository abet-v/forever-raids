// Raid weeks (from one Wednesday 05:00 reset to the next, Paris time) and the slots of a week.

import { describe, expect, it } from 'vitest'
import {
  PREFERENCE_INSTANCES,
  SLOT_COUNT,
  addWeeks,
  decodeSlots,
  emptySlots,
  encodeSlots,
  isWeekKey,
  raidWeekOf,
  slotDay,
  slotIndex,
  slotKind,
  slotOf,
  weekDates,
  zonedDateHour,
} from '../../src/shared/availability.ts'

const PARIS = 'Europe/Paris'

describe('raid weeks', () => {
  it('start at the reset, Wednesday 05:00 in Paris', () => {
    // Winter: Paris is UTC+1, so the reset of Wednesday 23 December is at 04:00 UTC.
    expect(raidWeekOf(new Date('2026-12-23T03:59:00Z'), PARIS)).toBe('2026-12-16')
    expect(raidWeekOf(new Date('2026-12-23T04:00:00Z'), PARIS)).toBe('2026-12-23')
    // Sunday before: still the week of the 16th; Tuesday night after midnight too.
    expect(raidWeekOf(new Date('2026-12-20T10:00:00Z'), PARIS)).toBe('2026-12-16')
    expect(raidWeekOf(new Date('2026-12-22T23:30:00Z'), PARIS)).toBe('2026-12-16')
    expect(raidWeekOf(new Date('2026-12-29T22:00:00Z'), PARIS)).toBe('2026-12-23')
  })

  it('follow summer time: 05:00 in Paris is 03:00 UTC in July', () => {
    expect(raidWeekOf(new Date('2027-07-07T02:59:00Z'), PARIS)).toBe('2027-06-30')
    expect(raidWeekOf(new Date('2027-07-07T03:00:00Z'), PARIS)).toBe('2027-07-07')
  })

  it('are named after an existing Wednesday', () => {
    expect(isWeekKey('2026-12-23')).toBe(true)
    expect(isWeekKey('2026-12-24')).toBe(false)
    expect(isWeekKey('2026-02-30')).toBe(false)
    expect(isWeekKey('2026-12-2')).toBe(false)
    expect(isWeekKey(20261223)).toBe(false)
  })

  it('run from Wednesday to Tuesday, across months and years', () => {
    expect(weekDates('2026-12-30')).toEqual([
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
      '2027-01-04',
      '2027-01-05',
    ])
    expect(addWeeks('2026-12-23', 1)).toBe('2026-12-30')
    expect(addWeeks('2026-12-23', -1)).toBe('2026-12-16')
    // Across the change to summer time (28 March 2027): still seven days a week.
    expect(addWeeks('2027-03-24', 1)).toBe('2027-03-31')
  })

  it('read the date and hour in the guild’s time zone', () => {
    expect(zonedDateHour(new Date('2026-12-24T23:30:00Z'), PARIS)).toEqual({ date: '2026-12-25', hour: 0 })
    expect(zonedDateHour(new Date('2026-12-24T23:30:00Z'), 'UTC')).toEqual({ date: '2026-12-24', hour: 23 })
  })
})

describe('slots', () => {
  it('go afternoon then evening, from Wednesday', () => {
    expect(SLOT_COUNT).toBe(14)
    expect(slotIndex(0, 'afternoon')).toBe(0)
    expect(slotIndex(1, 'evening')).toBe(3)
    expect(slotIndex(6, 'evening')).toBe(13)
    expect([slotDay(13), slotKind(13)]).toEqual([6, 'evening'])
    expect([slotDay(4), slotKind(4)]).toEqual([2, 'afternoon'])
  })

  it('place a raid in its slot', () => {
    // Friday 18 December 2026, 20:15 in Paris: the evening of day 2 of the week of the 16th.
    expect(slotOf(new Date('2026-12-18T19:15:00Z'), PARIS)).toEqual({ week: '2026-12-16', index: 5 })
    // Saturday 15:00: the afternoon.
    expect(slotOf(new Date('2026-12-19T14:00:00Z'), PARIS)).toEqual({ week: '2026-12-16', index: 6 })
    // 00:30 on Thursday is still Wednesday night; 01:00 on Wednesday is Tuesday night, last week.
    expect(slotOf(new Date('2026-12-23T23:30:00Z'), PARIS)).toEqual({ week: '2026-12-23', index: 1 })
    expect(slotOf(new Date('2026-12-23T00:00:00Z'), PARIS)).toEqual({ week: '2026-12-16', index: 13 })
  })

  it('are stored as one letter each', () => {
    const slots = emptySlots()
    slots[0] = 'yes'
    slots[13] = 'maybe'
    expect(encodeSlots(slots)).toBe('y------------m')
    expect(decodeSlots('y------------m')).toEqual(slots)
    // Short or broken text reads as "no" for the missing slots.
    expect(decodeSlots('ym')).toEqual(['yes', 'maybe', ...Array(12).fill('no')])
    expect(decodeSlots(null)).toEqual(emptySlots())
  })
})

describe('preference raids', () => {
  it('are the open raids, without the dungeons run as a raid group', () => {
    expect(PREFERENCE_INSTANCES).toEqual(['bd', 'hs', 'ony'])
  })
})
