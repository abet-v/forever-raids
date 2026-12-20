// State of the raid form (create and edit) and its validation. Pure functions, tested in
// tests/client/raids-schedule.test.ts.

import { RAIDS, RAID_LIST } from '../../../shared/game/raids.ts'
import type { Raid } from '../../../shared/types.ts'
import { fromLocalInput, toLocalInput } from '../../lib/format.ts'
import { DEFAULT_DURATION, defaultStartInput, parseLocalInput, sizeEditable, suggestTitle } from './schedule.ts'

export interface RaidDraft {
  instance: string
  title: string
  /** The officer typed a title: stop replacing it with suggestions. */
  titleEdited: boolean
  /** datetime-local value, local time. */
  start: string
  /** Minutes, as typed (empty: unknown). */
  duration: string
  size: string
  leader: string
  description: string
  announce: boolean
}

/** First instance that is (or will be) open in the game. */
export function defaultInstance(): string {
  return RAID_LIST.find((r) => r.availability === 'open')?.key ?? RAID_LIST[0]?.key ?? 'other'
}

/** A new raid: next Wednesday 21:00 unless `start` (a datetime-local value) says otherwise. */
export function newDraft(now: Date, announce: boolean, start: string = defaultStartInput(now)): RaidDraft {
  const instance = defaultInstance()
  return {
    instance,
    title: suggestTitle(instance, parseLocalInput(start)),
    titleEdited: false,
    start,
    duration: String(DEFAULT_DURATION),
    size: String(RAIDS[instance]?.size ?? 40),
    leader: '',
    description: '',
    announce,
  }
}

/** An untouched suggested title ("Hyjal du mercredi") keeps following the instance and the day. */
export function draftFromRaid(raid: Raid): RaidDraft {
  return {
    instance: raid.instance,
    title: raid.title,
    titleEdited: raid.title !== suggestTitle(raid.instance, parseLocalInput(toLocalInput(raid.startsAt))),
    start: toLocalInput(raid.startsAt),
    duration: raid.durationMinutes != null ? String(raid.durationMinutes) : '',
    size: String(raid.size),
    leader: raid.leader ?? '',
    description: raid.description ?? '',
    announce: false,
  }
}

function resuggest(d: RaidDraft): RaidDraft {
  return d.titleEdited ? d : { ...d, title: suggestTitle(d.instance, parseLocalInput(d.start)) }
}

/** Changing the instance resets the size to the instance's own and refreshes a suggested title. */
export function withInstance(d: RaidDraft, instance: string): RaidDraft {
  return resuggest({ ...d, instance, size: String(RAIDS[instance]?.size ?? d.size) })
}

export function withStart(d: RaidDraft, start: string): RaidDraft {
  return resuggest({ ...d, start })
}

/** Clearing the title hands it back to the suggestions. */
export function withTitle(d: RaidDraft, title: string): RaidDraft {
  return { ...d, title, titleEdited: title.trim() !== '' }
}

export type DraftField = 'title' | 'start' | 'duration' | 'size'
export type DraftErrors = Partial<Record<DraftField, string>>

/** Fields shared by api.createRaid and api.updateRaid. */
export interface RaidFields {
  title: string
  instance: string
  size: number
  startsAt: string
  durationMinutes: number | null
  description: string | null
  leader: string | null
}

export type DraftCheck = { ok: true; value: RaidFields } | { ok: false; errors: DraftErrors }

/** Validates with the server's limits. An empty title falls back to the suggestion. */
export function validateDraft(d: RaidDraft): DraftCheck {
  const errors: DraftErrors = {}
  const title = d.title.trim() || suggestTitle(d.instance, parseLocalInput(d.start))
  if (title.length > 120) errors.title = 'Titre trop long (120 caractères au plus).'
  const startsAt = fromLocalInput(d.start)
  if (!startsAt) errors.start = 'Choisis une date et une heure.'
  let durationMinutes: number | null = null
  if (d.duration.trim()) {
    const n = Number(d.duration)
    if (!Number.isInteger(n) || n < 15 || n > 24 * 60) errors.duration = 'Entre 15 et 1440 minutes.'
    else durationMinutes = n
  }
  let size = RAIDS[d.instance]?.size ?? 40
  if (sizeEditable(d.instance)) {
    const n = Number(d.size)
    if (!d.size.trim() || !Number.isInteger(n) || n < 5 || n > 40) errors.size = 'Entre 5 et 40 joueurs.'
    else size = n
  }
  if (!startsAt || Object.keys(errors).length > 0) return { ok: false, errors }
  return {
    ok: true,
    value: {
      title,
      instance: d.instance,
      size,
      startsAt,
      durationMinutes,
      leader: d.leader.trim() || null,
      description: d.description.trim() || null,
    },
  }
}

/**
 * Fields of `next` that differ from `opened` (the values the edit form opened with): an edit
 * sends only those, so it never puts back a field another officer changed meanwhile.
 */
export function changedFields(opened: RaidFields, next: RaidFields): Partial<RaidFields> {
  const patch: Partial<RaidFields> = {}
  const compare = <K extends keyof RaidFields>(key: K) => {
    if (next[key] !== opened[key]) patch[key] = next[key]
  }
  for (const key of Object.keys(next) as (keyof RaidFields)[]) compare(key)
  return patch
}
