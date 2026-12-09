// Sign-up helpers for the raid page: roster columns, closed state, attendance defaults,
// character name checks and readable sign-up errors. Pure functions, tested in
// tests/client/raids-roster.test.ts.

import { roleOf } from '../../../shared/game/specs.ts'
import {
  PRESENT_STATUSES,
  ROLES,
  type Character,
  type Raid,
  type Role,
  type Signup,
  type SignupStatus,
} from '../../../shared/types.ts'

export type ClosedReason = 'cancelled' | 'done' | 'locked' | 'past'

/**
 * Sign-ups close this long after the start, as on the server and the Discord buttons
 * (UPCOMING_GRACE_MS in src/server/repo.ts).
 */
export const SIGNUP_GRACE_MS = 12 * 60 * 60 * 1000

/** Why members can no longer change their sign-up, or null when sign-ups are open. */
export function closedReason(
  raid: Pick<Raid, 'status' | 'signupsLocked' | 'startsAt'>,
  now: Date = new Date(),
): ClosedReason | null {
  if (raid.status === 'cancelled') return 'cancelled'
  if (raid.status === 'done') return 'done'
  if (raid.signupsLocked) return 'locked'
  return now.getTime() - Date.parse(raid.startsAt) > SIGNUP_GRACE_MS ? 'past' : null
}

export const CLOSED_TEXT: Record<ClosedReason, string> = {
  cancelled: 'Raid annulé : les inscriptions sont fermées.',
  done: 'Raid terminé : les inscriptions sont fermées.',
  locked: 'Les officiers ont fermé les inscriptions.',
  past: 'Ce raid est passé : les inscriptions sont closes.',
}

export function isPresentStatus(status: SignupStatus): boolean {
  return PRESENT_STATUSES.includes(status)
}

export type CommentedStatus = Exclude<SignupStatus, 'confirmed'>

/** Statuses that come with a short explanation (late until when, maybe why...). */
export function takesComment(status: SignupStatus | null): status is CommentedStatus {
  return status != null && status !== 'confirmed'
}

export interface Roster {
  /** Confirmed and late players, by the role of the spec they play in this raid. */
  byRole: Record<Role, Signup[]>
  present: number
  tentative: Signup[]
  bench: Signup[]
  absent: Signup[]
}

/** Splits sign-ups into the roster sections, keeping the server's order inside each. */
export function buildRoster(signups: readonly Signup[]): Roster {
  const byRole = Object.fromEntries(ROLES.map((r) => [r, [] as Signup[]])) as Record<Role, Signup[]>
  const roster: Roster = { byRole, present: 0, tentative: [], bench: [], absent: [] }
  for (const su of signups) {
    switch (su.status) {
      case 'confirmed':
      case 'late':
        byRole[roleOf(su.spec)].push(su)
        roster.present += 1
        break
      case 'tentative':
        roster.tentative.push(su)
        break
      case 'bench':
        roster.bench.push(su)
        break
      case 'absent':
        roster.absent.push(su)
        break
    }
  }
  return roster
}

/** How a role count compares with the instance's guideline (tanks and healers only). */
export function targetState(count: number, target: readonly [number, number] | undefined): 'low' | 'ok' | 'high' | null {
  if (!target) return null
  if (count < target[0]) return 'low'
  return count > target[1] ? 'high' : 'ok'
}

/** Attendance shown in the report form: what was saved, else "was planned to come". */
export function defaultAttended(su: Pick<Signup, 'status' | 'attended'>): boolean {
  return su.attended ?? isPresentStatus(su.status)
}

/** Note shown when signing up removed the same Discord user's other character from the raid. */
export function replacedNotice(replaced: readonly Pick<Signup, 'character'>[]): string | null {
  if (replaced.length === 0) return null
  const names = replaced.map((r) => r.character.name).join(', ')
  return `${names} ne compte plus pour ce raid : un seul perso par compte Discord.`
}

/** "Esteban Delsol", or the first name alone when the surname is unknown. */
export function fullName(c: Pick<Character, 'name' | 'surname'>): string {
  return c.surname ? `${c.name} ${c.surname}` : c.name
}

/**
 * Name sent as `actingAs` (audit log only). The server refuses more than 40 characters, while
 * a valid name and surname can reach 49: cut it rather than fail the sign-up.
 */
export function actingAsName(c: Pick<Character, 'name' | 'surname'>): string {
  return fullName(c).slice(0, 40)
}

/**
 * Identity of the stored answer the "Ton inscription" form starts from. Group moves and
 * attendance also touch the sign-up (updatedAt) but leave this unchanged, so they never wipe
 * what the player is choosing or typing; a new status, spec or comment, or a class change, does.
 */
export function answerKey(
  character: Pick<Character, 'id' | 'class'>,
  signup: Pick<Signup, 'id' | 'status' | 'spec' | 'comment'> | null,
): string {
  return JSON.stringify([character.id, character.class, signup?.id ?? null, signup?.status ?? null, signup?.spec ?? null, signup?.comment ?? null])
}

const NAME_RE = /^\p{L}{2,24}$/u

function capitalize(s: string): string {
  const lower = s.toLocaleLowerCase('fr-FR')
  return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1)
}

export type NameCheck =
  | { ok: true; name: string; surname: string | null }
  | { ok: false; field: 'name' | 'surname'; message: string }

/**
 * Checks the "Prénom" and "Nom de famille" fields the way the server does: letters only
 * (accents allowed), 2 to 24 each. A full name typed in the first field ("Esteban Delsol")
 * is split when the second one is empty.
 */
export function checkCharacterName(first: string, last: string): NameCheck {
  let name = first.normalize('NFC').trim()
  let surname = last.normalize('NFC').trim()
  if (!surname) {
    const parts = name.split(/[\s\-_.]+/).filter(Boolean)
    if (parts.length === 2) [name, surname] = parts as [string, string]
  }
  if (!name) return { ok: false, field: 'name', message: 'Indique le prénom de ton perso.' }
  if (!NAME_RE.test(name)) return { ok: false, field: 'name', message: 'Un seul mot, lettres uniquement (2 à 24).' }
  if (surname && !NAME_RE.test(surname))
    return { ok: false, field: 'surname', message: 'Un seul mot, lettres uniquement (2 à 24).' }
  return { ok: true, name: capitalize(name), surname: surname ? capitalize(surname) : null }
}

export interface ErrorExplanation {
  message: string
  /** What to do about it, when we can tell. */
  hint: string | null
  /** The raid changed meanwhile (closed or deleted): the page should refresh it. */
  refresh: boolean
}

function httpStatus(err: unknown): number | null {
  if (typeof err === 'object' && err !== null && 'status' in err && typeof err.status === 'number') return err.status
  return null
}

/**
 * Turns a sign-up error from the API into a message plus a hint. The server only sends a
 * code ("invalid", "conflict") and a French message, so the hints key on that message.
 */
export function explainSignupError(err: unknown): ErrorExplanation {
  const message = err instanceof Error ? err.message : String(err)
  const status = httpStatus(err)
  if (/autre classe/i.test(message))
    return {
      message,
      hint: 'Si c’est bien ton perso, clique sur « Changer » et choisis-le dans la liste. Sinon, vérifie la classe ou ajoute ton nom de famille.',
      refresh: false,
    }
  if (/existe déjà/i.test(message))
    return { message, hint: 'Clique sur « Changer » et choisis-le dans la liste plutôt que de le recréer.', refresh: false }
  if (/nom .*invalide/i.test(message))
    return { message, hint: 'Un prénom et un nom de famille, en lettres uniquement (accents permis).', refresh: false }
  if (/archivé/i.test(message)) return { message, hint: 'Demande à un officier de le réactiver dans le roster.', refresh: false }
  if (status === 409 && /(fermées|annulé|terminé|passé)/i.test(message))
    return { message, hint: 'Un officier peut encore t’ajouter : fais-lui signe sur Discord.', refresh: true }
  if (status === 404 && /raid/i.test(message))
    return { message, hint: 'Il a sans doute été supprimé entre-temps : repars de la liste des raids.', refresh: true }
  if (status === 404 && /personnage/i.test(message))
    return { message, hint: 'Ce perso n’est plus dans le roster : clique sur « Ce n’est pas toi ? » et choisis le bon.', refresh: false }
  return { message, hint: null, refresh: false }
}

/** Link to a Discord message, when the guild, channel and message are all known. */
export function discordMessageUrl(
  guildId: string | null | undefined,
  channelId: string | null | undefined,
  messageId: string | null | undefined,
): string | null {
  return guildId && channelId && messageId ? `https://discord.com/channels/${guildId}/${channelId}/${messageId}` : null
}

/** Error text for the logs link field (same rule as the server), null when fine or empty. */
export function logUrlError(value: string): string | null {
  const v = value.trim()
  if (!v) return null
  return /^https:\/\/\S+$/i.test(v) ? null : 'Le lien doit commencer par https:// (sans espace).'
}

/** The Bilan fields besides attendance, as the raid stores them. */
export type ReportFields = Pick<Raid, 'logUrl' | 'report' | 'bossesKilled'>

/** What the Bilan form holds: the two text fields as typed, the ticked bosses. */
export interface ReportFormValues {
  logUrl: string
  report: string
  killed: ReadonlySet<string>
}

function optionalText(value: string | null): string | null {
  return value?.trim() || null
}

/**
 * Bilan fields the officer changed since `seed` (what the form opened with), ready for the
 * close request. The others are left out, so saving never puts back a value another officer
 * changed meanwhile. `bossOrder`: the instance's boss keys, the only ones the form can tick.
 */
export function reportChanges(seed: ReportFields, form: ReportFormValues, bossOrder: readonly string[]): Partial<ReportFields> {
  const changes: Partial<ReportFields> = {}
  const logUrl = optionalText(form.logUrl)
  if (logUrl !== optionalText(seed.logUrl)) changes.logUrl = logUrl
  const report = optionalText(form.report)
  if (report !== optionalText(seed.report)) changes.report = report
  const before = bossOrder.filter((key) => seed.bossesKilled.includes(key))
  const after = bossOrder.filter((key) => form.killed.has(key))
  if (after.length !== before.length || after.some((key, i) => key !== before[i])) changes.bossesKilled = after
  return changes
}
