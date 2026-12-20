// Availability for the raid weeks and usual raid preferences, shared by the server and the client.
//
// A raid week runs from one weekly reset to the next: Wednesday at 05:00 in the guild's time zone
// (the EU reset, 04:00 UTC in winter). It is named after its Wednesday, "2026-12-23". Each day has
// two slots, the afternoon and the evening. Hours before the reset count as the night of the day
// before, so an evening that runs past midnight stays on its day and a Tuesday night stays in its
// week. Preferences use the same 14 slots, by weekday, Wednesday first.

import { RAID_LIST } from './game/raids.ts'
import type { Character } from './types.ts'

/** Wednesday, in Date#getUTCDay numbering. */
export const RESET_WEEKDAY = 3
/** Hour of the weekly reset, in the guild's time zone. */
export const RESET_HOUR = 5
/** From this hour, a time belongs to the evening slot; from the reset hour to here, the afternoon. */
export const EVENING_FROM_HOUR = 18

export const DAYS_PER_WEEK = 7
export const SLOT_KINDS = ['afternoon', 'evening'] as const
export type SlotKind = (typeof SLOT_KINDS)[number]
/** Slots of a week: day 0 (Wednesday) afternoon, day 0 evening, day 1 afternoon... */
export const SLOT_COUNT = DAYS_PER_WEEK * SLOT_KINDS.length

/** yes: available. maybe: if needed. no: not available (or not ticked). */
export const SLOT_ANSWERS = ['yes', 'maybe', 'no'] as const
export type SlotAnswer = (typeof SLOT_ANSWERS)[number]

/** Weeks ahead a player can answer for; the current week is 0. */
export const MAX_WEEKS_AHEAD = 12

export const AVAILABILITY_LIMITS = {
  comment: 200,
} as const

/** Raid nights a week a player would like; the last choice means "that many or more". */
export const NIGHTS_CHOICES = [1, 2, 3, 4] as const

/** Raids a player can say they want to do: the open ones, without the dungeons run as a raid group. */
export const PREFERENCE_INSTANCES: readonly string[] = RAID_LIST.filter((r) => r.availability === 'open' && !r.dungeon).map(
  (r) => r.key,
)

const DAY_MS = 86_400_000

export function slotIndex(day: number, kind: SlotKind): number {
  return day * SLOT_KINDS.length + (kind === 'evening' ? 1 : 0)
}

export function slotDay(index: number): number {
  return Math.floor(index / SLOT_KINDS.length)
}

export function slotKind(index: number): SlotKind {
  return index % SLOT_KINDS.length === 0 ? 'afternoon' : 'evening'
}

export function emptySlots(): SlotAnswer[] {
  return Array.from({ length: SLOT_COUNT }, () => 'no' as const)
}

// ---------------------------------------------------------------------------
// calendar dates ("2026-12-23") and the guild's time zone

/** Date + n days. Calendar dates are computed at UTC midnight, where days never change length. */
export function addDays(date: string, n: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10)
}

export function addWeeks(week: string, n: number): string {
  return addDays(week, n * DAYS_PER_WEEK)
}

/** Whole days from one date to another (negative when `to` comes first). */
export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS)
}

/** Day of the week of a calendar date, 0 = Sunday. */
export function weekdayOf(date: string): number {
  return new Date(`${date}T00:00:00Z`).getUTCDay()
}

/** A week's name: an existing calendar date ("YYYY-MM-DD") that falls on a Wednesday. */
export function isWeekKey(v: unknown): v is string {
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false
  const t = Date.parse(`${v}T00:00:00Z`)
  if (Number.isNaN(t)) return false
  const d = new Date(t)
  return d.toISOString().slice(0, 10) === v && d.getUTCDay() === RESET_WEEKDAY
}

/** The seven dates of a week, Wednesday first. */
export function weekDates(week: string): string[] {
  return Array.from({ length: DAYS_PER_WEEK }, (_, i) => addDays(week, i))
}

const formatters = new Map<string, Intl.DateTimeFormat>()

function partsFormatter(timeZone: string): Intl.DateTimeFormat {
  let f = formatters.get(timeZone)
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hourCycle: 'h23',
    })
    formatters.set(timeZone, f)
  }
  return f
}

/** Calendar date and hour (0–23) of an instant in a time zone. */
export function zonedDateHour(at: Date | number, timeZone: string): { date: string; hour: number } {
  const parts = partsFormatter(timeZone).formatToParts(typeof at === 'number' ? at : at.getTime())
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? '0'
  return { date: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) % 24 }
}

/** The day an instant belongs to: before the reset hour, the night of the day before. */
export function raidDayOf(at: Date | number, timeZone: string): { day: string; hour: number } {
  const { date, hour } = zonedDateHour(at, timeZone)
  return { day: hour < RESET_HOUR ? addDays(date, -1) : date, hour }
}

/** The raid week holding an instant: the date of the Wednesday its reset fell on. */
export function raidWeekOf(at: Date | number, timeZone: string): string {
  const { day } = raidDayOf(at, timeZone)
  return addDays(day, -((weekdayOf(day) - RESET_WEEKDAY + 7) % 7))
}

/** Week and slot of an instant (a raid's start): 20:30 is the evening, 02:00 the evening before. */
export function slotOf(at: Date | number, timeZone: string): { week: string; index: number } {
  const { day, hour } = raidDayOf(at, timeZone)
  const week = addDays(day, -((weekdayOf(day) - RESET_WEEKDAY + 7) % 7))
  const kind: SlotKind = hour >= RESET_HOUR && hour < EVENING_FROM_HOUR ? 'afternoon' : 'evening'
  return { week, index: slotIndex(daysBetween(week, day), kind) }
}

// ---------------------------------------------------------------------------
// storage: one character per slot, "y" yes, "m" maybe, "-" no

const CODES: Record<SlotAnswer, string> = { yes: 'y', maybe: 'm', no: '-' }

export function encodeSlots(slots: readonly SlotAnswer[]): string {
  return Array.from({ length: SLOT_COUNT }, (_, i) => CODES[slots[i] ?? 'no'] ?? '-').join('')
}

/** Stored slots; anything unreadable is "no". */
export function decodeSlots(text: unknown): SlotAnswer[] {
  const s = typeof text === 'string' ? text : ''
  return Array.from({ length: SLOT_COUNT }, (_, i) => (s[i] === 'y' ? 'yes' : s[i] === 'm' ? 'maybe' : 'no'))
}

// ---------------------------------------------------------------------------
// API shapes

/** A player's answer for one raid week. */
export interface WeekAnswer {
  week: string
  characterId: number
  slots: SlotAnswer[]
  /** A word for the guild ("dispo après 21 h le 24"), shown to everyone. */
  comment: string | null
  createdAt: string
  updatedAt: string
  updatedBy: string
  character: Character
}

/** GET /api/availability?week=…: every answer for that week. */
export interface AvailabilityWeek {
  week: string
  answers: WeekAnswer[]
  /**
   * Players who signed up to a raid lately (or soon) and gave no answer for this week, one
   * character per linked Discord account.
   */
  missing: Character[]
}

/** A player's usual raid rhythm, for planning the weeks to come. */
export interface RaidPreferences {
  characterId: number
  /** By weekday, Wednesday first. */
  slots: SlotAnswer[]
  /** Raid nights a week wanted (NIGHTS_CHOICES), null when not said. */
  nights: number | null
  /** Raid keys the player wants to do (PREFERENCE_INSTANCES). */
  instances: string[]
  comment: string | null
  createdAt: string
  updatedAt: string
  updatedBy: string
  character: Character
}

/** GET /api/preferences: every player's preferences. */
export interface PreferencesOverview {
  answers: RaidPreferences[]
  /** Like AvailabilityWeek.missing: players who raid and gave none. */
  missing: Character[]
}
