// Raid scheduling helpers: default start slot, suggested title, instance labels, raid phase
// and the opening dates of the Forever raids. Pure functions, no React: tested in
// tests/client/raids-schedule.test.ts.

import { RAIDS, RAID_LIST, type RaidInfo } from '../../../shared/game/raids.ts'
import type { Raid } from '../../../shared/types.ts'
import { toLocalInput } from '../../lib/format.ts'

/** Wednesday (Date#getDay numbering): the EU weekly reset and the guild's usual raid night. */
export const DEFAULT_WEEKDAY = 3
export const DEFAULT_HOUR = 21
/** Default raid length, also used to guess when a raid without a duration ends. */
export const DEFAULT_DURATION = 180

/** Next `weekday` at `hour:minute`, local time, strictly after `now`. */
export function nextWeekdayAt(now: Date, weekday = DEFAULT_WEEKDAY, hour = DEFAULT_HOUR, minute = 0): Date {
  const ahead = (weekday - now.getDay() + 7) % 7
  // Building the date from its parts keeps the wall-clock time across DST changes.
  const at = (days: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, hour, minute)
  const candidate = at(ahead)
  return candidate.getTime() > now.getTime() ? candidate : at(ahead + 7)
}

/** Default value of the raid form's datetime-local input: next Wednesday at 21:00. */
export function defaultStartInput(now: Date = new Date()): string {
  return toLocalInput(nextWeekdayAt(now).toISOString())
}

/** datetime-local value → Date, or null when empty or invalid. */
export function parseLocalInput(value: string): Date | null {
  if (!value) return null
  const d = new Date(value)
  return Number.isNaN(d.getTime()) ? null : d
}

const weekdayFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long' })

/** "Hyjal du mercredi", "MC du mardi", "Sortie du samedi" (free-form events). */
export function suggestTitle(instance: string, start: Date | null): string {
  const info = RAIDS[instance]
  const base = info && info.availability !== 'custom' ? info.short : 'Sortie'
  if (!start || Number.isNaN(start.getTime())) return base
  return `${base} du ${weekdayFmt.format(start)}`
}

/** Local calendar day of a date, "2026-12-09". */
function localDay(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
}

/**
 * True while the instance is announced with an opening date that has not come yet.
 * opensAt is a calendar date ("2026-12-09"), compared with the local calendar day.
 */
export function opensLater(info: RaidInfo, now: Date): boolean {
  return !!info.opensAt && localDay(now) < info.opensAt.slice(0, 10)
}

const openingLongFmt = new Intl.DateTimeFormat('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' })
const openingShortFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })

/**
 * "mercredi 9 décembre" (long) or "9 déc." (short). Opening dates are calendar dates, parsed
 * as UTC midnight, so they are formatted in UTC to show the same day everywhere.
 */
export function formatOpeningDate(date: string, style: 'long' | 'short' = 'long'): string {
  const t = Date.parse(date.slice(0, 10))
  if (Number.isNaN(t)) return date
  return (style === 'long' ? openingLongFmt : openingShortFmt).format(t)
}

/** Option text of the instance select: "Sommet d’Hyjal · 20 · ouvre le 9 déc.", "Cœur du Magma · à venir". */
export function instanceLabel(info: RaidInfo, now: Date): string {
  switch (info.availability) {
    case 'custom':
      return `${info.nameFr} · taille libre`
    case 'upcoming':
      return `${info.nameFr} · à venir`
    case 'open': {
      const label = `${info.nameFr} · ${info.size}`
      return info.opensAt && opensLater(info, now) ? `${label} · ouvre le ${formatOpeningDate(info.opensAt, 'short')}` : label
    }
  }
}

/** Fixed-size instances keep their size; free-form events and unconfirmed raids can change it. */
export function sizeEditable(instance: string): boolean {
  const info = RAIDS[instance]
  return !info || info.availability !== 'open'
}

export interface Opening {
  /** Calendar date, "2026-12-09". */
  date: string
  raids: RaidInfo[]
}

/** Open instances whose opening date is still ahead, grouped by date, soonest first. */
export function upcomingOpenings(now: Date, list: readonly RaidInfo[] = RAID_LIST): Opening[] {
  const byDate = new Map<string, RaidInfo[]>()
  for (const info of list) {
    if (info.availability !== 'open' || !info.opensAt || !opensLater(info, now)) continue
    const date = info.opensAt.slice(0, 10)
    const group = byDate.get(date)
    if (group) group.push(info)
    else byDate.set(date, [info])
  }
  return [...byDate]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([date, raids]) => ({ date, raids }))
}

const daysFmt = new Intl.RelativeTimeFormat('fr-FR', { numeric: 'auto' })

/**
 * Calendar days from today (local) to a calendar date: "dans 10 jours", "demain",
 * "aujourd’hui". Counting days rather than hours keeps "9 décembre" ten days away all day.
 */
export function formatDaysUntil(date: string, now: Date = new Date()): string {
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  const target = Date.parse(date.slice(0, 10))
  if (Number.isNaN(target)) return ''
  return daysFmt.format(Math.round((target - today) / 86_400_000), 'day')
}

const listFmt = new Intl.ListFormat('fr-FR', { type: 'conjunction' })

/** "Profondeurs des Saisons (10), Sommet d’Hyjal (20) et Repaire d’Onyxia (40)". */
export function raidNamesWithSize(raids: readonly RaidInfo[]): string {
  return listFmt.format(raids.map((r) => `${r.nameFr} (${r.size})`))
}

/** Opening date of the instance when a raid on `start` would come before it, else null. */
export function startsBeforeOpening(instance: string, start: Date | null): string | null {
  const opensAt = RAIDS[instance]?.opensAt?.slice(0, 10)
  if (!opensAt || !start || Number.isNaN(start.getTime())) return null
  return localDay(start) < opensAt ? opensAt : null
}

/** Moves a datetime-local value to another calendar day, keeping its time (21:00 when missing). */
export function moveToDate(localValue: string, date: string): string {
  const time = /T(\d{2}:\d{2})/.exec(localValue)?.[1] ?? `${DEFAULT_HOUR}:00`
  return `${date.slice(0, 10)}T${time}`
}

/** 180 → "3 h", 150 → "2 h 30", 45 → "45 min". */
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes))
  const h = Math.floor(total / 60)
  const m = total % 60
  if (h === 0) return `${m} min`
  return m === 0 ? `${h} h` : `${h} h ${String(m).padStart(2, '0')}`
}

/** End of the raid (ISO), when its duration is known. */
export function raidEnd(raid: Pick<Raid, 'startsAt' | 'durationMinutes'>): string | null {
  if (raid.durationMinutes == null) return null
  const start = Date.parse(raid.startsAt)
  return Number.isNaN(start) ? null : new Date(start + raid.durationMinutes * 60_000).toISOString()
}

/**
 * Where a raid stands. "unclosed": planned, but its time is over and nobody filled the
 * report yet (an officer should close it from the Bilan tab).
 */
export type RaidPhase = 'planned' | 'live' | 'unclosed' | 'done' | 'cancelled'

export function raidPhase(raid: Pick<Raid, 'status' | 'startsAt' | 'durationMinutes'>, now: number = Date.now()): RaidPhase {
  if (raid.status !== 'planned') return raid.status
  const start = Date.parse(raid.startsAt)
  if (Number.isNaN(start) || now < start) return 'planned'
  const end = start + (raid.durationMinutes ?? DEFAULT_DURATION) * 60_000
  return now < end ? 'live' : 'unclosed'
}
