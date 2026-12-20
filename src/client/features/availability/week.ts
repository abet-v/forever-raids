// Availability page helpers: labels of weeks, days and slots, the guild's count per slot, the
// raids already planned in a week, the holidays. Pure functions, no React: tested in
// tests/client/availability.test.ts.

import { roleOf } from '../../../shared/game/specs.ts'
import {
  DAYS_PER_WEEK,
  SLOT_COUNT,
  addDays,
  addWeeks,
  daysBetween,
  slotOf,
  type SlotAnswer,
  type SlotKind,
} from '../../../shared/availability.ts'
import { ROLES, type Character, type Raid, type Role, type RoleCounts } from '../../../shared/types.ts'

export const SLOT_LABELS: Record<SlotKind, string> = { afternoon: 'Après-midi', evening: 'Soir' }
export const SLOT_SHORT: Record<SlotKind, string> = { afternoon: 'Aprem', evening: 'Soir' }
/** Rough hours, so everyone means the same thing by "afternoon" and "evening". */
export const SLOT_HOURS: Record<SlotKind, string> = {
  afternoon: '14\u00a0h – 18\u00a0h',
  evening: 'à partir de 20\u00a0h\u00a030',
}

export const ANSWER_LABELS: Record<SlotAnswer, string> = { yes: 'Dispo', maybe: 'Peut-être', no: 'Pas dispo' }

/** A tap moves a slot along: not available → available → if needed → not available. */
export function nextAnswer(answer: SlotAnswer): SlotAnswer {
  return answer === 'no' ? 'yes' : answer === 'yes' ? 'maybe' : 'no'
}

// ---------------------------------------------------------------------------
// dates. Week and day names are calendar dates, formatted in UTC so they read the same everywhere.

const at = (date: string) => Date.parse(`${date}T00:00:00Z`)
const weekdayShortFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', timeZone: 'UTC' })
const weekdayLongFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', timeZone: 'UTC' })
const dayMonthFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })
/** "5 janv." that never breaks between the day and the month. */
const dayMonth = (date: string) => dayMonthFmt.format(at(date)).replace(' ', '\u00a0')
const longDayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const shortDayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })

/** "mer." */
export function weekdayShort(date: string): string {
  return weekdayShortFmt.format(at(date))
}

/** "mercredi" */
export function weekdayLong(date: string): string {
  return weekdayLongFmt.format(at(date))
}

/** "23" */
export function dayOfMonth(date: string): string {
  return String(new Date(at(date)).getUTCDate())
}

/** "mer. 23 déc." */
export function formatShortDay(date: string): string {
  return shortDayFmt.format(at(date))
}

/** "mercredi 23 décembre" */
export function formatLongDay(date: string): string {
  return longDayFmt.format(at(date))
}

/** "23 – 29 déc.", "30 déc. – 5 janv.": the Wednesday to the Tuesday of a week (or of several). */
export function weekRange(week: string, weeks = 1): string {
  const last = addDays(week, DAYS_PER_WEEK * weeks - 1)
  const sameMonth = week.slice(0, 7) === last.slice(0, 7)
  // No line break inside a date, nor before the dash.
  return `${sameMonth ? dayOfMonth(week) : dayMonth(week)}\u00a0– ${dayMonth(last)}`
}

/** "Cette semaine", "Semaine prochaine", "Dans 3 semaines", "Semaine dernière", "Il y a 2 semaines". */
export function relativeWeek(week: string, current: string): string {
  const n = Math.round(daysBetween(current, week) / DAYS_PER_WEEK)
  if (n === 0) return 'Cette semaine'
  if (n === 1) return 'Semaine prochaine'
  if (n === -1) return 'Semaine dernière'
  return n > 0 ? `Dans ${n} semaines` : `Il y a ${-n} semaines`
}

// ---------------------------------------------------------------------------
// holidays: fixed dates, shown on their day whatever the year

const HOLIDAYS: Record<string, string> = {
  '12-24': 'Réveillon',
  '12-25': 'Noël',
  '12-31': 'Saint-Sylvestre',
  '01-01': 'Jour de l’an',
}

/** Evenings no raid should take, with the word the page says about them. */
const EVENING_NOTES: Record<string, string> = {
  '12-24': 'Faut pas déconner quand même',
  '12-31': 'Faut pas déconner quand même',
}

export function holidayOf(date: string): string | null {
  return Object.hasOwn(HOLIDAYS, date.slice(5)) ? HOLIDAYS[date.slice(5)]! : null
}

export function slotNote(date: string, kind: SlotKind): string | null {
  return kind === 'evening' && Object.hasOwn(EVENING_NOTES, date.slice(5)) ? EVENING_NOTES[date.slice(5)]! : null
}

export type HolidayWeek = 'christmas' | 'newyear'

const HOLIDAY_WEEKS: Record<HolidayWeek, { name: string; short: string }> = {
  christmas: { name: 'Semaine de Noël', short: 'Noël' },
  newyear: { name: 'Semaine du Nouvel An', short: 'Nouvel An' },
}

/** The holiday a week holds: 25 December or 1 January. */
export function holidayWeekKind(week: string): HolidayWeek | null {
  const dates = Array.from({ length: DAYS_PER_WEEK }, (_, i) => addDays(week, i).slice(5))
  if (dates.includes('12-25')) return 'christmas'
  if (dates.includes('01-01')) return 'newyear'
  return null
}

/** "Semaine de Noël", "Semaine du Nouvel An", for the weeks holding 25 December and 1 January. */
export function holidayWeekName(week: string): string | null {
  const kind = holidayWeekKind(week)
  return kind ? HOLIDAY_WEEKS[kind].name : null
}

/** A week's heading: its holiday, else where it stands ("Semaine prochaine"). */
export function weekTitle(week: string, current: string): string {
  return holidayWeekName(week) ?? relativeWeek(week, current)
}

/** A week in a card title: "Noël", "Nouvel An", else "Semaine prochaine". */
export function weekShortTitle(week: string, current: string): string {
  const kind = holidayWeekKind(week)
  return kind ? HOLIDAY_WEEKS[kind].short : relativeWeek(week, current)
}

/** "du mercredi 23 décembre au mardi 29 décembre" */
export function weekSpan(week: string): string {
  return `du ${formatLongDay(week)} au ${formatLongDay(addDays(week, DAYS_PER_WEEK - 1))}`
}

// ---------------------------------------------------------------------------
// the weeks the page shows at once

/** The page shows two weeks side by side in time, so nobody has to page to the second one. */
export const WINDOW_WEEKS = 2

/**
 * First week shown: next week, the one people plan for. A holiday week stays in view while it
 * runs (Christmas week after the reset of the 23rd), its days being the ones that matter.
 */
export function defaultFirstWeek(current: string): string {
  return holidayWeekName(current) ? current : addWeeks(current, 1)
}

/** The weeks shown from the first one. */
export function windowWeeks(first: string): string[] {
  return Array.from({ length: WINDOW_WEEKS }, (_, i) => addWeeks(first, i))
}

/** "Semaine de Noël et semaine du Nouvel An", "Les deux prochaines semaines", "Cette semaine et la suivante". */
export function windowTitle(first: string, current: string): string {
  const second = addWeeks(first, 1)
  const a = holidayWeekName(first)
  const b = holidayWeekName(second)
  if (a && b) return `${a} et ${b.charAt(0).toLowerCase()}${b.slice(1)}`
  const n = Math.round(daysBetween(current, first) / DAYS_PER_WEEK)
  if (n === 0) return 'Cette semaine et la suivante'
  if (n === 1) return 'Les deux prochaines semaines'
  return `Dans ${n} et ${n + 1} semaines`
}

// ---------------------------------------------------------------------------
// the days a grid shows: the dates of a raid week, or the weekdays of the preferences

export interface DayInfo {
  key: string
  /** "mer." */
  short: string
  /** "23", for a date. */
  number: string | null
  /** "mercredi 23 décembre", or "mercredi". */
  long: string
  /** A date of a raid week, null for a weekday of the preferences. */
  date: string | null
  holiday: string | null
  notes: Record<SlotKind, string | null>
}

/** The seven days of a raid week, Wednesday first. */
export function weekDays(week: string): DayInfo[] {
  return Array.from({ length: DAYS_PER_WEEK }, (_, i) => {
    const date = addDays(week, i)
    return {
      key: date,
      short: weekdayShort(date),
      number: dayOfMonth(date),
      long: formatLongDay(date),
      date,
      holiday: holidayOf(date),
      notes: { afternoon: slotNote(date, 'afternoon'), evening: slotNote(date, 'evening') },
    }
  })
}

/** Any Wednesday: its week gives the names of the weekdays. */
const SAMPLE_WEEK = '2026-12-02'

/** Wednesday to Tuesday, for the usual rhythm. */
export function weekdays(): DayInfo[] {
  return Array.from({ length: DAYS_PER_WEEK }, (_, i) => {
    const date = addDays(SAMPLE_WEEK, i)
    return {
      key: `d${i}`,
      short: weekdayShort(date),
      number: null,
      long: weekdayLong(date),
      date: null,
      holiday: null,
      notes: { afternoon: null, evening: null },
    }
  })
}

/** "Jeudi 24 décembre, soir", "Jeudi, soir" */
export function slotName(day: DayInfo, kind: SlotKind): string {
  return `${day.long.charAt(0).toUpperCase()}${day.long.slice(1)}, ${SLOT_LABELS[kind].toLowerCase()}`
}

// ---------------------------------------------------------------------------
// the guild's answers, slot by slot

export interface Answerer {
  slots: readonly SlotAnswer[]
  character: Pick<Character, 'spec'>
}

export interface SlotSummary {
  index: number
  yes: number
  maybe: number
  /** Roles of the players available. */
  roles: RoleCounts
}

function noRoles(): RoleCounts {
  return { tank: 0, healer: 0, melee: 0, ranged: 0 }
}

export function summarize(answers: readonly Answerer[]): SlotSummary[] {
  const out = Array.from({ length: SLOT_COUNT }, (_, index): SlotSummary => ({ index, yes: 0, maybe: 0, roles: noRoles() }))
  for (const a of answers) {
    const role = roleOf(a.character.spec)
    a.slots.forEach((answer, i) => {
      const s = out[i]
      if (!s) return
      if (answer === 'yes') {
        s.yes += 1
        s.roles[role] += 1
      } else if (answer === 'maybe') s.maybe += 1
    })
  }
  return out
}

/** The slots with the most players available (maybes break ties), at most `limit`, none empty. */
export function bestSlots(summary: readonly SlotSummary[], limit = 3): SlotSummary[] {
  return summary
    .filter((s) => s.yes > 0)
    .sort((a, b) => b.yes - a.yes || b.maybe - a.maybe || a.index - b.index)
    .slice(0, limit)
}

/** Players grouped by the role of their main spec, in the site's role order; empty roles left out. */
export function byRole<T extends { character: Pick<Character, 'spec' | 'name'> }>(answers: readonly T[]): { role: Role; items: T[] }[] {
  return ROLES.map((role) => ({
    role,
    items: answers
      .filter((a) => roleOf(a.character.spec) === role)
      .sort((a, b) => a.character.name.localeCompare(b.character.name, 'fr')),
  })).filter((g) => g.items.length > 0)
}

/** Raids of a week that are not cancelled, by slot. */
export function raidsBySlot(raids: readonly Raid[], week: string, timeZone: string): Map<number, Raid[]> {
  const out = new Map<number, Raid[]>()
  for (const raid of raids) {
    if (raid.status === 'cancelled') continue
    const t = Date.parse(raid.startsAt)
    if (Number.isNaN(t)) continue
    const slot = slotOf(t, timeZone)
    if (slot.week !== week) continue
    const list = out.get(slot.index)
    if (list) list.push(raid)
    else out.set(slot.index, [raid])
  }
  for (const list of out.values()) list.sort((a, b) => a.startsAt.localeCompare(b.startsAt))
  return out
}

/** datetime-local value for a raid created from a slot: 21:00 in the evening, 15:00 in the afternoon. */
export function slotStartInput(date: string, kind: SlotKind): string {
  return `${date}T${kind === 'evening' ? '21:00' : '15:00'}`
}

// ---------------------------------------------------------------------------
// Christmas look of the page

export interface FestiveSeason {
  /** ISO instants, start included, end excluded. */
  from: string
  until: string
}

/**
 * The page wears its Christmas look for the holidays of 2026, until the reset that ends the week
 * of New Year (Wednesday 6 January 2027, 05:00 in Paris), then goes back to its usual look by
 * itself. Another season is one more entry.
 */
export const FESTIVE_SEASONS: readonly FestiveSeason[] = [{ from: '2026-12-18T23:00:00Z', until: '2027-01-06T04:00:00Z' }]

export function isFestive(now: number, seasons: readonly FestiveSeason[] = FESTIVE_SEASONS): boolean {
  return seasons.some((s) => now >= Date.parse(s.from) && now < Date.parse(s.until))
}
