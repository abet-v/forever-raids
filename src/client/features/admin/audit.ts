// Turns raw audit rows (actor "web:Jaina", action "signup.update", details JSON) into French
// sentences for the officers' journal. Pure functions, tested in tests/client/roster-admin.test.ts.

import { SPECS } from '../../../shared/game/specs.ts'
import { STATUS_LABELS } from '../../../shared/labels.ts'
import { elides } from '../../../shared/text.ts'
import { SIGNUP_STATUSES, type AuditEntry, type SignupStatus } from '../../../shared/types.ts'
import { pluralize } from '../../lib/format.ts'
import { GEAR_SOURCE_LABELS } from '../character/gear.ts'

/** Own-property lookup: an action or field named "constructor" must not hit Object.prototype. */
function own<V>(map: Readonly<Record<string, V>>, key: string): V | undefined {
  return Object.hasOwn(map, key) ? map[key] : undefined
}

// ---------------------------------------------------------------------------
// Actors

/** armory: the periodic Battle.net refresh ("armory:auto", src/server/gear/refresh.ts). */
export type ActorKind = 'officer' | 'web' | 'discord' | 'armory' | 'system' | 'other'

export interface ActorView {
  kind: ActorKind
  /** Name the browser user gave ("web:Jaina"), when any. */
  name: string | null
  /** Discord user id for "discord:<id>". */
  discordId: string | null
  raw: string
}

export function parseActor(actor: string): ActorView {
  const raw = actor.trim()
  const sep = raw.indexOf(':')
  const head = sep >= 0 ? raw.slice(0, sep) : raw
  const tail = sep >= 0 ? raw.slice(sep + 1).trim() || null : null
  switch (head) {
    case 'officer':
    case 'web':
      return { kind: head, name: tail, discordId: null, raw }
    case 'discord':
      return { kind: 'discord', name: null, discordId: tail, raw }
    case 'armory':
      return { kind: 'armory', name: null, discordId: null, raw }
    case 'system':
      return { kind: 'system', name: null, discordId: null, raw }
    default:
      return { kind: 'other', name: raw || null, discordId: null, raw }
  }
}

/** Who did it, in words. `discordName` is the resolved name of a Discord actor, when known. */
export function actorLabel(actor: ActorView, discordName?: string | null): string {
  switch (actor.kind) {
    case 'officer':
      return actor.name ? `${actor.name} (officier)` : 'Un officier'
    case 'web':
      return actor.name ?? 'Quelqu’un sur le site'
    case 'discord':
      return discordName ? `${discordName} (Discord)` : 'Quelqu’un sur Discord'
    case 'armory':
      return 'L’actualisation automatique'
    case 'system':
      return 'Le site'
    case 'other':
      return actor.raw || 'Inconnu'
  }
}

// ---------------------------------------------------------------------------
// Actions

/** Verb of each action, written for a member acting on their own sign-up or character. */
export const ACTION_LABELS: Record<string, string> = {
  'character.create': 'a créé le perso',
  'character.update': 'a modifié le perso',
  'character.link': 'a lié son compte Discord à',
  'character.unlink': 'a délié Discord de',
  'character.delete': 'a supprimé le perso',
  'character.gear': 'a mis à jour le stuff de',
  // The armory no longer shows the profile (hidden, or data older than 30 days).
  'character.gear_cleared': 'a effacé le stuff de',
  'raid.create': 'a créé le raid',
  'raid.update': 'a modifié le raid',
  'raid.delete': 'a supprimé le raid',
  'raid.close': 'a clôturé le raid',
  'raid.groups': 'a placé les groupes',
  'raid.attendance': 'a noté la présence',
  'raid.announce': 'a annoncé sur Discord le raid',
  'signup.create': 's’est inscrit',
  'signup.update': 'a changé son inscription',
  'signup.delete': 'a retiré son inscription',
  'settings.update': 'a modifié les réglages',
  // "Vérifier sur l’armurerie" in Réglages found another guild (details: its name, or none).
  'settings.armory_guild': 'a vérifié la guilde sur l’armurerie',
  // Loot: the add-on's code (/butin export) and officers' corrections. "de" elides before the raid.
  'loot.import': 'a importé le butin de',
  'loot.session_delete': 'a retiré un import du butin de',
  'loot.add': 'a ajouté un objet au butin de',
  'loot.update': 'a corrigé le butin de',
  'loot.delete': 'a retiré un objet du butin de',
  // Strat tab: who does what on each boss of a raid (details: the boss), and the notes of an
  // instance, shared by all its raids (details: "Profondeurs · Améthrax").
  'strat.assign': 'a modifié les assignations de',
  'strat.reset': 'a annulé les assignations d’un boss de',
  // Journal entries from before the lines carried over by themselves (2026-12-16).
  'strat.copy': 'a repris des assignations d’un autre raid pour',
  'strat.notes': 'a modifié les notes de strat',
  // Availability page: a player's answer for a raid week (details: the week's Wednesday), their
  // usual rhythm. Only a first answer and changes made by someone else are logged.
  'availability.answer': 'a donné les dispos de',
  'availability.delete': 'a retiré les dispos de',
  'preferences.save': 'a noté les préférences de raid de',
  'preferences.delete': 'a effacé les préférences de raid de',
}

/** Officers usually act on someone else's sign-up. */
const OFFICER_ACTION_LABELS: Record<string, string> = {
  'signup.create': 'a inscrit',
  'signup.update': 'a modifié l’inscription de',
  'signup.delete': 'a retiré l’inscription de',
}

/** `self`: the actor is the character of the entry (an officer signing up their own character). */
export function actionLabel(action: string, actorKind: ActorKind = 'web', self = false): string {
  const officerLabel = actorKind === 'officer' && !self ? own(OFFICER_ACTION_LABELS, action) : undefined
  return officerLabel ?? own(ACTION_LABELS, action) ?? `a fait « ${action} »`
}

// ---------------------------------------------------------------------------
// Details

/** French names of the fields listed by update actions (character, raid, settings). */
export const FIELD_LABELS: Record<string, string> = {
  name: 'prénom',
  surname: 'nom',
  class: 'classe',
  spec: 'spé',
  offspec: 'offspec',
  note: 'note',
  archived: 'archivage',
  discordUserId: 'lien Discord',
  title: 'titre',
  instance: 'instance',
  size: 'taille',
  startsAt: 'date',
  durationMinutes: 'durée',
  description: 'description',
  leader: 'raid lead',
  status: 'statut',
  signupsLocked: 'verrouillage des inscriptions',
  logUrl: 'logs',
  report: 'compte rendu',
  bossesKilled: 'boss tués',
  guildName: 'nom de guilde',
  discordChannelId: 'salon Discord',
  reminderMinutes: 'rappel',
  discordEvents: 'événements Discord',
  announceRoleId: 'rôle mentionné',
}

const weekStartFmt = new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'short', timeZone: 'UTC' })

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown
  } catch {
    return undefined
  }
}

function isStatus(v: unknown): v is SignupStatus {
  return typeof v === 'string' && (SIGNUP_STATUSES as readonly string[]).includes(v)
}

function fieldList(keys: readonly unknown[]): string {
  return keys.map((k) => own(FIELD_LABELS, String(k)) ?? String(k)).join(', ')
}

/** Sign-up patch {"status":"absent","groupNo":2} → "Absent · groupe 2". */
function signupPatchText(patch: Record<string, unknown>): string {
  const parts: string[] = []
  if (isStatus(patch.status)) parts.push(STATUS_LABELS[patch.status])
  if (typeof patch.spec === 'string') parts.push(`spé ${SPECS[patch.spec]?.nameFr ?? patch.spec}`)
  if ('groupNo' in patch) parts.push(typeof patch.groupNo === 'number' ? `groupe ${patch.groupNo}` : 'hors groupe')
  if ('attended' in patch)
    parts.push(patch.attended === true ? 'présent au raid' : patch.attended === false ? 'absent au raid' : 'présence effacée')
  if ('comment' in patch) parts.push(patch.comment ? 'commentaire' : 'commentaire retiré')
  return parts.join(' · ')
}

/** Readable details of an entry, or null when there is nothing worth showing. */
export function auditDetail(entry: Pick<AuditEntry, 'action' | 'details'>): string | null {
  const details = entry.details?.trim()
  if (!details) return null
  switch (entry.action) {
    case 'character.create':
    case 'character.delete':
    case 'raid.create':
    case 'raid.delete':
      // The details only repeat the name of the target (see auditFallbackName).
      return null
    case 'character.update':
    case 'raid.update':
    case 'settings.update': {
      const keys = parseJson(details)
      return Array.isArray(keys) ? fieldList(keys) || null : details
    }
    case 'signup.create':
    case 'signup.update': {
      const json = details.startsWith('{') ? parseJson(details) : undefined
      if (json && typeof json === 'object' && !Array.isArray(json)) return signupPatchText(json as Record<string, unknown>) || null
      // "confirmed" or "confirmed (remplace Alpha)"
      const m = /^(\w+)(.*)$/s.exec(details)
      if (m && isStatus(m[1])) return `${STATUS_LABELS[m[1]]}${m[2] ?? ''}`
      return details
    }
    case 'raid.groups':
    case 'raid.attendance': {
      // "12 places", "18 joueurs": the server always writes the plural.
      const n = /^(\d+)\b/.exec(details)?.[1]
      if (n == null) return details
      return entry.action === 'raid.groups' ? pluralize(Number(n), 'place', 'places') : pluralize(Number(n), 'joueur', 'joueurs')
    }
    case 'availability.answer':
    case 'availability.delete':
      // "2026-12-23" → "semaine du 23 déc."
      return /^\d{4}-\d{2}-\d{2}$/.test(details) ? `semaine du ${weekStartFmt.format(Date.parse(`${details}T00:00:00Z`))}` : details
    case 'character.gear': {
      // "addon (17 objets)", plural whatever the count. An automatic refresh that drops the
      // armory data writes "armory (0 objets)".
      const m = /^(\w+)\s*\((\d+) objets?\)$/.exec(details)
      const source = m ? own(GEAR_SOURCE_LABELS, m[1]!) : undefined
      if (!m || !source) return details
      const count = Number(m[2])
      return `${source}, ${count === 0 ? 'aucun objet' : pluralize(count, 'objet', 'objets')}`
    }
    default:
      return details.length > 160 ? `${details.slice(0, 157)}…` : details
  }
}

/**
 * Name of a deleted character or raid, read from the details of the entry that deleted or
 * created it. Used when the id no longer resolves.
 */
export function auditFallbackName(entry: Pick<AuditEntry, 'action' | 'details'>): string | null {
  const named = ['character.create', 'character.delete', 'raid.create', 'raid.delete']
  return named.includes(entry.action) && entry.details?.trim() ? entry.details.trim() : null
}

// ---------------------------------------------------------------------------
// Sentence layout

export interface AuditLayout {
  /** object: right after the verb ("a inscrit Jaina"). with: after the raid ("avec Jaina"). hidden: the actor is the character. */
  character: 'object' | 'with' | 'hidden'
  /** Word before the raid ("s’est inscrit à MC"), empty when the raid follows the verb directly. */
  raidPrefix: string
}

/** Where the character and raid go in the sentence of an entry. */
export function auditLayout(action: string, actorKind: ActorKind, actorIsCharacter: boolean): AuditLayout {
  if (action.startsWith('signup.')) {
    if (actorIsCharacter) return { character: 'hidden', raidPrefix: 'à' }
    return { character: actorKind === 'officer' ? 'object' : 'with', raidPrefix: 'à' }
  }
  if (action === 'raid.groups') return { character: 'object', raidPrefix: 'de' }
  if (action === 'raid.attendance') return { character: 'object', raidPrefix: 'à' }
  return { character: 'object', raidPrefix: '' }
}

/** What the journal shows for the character or the raid of an entry. */
export interface AuditTarget {
  /** Its name, else the name the entry kept (auditFallbackName), else GONE_TEXT. */
  name: string
  /** Gone without a name: GONE_TEXT stands in for it. */
  unnamed: boolean
}

/** Stands in for a character or raid that no longer exists and left no name behind. */
export const GONE_TEXT = { character: 'un perso supprimé', raid: 'un raid supprimé' } as const

/** Plain words, or the place of the entry's character or raid (rendered as links). */
export type SentencePart = { text: string } | { target: 'character' | 'raid' }

/**
 * The sentence after the actor's name, e.g. "a modifié l’inscription d’" [character] " à " [raid]:
 * targets placed by auditLayout, "de" elided before a vowel, and a target gone without a name
 * replaces the verb's own noun ("a modifié un raid supprimé", not "a modifié le raid un raid
 * supprimé").
 */
export function auditSentence(
  action: string,
  actorKind: ActorKind,
  self: boolean,
  character: AuditTarget | null,
  raid: AuditTarget | null,
): SentencePart[] {
  const layout = auditLayout(action, actorKind, self)
  const object = layout.character === 'object' ? character : null
  let verb = actionLabel(action, actorKind, self)
  const afterVerb = object ?? (layout.raidPrefix ? null : raid)
  if (afterVerb?.unnamed) verb = verb.replace(/ (?:le raid|le perso)$/, '')

  type Token = string | { target: 'character' | 'raid'; name: string }
  const tokens: Token[] = [verb]
  if (object) tokens.push({ target: 'character', name: object.name })
  if (raid) {
    if (layout.raidPrefix) tokens.push(layout.raidPrefix)
    tokens.push({ target: 'raid', name: raid.name })
  }
  if (character && layout.character === 'with') tokens.push('avec', { target: 'character', name: character.name })

  const parts: SentencePart[] = []
  let text = ''
  tokens.forEach((token, i) => {
    if (typeof token === 'string') {
      text += i === 0 ? token : ` ${token}`
      return
    }
    // "le stuff de" + "Orwen" → "le stuff d’Orwen"
    text = / de$/.test(` ${text}`) && elides(token.name) ? `${text.slice(0, -2)}d’` : `${text} `
    parts.push({ text }, { target: token.target })
    text = ''
  })
  if (text) parts.push({ text })
  return parts
}

function fold(s: string): string {
  return s.normalize('NFD').replace(/\p{M}+/gu, '').toLocaleLowerCase('fr-FR').trim()
}

/**
 * True when the actor is the character itself: same name typed on the site (by a member, or by
 * an officer signing up their own character), or same Discord account.
 */
export function actorIsCharacter(
  actor: ActorView,
  character: { name: string; surname: string | null; discordUserId: string | null } | null | undefined,
): boolean {
  if (!character) return false
  if (actor.kind === 'discord') return !!actor.discordId && actor.discordId === character.discordUserId
  if ((actor.kind !== 'web' && actor.kind !== 'officer') || !actor.name) return false
  const name = fold(actor.name)
  return name === fold(character.name) || name === fold(`${character.name} ${character.surname ?? ''}`)
}
