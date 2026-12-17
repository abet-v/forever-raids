// Data access and domain rules. Both the HTTP routes and the Discord bot go through this
// class, so every invariant (spec belongs to class, one character per Discord user per
// raid, closed sign-ups...) lives here.

import type { SQLInputValue } from 'node:sqlite'
import { transaction, type Db } from './db.ts'
import { ConflictError, NotFoundError, ValidationError } from './errors.ts'
import { nameKey, normalizeName } from './names.ts'
import { isClassKey } from '../shared/game/classes.ts'
import { isRaidKey, groupCount, RAIDS } from '../shared/game/raids.ts'
import { isSpecKey, roleOf, specBelongsTo } from '../shared/game/specs.ts'
import {
  PRESENT_STATUSES,
  RAID_STATUSES,
  ROLES,
  SIGNUP_STATUSES,
  type ArmoryGuild,
  type ArmoryGuildStatus,
  type AttendanceStats,
  type AuditEntry,
  type Character,
  type CharacterDetail,
  type CharacterListItem,
  type CharacterRaidEntry,
  type ClassKey,
  type GearSnapshot,
  type GearSource,
  type Raid,
  type RaidDetail,
  type RaidStatus,
  type RaidSummary,
  type RoleCounts,
  type Settings,
  type Signup,
  type SignupSource,
  type SignupStatus,
  type SpecKey,
  type StatusCounts,
} from '../shared/types.ts'

type Row = Record<string, SQLInputValue>
type Params = Record<string, SQLInputValue>

/** A raid stays in "upcoming" this long after its start time (it may still be running). */
export const UPCOMING_GRACE_MS = 12 * 60 * 60 * 1000

export interface CharacterInput {
  name: string
  surname?: string | null
  class: ClassKey
  spec: SpecKey
  offspec?: SpecKey | null
  race?: string | null
  level?: number | null
  discordUserId?: string | null
  discordName?: string | null
  note?: string | null
}

export interface CharacterPatch {
  name?: string
  surname?: string | null
  class?: ClassKey
  spec?: SpecKey
  offspec?: SpecKey | null
  race?: string | null
  level?: number | null
  discordUserId?: string | null
  discordName?: string | null
  note?: string | null
  archived?: boolean
}

export interface RaidInput {
  title: string
  instance: string
  size?: number
  startsAt: string
  durationMinutes?: number | null
  description?: string | null
  leader?: string | null
}

export interface RaidPatch {
  title?: string
  instance?: string
  size?: number
  startsAt?: string
  durationMinutes?: number | null
  description?: string | null
  leader?: string | null
  status?: RaidStatus
  signupsLocked?: boolean
  logUrl?: string | null
  report?: string | null
  bossesKilled?: string[]
}

export interface SignupInput {
  raidId: number
  characterId: number
  status: SignupStatus
  /** Defaults to the current sign-up's spec, then to the character's spec. */
  spec?: SpecKey
  /** undefined keeps the current comment. */
  comment?: string | null
  source: SignupSource
  /** Officers may sign people up to closed raids. */
  force?: boolean
}

export interface SignupPatch {
  status?: SignupStatus
  spec?: SpecKey
  comment?: string | null
  groupNo?: number | null
  groupPos?: number | null
  attended?: boolean | null
}

export interface GroupAssignment {
  signupId: number
  groupNo: number | null
  groupPos: number | null
}

export interface UpsertSignupResult {
  signup: Signup
  /** Sign-ups of the same Discord user's other characters that were removed from this raid. */
  replaced: Signup[]
  created: boolean
}

export interface CachedItem {
  itemId: number
  locale: string
  name: string | null
  quality: number | null
  icon: string | null
  itemLevel: number | null
  tooltip: string | null
  fetchedAt: string
}

const CHARACTER_COLUMNS = [
  'id',
  'name',
  'surname',
  'class',
  'spec',
  'offspec',
  'race',
  'level',
  'discord_user_id',
  'discord_name',
  'note',
  'ilvl',
  'gear_source',
  'gear_updated_at',
  'archived',
  'created_at',
  'updated_at',
]

/** "c.id AS c_id, c.name AS c_name, ..." for joins. */
const CHARACTER_JOIN_COLUMNS = CHARACTER_COLUMNS.map((c) => `c.${c} AS c_${c}`).join(', ')

const nowIso = (): string => new Date().toISOString()

function n(v: unknown): number | null {
  return v == null ? null : Number(v)
}
function s(v: unknown): string | null {
  return v == null ? null : String(v)
}
function b(v: unknown): boolean | null {
  return v == null ? null : Number(v) === 1
}
const ARMORY_GUILD_STATUSES: readonly ArmoryGuildStatus[] = ['found', 'not_found', 'failed', 'pending']

/** Stored armory guild (JSON), null when absent or unreadable. */
function parseArmoryGuild(raw: string | null): ArmoryGuild | null {
  if (!raw) return null
  try {
    const v = JSON.parse(raw) as Partial<ArmoryGuild> | null
    if (!v || typeof v.name !== 'string' || typeof v.slug !== 'string' || typeof v.memberCount !== 'number') return null
    return { name: v.name, slug: v.slug, memberCount: v.memberCount }
  } catch {
    return null
  }
}

function cleanText(v: string | null | undefined, max: number): string | null {
  if (v == null) return null
  const t = v.trim()
  if (!t) return null
  return t.length > max ? t.slice(0, max) : t
}

function mapCharacter(r: Row, prefix = ''): Character {
  const g = (k: string) => r[prefix + k]
  return {
    id: Number(g('id')),
    name: String(g('name')),
    surname: s(g('surname')),
    class: String(g('class')) as ClassKey,
    spec: String(g('spec')),
    offspec: s(g('offspec')),
    race: s(g('race')),
    level: n(g('level')),
    discordUserId: s(g('discord_user_id')),
    discordName: s(g('discord_name')),
    note: s(g('note')),
    ilvl: n(g('ilvl')),
    gearSource: s(g('gear_source')) as GearSource | null,
    gearUpdatedAt: s(g('gear_updated_at')),
    archived: Number(g('archived')) === 1,
    createdAt: String(g('created_at')),
    updatedAt: String(g('updated_at')),
  }
}

function mapRaid(r: Row): Raid {
  let bosses: string[] = []
  try {
    const parsed: unknown = JSON.parse(String(r.bosses_killed ?? '[]'))
    if (Array.isArray(parsed)) bosses = parsed.filter((x): x is string => typeof x === 'string')
  } catch {
    bosses = []
  }
  return {
    id: Number(r.id),
    title: String(r.title),
    instance: String(r.instance),
    size: Number(r.size),
    startsAt: String(r.starts_at),
    durationMinutes: n(r.duration_minutes),
    description: s(r.description),
    leader: s(r.leader),
    status: String(r.status) as RaidStatus,
    signupsLocked: Number(r.signups_locked) === 1,
    discordChannelId: s(r.discord_channel_id),
    discordMessageId: s(r.discord_message_id),
    discordEventId: s(r.discord_event_id),
    logUrl: s(r.log_url),
    report: s(r.report),
    bossesKilled: bosses,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  }
}

function mapSignup(r: Row): Signup {
  return {
    id: Number(r.id),
    raidId: Number(r.raid_id),
    characterId: Number(r.character_id),
    status: String(r.status) as SignupStatus,
    spec: String(r.spec),
    comment: s(r.comment),
    groupNo: n(r.group_no),
    groupPos: n(r.group_pos),
    attended: b(r.attended),
    source: String(r.source) as SignupSource,
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
    character: mapCharacter(r, 'c_'),
  }
}

export function emptyStatusCounts(): StatusCounts {
  return Object.fromEntries(SIGNUP_STATUSES.map((k) => [k, 0])) as StatusCounts
}

export function emptyRoleCounts(): RoleCounts {
  return Object.fromEntries(ROLES.map((k) => [k, 0])) as RoleCounts
}

/** Sort key: present first, then role, then class, then name. */
const STATUS_ORDER: Record<SignupStatus, number> = { confirmed: 0, late: 1, tentative: 2, bench: 3, absent: 4 }
const ROLE_ORDER = { tank: 0, healer: 1, melee: 2, ranged: 3 } as const

export function compareSignups(a: Signup, b: Signup): number {
  return (
    STATUS_ORDER[a.status] - STATUS_ORDER[b.status] ||
    ROLE_ORDER[roleOf(a.spec)] - ROLE_ORDER[roleOf(b.spec)] ||
    a.character.class.localeCompare(b.character.class) ||
    a.character.name.localeCompare(b.character.name, 'fr')
  )
}

/** Keys of a patch that carry a value (undefined means "not sent"), for the journal. */
function sentKeys(patch: object): string[] {
  return Object.entries(patch)
    .filter(([, v]) => v !== undefined)
    .map(([k]) => k)
}

function validIso(v: string): string {
  const d = new Date(v)
  if (Number.isNaN(d.getTime())) throw new ValidationError('Date invalide')
  return d.toISOString()
}

export interface RepoOptions {
  defaultGuildName: string
}

export class Repo {
  readonly db: Db
  private readonly options: RepoOptions

  constructor(db: Db, options: RepoOptions) {
    this.db = db
    this.options = options
  }

  // -------------------------------------------------------------------------
  // helpers

  private get(sql: string, params: Params = {}): Row | undefined {
    return this.db.prepare(sql).get(params) as Row | undefined
  }

  private all(sql: string, params: Params = {}): Row[] {
    return this.db.prepare(sql).all(params) as Row[]
  }

  private run(sql: string, params: Params = {}) {
    return this.db.prepare(sql).run(params)
  }

  tx<T>(fn: () => T): T {
    return transaction(this.db, fn)
  }

  // -------------------------------------------------------------------------
  // settings

  getSetting(key: string): string | null {
    const row = this.get('SELECT value FROM settings WHERE key = $key', { key })
    return row ? String(row.value) : null
  }

  setSetting(key: string, value: string | null): void {
    if (value == null) this.run('DELETE FROM settings WHERE key = $key', { key })
    else
      this.run(
        'INSERT INTO settings (key, value) VALUES ($key, $value) ON CONFLICT (key) DO UPDATE SET value = excluded.value',
        { key, value },
      )
  }

  getSettings(): Settings {
    const reminder = Number(this.getSetting('reminderMinutes') ?? '0')
    return {
      guildName: this.getSetting('guildName') ?? this.options.defaultGuildName,
      discordGuildId: this.getSetting('discordGuildId'),
      discordChannelId: this.getSetting('discordChannelId'),
      reminderMinutes: Number.isFinite(reminder) && reminder > 0 ? Math.round(reminder) : 0,
      discordEvents: this.getSetting('discordEvents') === '1',
      announceRoleId: this.getSetting('announceRoleId'),
      armoryGuild: parseArmoryGuild(this.getSetting('armoryGuild')),
      armoryGuildStatus: ARMORY_GUILD_STATUSES.find((s) => s === this.getSetting('armoryGuildStatus')) ?? null,
      armoryGuildError: this.getSetting('armoryGuildError'),
    }
  }

  updateSettings(patch: Partial<Settings>): Settings {
    this.tx(() => {
      if (patch.guildName !== undefined) {
        const name = cleanText(patch.guildName, 60)
        if (!name) throw new ValidationError('Nom de guilde vide')
        this.setSetting('guildName', name)
      }
      if (patch.discordGuildId !== undefined) this.setSetting('discordGuildId', patch.discordGuildId || null)
      if (patch.discordChannelId !== undefined) this.setSetting('discordChannelId', patch.discordChannelId || null)
      if (patch.reminderMinutes !== undefined) {
        const m = Math.round(Number(patch.reminderMinutes))
        if (!Number.isFinite(m) || m < 0 || m > 24 * 60) throw new ValidationError('Rappel invalide')
        this.setSetting('reminderMinutes', String(m))
      }
      if (patch.discordEvents !== undefined) this.setSetting('discordEvents', patch.discordEvents ? '1' : '0')
      if (patch.announceRoleId !== undefined) this.setSetting('announceRoleId', patch.announceRoleId || null)
      if (patch.armoryGuild !== undefined)
        this.setSetting('armoryGuild', patch.armoryGuild ? JSON.stringify(patch.armoryGuild) : null)
      if (patch.armoryGuildStatus !== undefined) this.setSetting('armoryGuildStatus', patch.armoryGuildStatus)
      if (patch.armoryGuildError !== undefined) this.setSetting('armoryGuildError', cleanText(patch.armoryGuildError, 300))
    })
    return this.getSettings()
  }

  // -------------------------------------------------------------------------
  // audit

  audit(actor: string, action: string, ref: { raidId?: number | null; characterId?: number | null; details?: string | null } = {}): void {
    this.run(
      'INSERT INTO audit_log (at, actor, action, raid_id, character_id, details) VALUES ($at, $actor, $action, $raid, $char, $details)',
      {
        at: nowIso(),
        actor,
        action,
        raid: ref.raidId ?? null,
        char: ref.characterId ?? null,
        details: ref.details ?? null,
      },
    )
  }

  listAudit(opts: { raidId?: number; limit?: number } = {}): AuditEntry[] {
    const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500)
    const rows =
      opts.raidId != null
        ? this.all('SELECT * FROM audit_log WHERE raid_id = $raid ORDER BY id DESC LIMIT $limit', { raid: opts.raidId, limit })
        : this.all('SELECT * FROM audit_log ORDER BY id DESC LIMIT $limit', { limit })
    return rows.map((r) => ({
      id: Number(r.id),
      at: String(r.at),
      actor: String(r.actor),
      action: String(r.action),
      raidId: n(r.raid_id),
      characterId: n(r.character_id),
      details: s(r.details),
    }))
  }

  // -------------------------------------------------------------------------
  // characters

  getCharacter(id: number): Character | null {
    const row = this.get(`SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters WHERE id = $id`, { id })
    return row ? mapCharacter(row) : null
  }

  requireCharacter(id: number): Character {
    const c = this.getCharacter(id)
    if (!c) throw new NotFoundError('Personnage introuvable')
    return c
  }

  /**
   * The character with exactly this first name and surname (or none), case aside: the one
   * createCharacter would refuse as a duplicate. No first-name fallback, unlike findCharacterByName.
   */
  findCharacterByExactName(name: string, surname: string | null): Character | null {
    const row = this.get(`SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters WHERE name_key = $key`, { key: nameKey(name, surname) })
    return row ? mapCharacter(row) : null
  }

  /** Exact match on name (+ surname when given), case-insensitive. */
  findCharacterByName(name: string, surname?: string | null): Character | null {
    const row = this.get(`SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters WHERE name_key = $key`, {
      key: nameKey(name, surname),
    })
    if (row) return mapCharacter(row)
    if (surname) return null
    // No surname given: accept a unique match on the first name alone.
    const rows = this.all(
      `SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters WHERE lower(name) = lower($name) AND archived = 0`,
      { name: name.trim() },
    )
    return rows.length === 1 ? mapCharacter(rows[0]!) : null
  }

  /**
   * Prefix search on first name or surname, for autocompletion. name_key is lower-cased in JS
   * ("prénom-nom"): SQLite's lower() only folds ASCII and would miss "Écarlate".
   */
  searchCharacters(query: string, limit = 25): Character[] {
    const q = query.normalize('NFC').trim().toLocaleLowerCase('fr-FR').replace(/[%_\\]/g, '')
    const rows = this.all(
      `SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters
       WHERE archived = 0 AND (name_key LIKE $p OR name_key LIKE $sp)
       ORDER BY name COLLATE NOCASE LIMIT $limit`,
      { p: `${q}%`, sp: `%-${q}%`, limit },
    )
    return rows.map((r) => mapCharacter(r))
  }

  /**
   * A surname-less roster character the player may be completing: same first name and class,
   * no surname, not archived, and the only one. Used when someone signs up with "Prénom Nom".
   */
  findSurnamelessMatch(name: string, cls: ClassKey): Character | null {
    const rows = this.all(
      `SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters
       WHERE name_key = $key AND surname IS NULL AND class = $class AND archived = 0`,
      { key: nameKey(name, null), class: cls },
    )
    return rows.length === 1 ? mapCharacter(rows[0]!) : null
  }

  /** Character of the Discord user's most recent sign-up (their usual pick), if any. */
  lastSignupCharacterId(discordUserId: string): number | null {
    const row = this.get(
      `SELECT s.character_id FROM signups s JOIN raids r ON r.id = s.raid_id JOIN characters c ON c.id = s.character_id
       WHERE c.discord_user_id = $id AND c.archived = 0 ORDER BY r.starts_at DESC, s.id DESC LIMIT 1`,
      { id: discordUserId },
    )
    return row ? Number(row.character_id) : null
  }

  findCharactersByDiscordUser(discordUserId: string): Character[] {
    return this.all(
      `SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters WHERE discord_user_id = $id AND archived = 0 ORDER BY updated_at DESC`,
      { id: discordUserId },
    ).map((r) => mapCharacter(r))
  }

  /** Every character, archived ones included, without attendance: cheap enough for each keystroke of a name search. */
  listAllCharacters(): Character[] {
    return this.all(`SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters ORDER BY name COLLATE NOCASE`).map((r) =>
      mapCharacter(r),
    )
  }

  listCharacters(opts: { includeArchived?: boolean } = {}): CharacterListItem[] {
    const rows = this.all(
      `SELECT ${CHARACTER_COLUMNS.join(', ')} FROM characters ${opts.includeArchived ? '' : 'WHERE archived = 0'}
       ORDER BY name COLLATE NOCASE`,
    )
    const stats = this.attendanceByCharacter()
    return rows.map((r) => {
      const c = mapCharacter(r)
      return { ...c, attendance: stats.get(c.id) ?? { eligible: 0, attended: 0, signedUp: 0, rate: null } }
    })
  }

  private attendanceByCharacter(characterId?: number): Map<number, AttendanceStats> {
    const rows = this.all(
      `SELECT c.id,
        (SELECT COUNT(*) FROM raids r WHERE r.status = 'done'
           AND (r.starts_at >= c.created_at
                OR EXISTS (SELECT 1 FROM signups s WHERE s.raid_id = r.id AND s.character_id = c.id))) AS eligible,
        (SELECT COUNT(*) FROM signups s JOIN raids r ON r.id = s.raid_id
           WHERE s.character_id = c.id AND r.status = 'done' AND s.attended = 1) AS attended,
        (SELECT COUNT(*) FROM signups s WHERE s.character_id = c.id AND s.status IN ('confirmed', 'late')) AS signed_up
       FROM characters c ${characterId != null ? 'WHERE c.id = $id' : ''}`,
      characterId != null ? { id: characterId } : {},
    )
    const map = new Map<number, AttendanceStats>()
    for (const r of rows) {
      const eligible = Number(r.eligible)
      const attended = Number(r.attended)
      map.set(Number(r.id), {
        eligible,
        attended,
        signedUp: Number(r.signed_up),
        rate: eligible > 0 ? attended / eligible : null,
      })
    }
    return map
  }

  getCharacterDetail(id: number): CharacterDetail | null {
    const row = this.get(`SELECT ${CHARACTER_COLUMNS.join(', ')}, gear_json FROM characters WHERE id = $id`, { id })
    if (!row) return null
    const character = mapCharacter(row)
    let gear: GearSnapshot | null = null
    if (row.gear_json != null) {
      try {
        gear = JSON.parse(String(row.gear_json)) as GearSnapshot
      } catch {
        gear = null
      }
    }
    const raids: CharacterRaidEntry[] = this.all(
      `SELECT r.id AS raid_id, r.title, r.instance, r.starts_at, r.status AS raid_status,
              s.status AS signup_status, s.spec, s.attended
       FROM signups s JOIN raids r ON r.id = s.raid_id
       WHERE s.character_id = $id ORDER BY r.starts_at DESC`,
      { id },
    ).map((r) => ({
      raidId: Number(r.raid_id),
      title: String(r.title),
      instance: String(r.instance),
      startsAt: String(r.starts_at),
      raidStatus: String(r.raid_status) as RaidStatus,
      signupStatus: String(r.signup_status) as SignupStatus,
      spec: String(r.spec),
      attended: b(r.attended),
    }))
    const attendance = this.attendanceByCharacter(id).get(id) ?? { eligible: 0, attended: 0, signedUp: 0, rate: null }
    return { ...character, gear, raids, attendance }
  }

  private validateCharacterFields(cls: ClassKey, spec: SpecKey, offspec: SpecKey | null | undefined): void {
    if (!isClassKey(cls)) throw new ValidationError('Classe inconnue')
    if (!isSpecKey(spec) || !specBelongsTo(spec, cls)) throw new ValidationError('Spécialisation invalide pour cette classe')
    if (offspec != null && (!isSpecKey(offspec) || !specBelongsTo(offspec, cls)))
      throw new ValidationError('Spécialisation secondaire invalide pour cette classe')
  }

  createCharacter(input: CharacterInput, actor = 'system'): Character {
    const name = normalizeName(input.name)
    if (!name) throw new ValidationError('Nom de personnage invalide (lettres uniquement, 2 à 24)')
    const surname = input.surname ? normalizeName(input.surname) : null
    if (input.surname && !surname) throw new ValidationError('Nom de famille invalide (lettres uniquement)')
    this.validateCharacterFields(input.class, input.spec, input.offspec)
    const key = nameKey(name, surname)
    if (this.get('SELECT 1 FROM characters WHERE name_key = $key', { key }))
      throw new ConflictError(`${name}${surname ? ' ' + surname : ''} existe déjà dans le roster`)
    const at = nowIso()
    const res = this.run(
      `INSERT INTO characters (name, surname, name_key, class, spec, offspec, race, level, discord_user_id, discord_name, note, created_at, updated_at)
       VALUES ($name, $surname, $key, $class, $spec, $offspec, $race, $level, $duid, $dname, $note, $at, $at)`,
      {
        name,
        surname,
        key,
        class: input.class,
        spec: input.spec,
        offspec: input.offspec ?? null,
        race: cleanText(input.race, 40),
        level: input.level ?? null,
        duid: input.discordUserId ?? null,
        dname: cleanText(input.discordName, 100),
        note: cleanText(input.note, 500),
        at,
      },
    )
    const id = Number(res.lastInsertRowid)
    this.audit(actor, 'character.create', { characterId: id, details: name })
    return this.requireCharacter(id)
  }

  updateCharacter(id: number, patch: CharacterPatch, actor = 'system'): Character {
    return this.tx(() => {
      const cur = this.requireCharacter(id)
      const name = patch.name !== undefined ? normalizeName(patch.name) : cur.name
      if (!name) throw new ValidationError('Nom de personnage invalide')
      let surname = cur.surname
      if (patch.surname !== undefined) {
        surname = patch.surname ? normalizeName(patch.surname) : null
        if (patch.surname && !surname) throw new ValidationError('Nom de famille invalide')
      }
      const cls = patch.class ?? cur.class
      // Changing class without a spec: fall back to a spec of the new class.
      let spec = patch.spec ?? cur.spec
      let offspec = patch.offspec !== undefined ? patch.offspec : cur.offspec
      if (patch.class && patch.class !== cur.class) {
        if (!patch.spec) throw new ValidationError('Choisis une spécialisation pour la nouvelle classe')
        if (patch.offspec === undefined) offspec = null
      }
      this.validateCharacterFields(cls, spec, offspec)
      const key = nameKey(name, surname)
      if (key !== nameKey(cur.name, cur.surname)) {
        const clash = this.get('SELECT id FROM characters WHERE name_key = $key AND id != $id', { key, id })
        if (clash) throw new ConflictError(`${name} existe déjà dans le roster`)
      }
      this.run(
        `UPDATE characters SET name = $name, surname = $surname, name_key = $key, class = $class, spec = $spec,
           offspec = $offspec, race = $race, level = $level, discord_user_id = $duid, discord_name = $dname,
           note = $note, archived = $archived, updated_at = $at WHERE id = $id`,
        {
          id,
          name,
          surname,
          key,
          class: cls,
          spec,
          offspec: offspec ?? null,
          race: patch.race !== undefined ? cleanText(patch.race, 40) : cur.race,
          level: patch.level !== undefined ? patch.level : cur.level,
          duid: patch.discordUserId !== undefined ? patch.discordUserId : cur.discordUserId,
          dname: patch.discordName !== undefined ? cleanText(patch.discordName, 100) : cur.discordName,
          note: patch.note !== undefined ? cleanText(patch.note, 500) : cur.note,
          archived: patch.archived !== undefined ? (patch.archived ? 1 : 0) : cur.archived ? 1 : 0,
          at: nowIso(),
        },
      )
      // A WoW character never changes class: a class change is a correction, so every sign-up
      // (closed raids included) moves to a spec of the right class.
      if (cls !== cur.class) {
        this.run('UPDATE signups SET spec = $spec, updated_at = $at WHERE character_id = $id', { spec, id, at: nowIso() })
      }
      // An archived character (player gone) leaves the raids that have not happened yet.
      if (patch.archived === true && !cur.archived) {
        const cutoff = new Date(Date.now() - UPCOMING_GRACE_MS).toISOString()
        const gone = this.all(
          `SELECT s.raid_id FROM signups s JOIN raids r ON r.id = s.raid_id
           WHERE s.character_id = $id AND r.status = 'planned' AND r.starts_at >= $cutoff`,
          { id, cutoff },
        )
        for (const g of gone) {
          this.run('DELETE FROM signups WHERE character_id = $id AND raid_id = $raid', { id, raid: Number(g.raid_id) })
          this.audit(actor, 'signup.delete', { raidId: Number(g.raid_id), characterId: id, details: 'archivé' })
        }
      }
      this.audit(actor, 'character.update', { characterId: id, details: JSON.stringify(sentKeys(patch)) })
      return this.requireCharacter(id)
    })
  }

  /** Links a character to a Discord account. Refuses to steal a character linked to someone else unless force. */
  linkDiscord(id: number, discordUserId: string, discordName: string | null, opts: { force?: boolean } = {}): Character {
    const cur = this.requireCharacter(id)
    if (cur.discordUserId && cur.discordUserId !== discordUserId && !opts.force)
      throw new ConflictError(`${cur.name} est déjà lié à un autre compte Discord`)
    this.run('UPDATE characters SET discord_user_id = $duid, discord_name = $dname, updated_at = $at WHERE id = $id', {
      id,
      duid: discordUserId,
      dname: cleanText(discordName, 100),
      at: nowIso(),
    })
    this.audit(`discord:${discordUserId}`, 'character.link', { characterId: id })
    return this.requireCharacter(id)
  }

  deleteCharacter(id: number, actor = 'system'): void {
    const cur = this.requireCharacter(id)
    this.run('DELETE FROM characters WHERE id = $id', { id })
    this.audit(actor, 'character.delete', { characterId: id, details: cur.name })
  }

  setGear(id: number, gear: GearSnapshot, actor = 'system'): Character {
    this.requireCharacter(id)
    this.run(
      `UPDATE characters SET gear_json = $json, gear_source = $source, gear_updated_at = $at, ilvl = $ilvl,
         level = coalesce($level, level), race = coalesce($race, race), updated_at = $now WHERE id = $id`,
      {
        id,
        json: JSON.stringify(gear),
        source: gear.source,
        at: gear.capturedAt,
        ilvl: gear.averageItemLevel,
        level: gear.level,
        race: cleanText(gear.race, 40),
        now: nowIso(),
      },
    )
    // The periodic refresh would add one journal row per character per day: keep the journal for people.
    if (actor !== 'armory:auto')
      this.audit(actor, 'character.gear', { characterId: id, details: `${gear.source} (${gear.items.length} objets)` })
    return this.requireCharacter(id)
  }

  /**
   * Drops stored armory gear (profile gone private or older than Blizzard's 30-day limit), with
   * the level and race setGear copied from it: they are the same profile data.
   */
  clearGear(id: number, actor = 'system'): Character {
    this.requireCharacter(id)
    this.run(
      `UPDATE characters SET gear_json = NULL, gear_source = NULL, gear_updated_at = NULL, ilvl = NULL, level = NULL, race = NULL,
         updated_at = $now WHERE id = $id`,
      { id, now: nowIso() },
    )
    this.audit(actor, 'character.gear_cleared', { characterId: id })
    return this.requireCharacter(id)
  }

  // -------------------------------------------------------------------------
  // raids

  getRaid(id: number): Raid | null {
    const row = this.get('SELECT * FROM raids WHERE id = $id', { id })
    return row ? mapRaid(row) : null
  }

  requireRaid(id: number): Raid {
    const r = this.getRaid(id)
    if (!r) throw new NotFoundError('Raid introuvable')
    return r
  }

  listRaids(opts: { scope: 'upcoming' | 'past' | 'all'; limit?: number; now?: Date } = { scope: 'all' }): RaidSummary[] {
    const cutoff = new Date((opts.now ?? new Date()).getTime() - UPCOMING_GRACE_MS).toISOString()
    const limit = Math.min(Math.max(opts.limit ?? 200, 1), 1000)
    let rows: Row[]
    if (opts.scope === 'upcoming') {
      rows = this.all(
        `SELECT * FROM raids WHERE status = 'planned' AND starts_at >= $cutoff ORDER BY starts_at ASC LIMIT $limit`,
        { cutoff, limit },
      )
    } else if (opts.scope === 'past') {
      rows = this.all(
        `SELECT * FROM raids WHERE status != 'planned' OR starts_at < $cutoff ORDER BY starts_at DESC LIMIT $limit`,
        { cutoff, limit },
      )
    } else {
      rows = this.all('SELECT * FROM raids ORDER BY starts_at DESC LIMIT $limit', { limit })
    }
    const raids = rows.map(mapRaid)
    if (raids.length === 0) return []
    const ids = raids.map((r) => r.id)
    const signupRows = this.all(
      `SELECT raid_id, status, spec, attended FROM signups WHERE raid_id IN (${ids.map((_, i) => `$r${i}`).join(', ')})`,
      Object.fromEntries(ids.map((id, i) => [`r${i}`, id])),
    )
    const counts = new Map<number, { counts: StatusCounts; roleCounts: RoleCounts; attendedCount: number }>()
    for (const r of raids) counts.set(r.id, { counts: emptyStatusCounts(), roleCounts: emptyRoleCounts(), attendedCount: 0 })
    for (const row of signupRows) {
      const entry = counts.get(Number(row.raid_id))
      if (!entry) continue
      const status = String(row.status) as SignupStatus
      entry.counts[status] = (entry.counts[status] ?? 0) + 1
      if (PRESENT_STATUSES.includes(status)) entry.roleCounts[roleOf(String(row.spec))] += 1
      if (Number(row.attended) === 1) entry.attendedCount += 1
    }
    const recaps = new Map(
      this.all(
        `SELECT raid_id, updated_at FROM raid_recaps WHERE raid_id IN (${ids.map((_, i) => `$r${i}`).join(', ')})`,
        Object.fromEntries(ids.map((id, i) => [`r${i}`, id])),
      ).map((row) => [Number(row.raid_id), String(row.updated_at)]),
    )
    return raids.map((r) => ({ ...r, ...counts.get(r.id)!, recapAt: recaps.get(r.id) ?? null }))
  }

  getRaidDetail(id: number): RaidDetail | null {
    const raid = this.getRaid(id)
    if (!raid) return null
    const recap = this.get('SELECT updated_at FROM raid_recaps WHERE raid_id = $id', { id })
    return { ...raid, signups: this.listSignups(id), recapAt: recap ? String(recap.updated_at) : null }
  }

  private validateRaidFields(instance: string, size: number, title: string): void {
    if (!isRaidKey(instance)) throw new ValidationError('Raid inconnu')
    if (!Number.isInteger(size) || size < 5 || size > 40) throw new ValidationError('Taille de raid invalide (5 à 40)')
    if (!title.trim()) throw new ValidationError('Titre vide')
  }

  createRaid(input: RaidInput, actor = 'system'): Raid {
    const size = input.size ?? RAIDS[input.instance]?.size ?? 40
    const title = cleanText(input.title, 120) ?? ''
    this.validateRaidFields(input.instance, size, title)
    const at = nowIso()
    const res = this.run(
      `INSERT INTO raids (title, instance, size, starts_at, duration_minutes, description, leader, created_at, updated_at)
       VALUES ($title, $instance, $size, $starts, $duration, $description, $leader, $at, $at)`,
      {
        title,
        instance: input.instance,
        size,
        starts: validIso(input.startsAt),
        duration: input.durationMinutes ?? null,
        description: cleanText(input.description, 2000),
        leader: cleanText(input.leader, 60),
        at,
      },
    )
    const id = Number(res.lastInsertRowid)
    this.audit(actor, 'raid.create', { raidId: id, details: title })
    return this.requireRaid(id)
  }

  updateRaid(id: number, patch: RaidPatch, actor = 'system'): Raid {
    return this.tx(() => {
      const cur = this.requireRaid(id)
      const instance = patch.instance ?? cur.instance
      const size = patch.size ?? cur.size
      const title = patch.title !== undefined ? (cleanText(patch.title, 120) ?? '') : cur.title
      this.validateRaidFields(instance, size, title)
      if (patch.status !== undefined && !RAID_STATUSES.includes(patch.status)) throw new ValidationError('Statut invalide')
      let bosses = cur.bossesKilled
      if (patch.bossesKilled !== undefined) {
        const known = new Set((RAIDS[instance]?.bosses ?? []).map((b) => b.key))
        bosses = [...new Set(patch.bossesKilled)].filter((k) => known.has(k))
      }
      let logUrl = cur.logUrl
      if (patch.logUrl !== undefined) {
        logUrl = cleanText(patch.logUrl, 500)
        if (logUrl && !/^https:\/\/[^\s]+$/i.test(logUrl)) throw new ValidationError('Le lien des logs doit commencer par https://')
      }
      this.run(
        `UPDATE raids SET title = $title, instance = $instance, size = $size, starts_at = $starts,
           duration_minutes = $duration, description = $description, leader = $leader, status = $status,
           signups_locked = $locked, log_url = $log, report = $report, bosses_killed = $bosses,
           reminder_sent_at = CASE WHEN $starts != starts_at THEN NULL ELSE reminder_sent_at END,
           updated_at = $at
         WHERE id = $id`,
        {
          id,
          title,
          instance,
          size,
          starts: patch.startsAt !== undefined ? validIso(patch.startsAt) : cur.startsAt,
          duration: patch.durationMinutes !== undefined ? patch.durationMinutes : cur.durationMinutes,
          description: patch.description !== undefined ? cleanText(patch.description, 2000) : cur.description,
          leader: patch.leader !== undefined ? cleanText(patch.leader, 60) : cur.leader,
          status: patch.status ?? cur.status,
          locked: (patch.signupsLocked ?? cur.signupsLocked) ? 1 : 0,
          log: logUrl,
          report: patch.report !== undefined ? cleanText(patch.report, 5000) : cur.report,
          bosses: JSON.stringify(bosses),
          at: nowIso(),
        },
      )
      // A smaller raid has fewer groups: unplace whoever sits in a group that no longer exists.
      if (size < cur.size) {
        this.run('UPDATE signups SET group_no = NULL, group_pos = NULL WHERE raid_id = $id AND group_no > $max', {
          id,
          max: groupCount(size),
        })
      }
      this.audit(actor, 'raid.update', { raidId: id, details: JSON.stringify(sentKeys(patch)) })
      return this.requireRaid(id)
    })
  }

  deleteRaid(id: number, actor = 'system'): Raid {
    const cur = this.requireRaid(id)
    this.run('DELETE FROM raids WHERE id = $id', { id })
    this.audit(actor, 'raid.delete', { raidId: id, details: cur.title })
    return cur
  }

  setRaidDiscordMessage(id: number, channelId: string | null, messageId: string | null): void {
    this.run('UPDATE raids SET discord_channel_id = $c, discord_message_id = $m WHERE id = $id', {
      id,
      c: channelId,
      m: messageId,
    })
  }

  setRaidDiscordEvent(id: number, eventId: string | null): void {
    this.run('UPDATE raids SET discord_event_id = $e WHERE id = $id', { id, e: eventId })
  }

  /** Planned raids with a Discord announcement starting within `minutes`, reminder not sent yet. */
  raidsNeedingReminder(minutes: number, now = new Date()): Raid[] {
    if (minutes <= 0) return []
    const from = new Date(now.getTime() - 5 * 60 * 1000).toISOString()
    const to = new Date(now.getTime() + minutes * 60 * 1000).toISOString()
    return this.all(
      `SELECT * FROM raids WHERE status = 'planned' AND reminder_sent_at IS NULL AND discord_message_id IS NOT NULL
         AND starts_at > $from AND starts_at <= $to`,
      { from, to },
    ).map(mapRaid)
  }

  markReminderSent(id: number): void {
    this.run('UPDATE raids SET reminder_sent_at = $at WHERE id = $id', { id, at: nowIso() })
  }

  /** Closes a raid: status done, attendance and report in one go. */
  closeRaid(
    id: number,
    input: { attendance: { signupId: number; attended: boolean | null }[]; bossesKilled?: string[]; logUrl?: string | null; report?: string | null },
    actor = 'system',
  ): RaidDetail {
    return this.tx(() => {
      this.setAttendance(id, input.attendance, actor)
      this.updateRaid(
        id,
        { status: 'done', bossesKilled: input.bossesKilled, logUrl: input.logUrl, report: input.report },
        actor,
      )
      return this.getRaidDetail(id)!
    })
  }

  // -------------------------------------------------------------------------
  // sign-ups

  listSignups(raidId: number): Signup[] {
    return this.all(
      `SELECT s.*, ${CHARACTER_JOIN_COLUMNS} FROM signups s JOIN characters c ON c.id = s.character_id WHERE s.raid_id = $raid`,
      { raid: raidId },
    )
      .map(mapSignup)
      .sort(compareSignups)
  }

  getSignup(id: number): Signup | null {
    const row = this.get(
      `SELECT s.*, ${CHARACTER_JOIN_COLUMNS} FROM signups s JOIN characters c ON c.id = s.character_id WHERE s.id = $id`,
      { id },
    )
    return row ? mapSignup(row) : null
  }

  requireSignup(id: number): Signup {
    const su = this.getSignup(id)
    if (!su) throw new NotFoundError('Inscription introuvable')
    return su
  }

  findSignup(raidId: number, characterId: number): Signup | null {
    const row = this.get(
      `SELECT s.*, ${CHARACTER_JOIN_COLUMNS} FROM signups s JOIN characters c ON c.id = s.character_id
       WHERE s.raid_id = $raid AND s.character_id = $char`,
      { raid: raidId, char: characterId },
    )
    return row ? mapSignup(row) : null
  }

  /** Throws when members can no longer change sign-ups of this raid (officers pass force). */
  assertSignupsOpen(raid: Raid, now = new Date()): void {
    if (raid.status === 'cancelled') throw new ConflictError('Ce raid est annulé')
    if (raid.status === 'done') throw new ConflictError('Ce raid est terminé')
    if (raid.signupsLocked) throw new ConflictError('Les inscriptions de ce raid sont fermées')
    // Same rule as the Discord buttons: 12 h after the start, the raid is over for sign-ups.
    if (now.getTime() - Date.parse(raid.startsAt) > UPCOMING_GRACE_MS)
      throw new ConflictError('Ce raid est passé, les inscriptions sont closes')
  }

  upsertSignup(input: SignupInput, actor = 'system'): UpsertSignupResult {
    return this.tx(() => {
      const raid = this.requireRaid(input.raidId)
      if (!input.force) this.assertSignupsOpen(raid)
      const character = this.requireCharacter(input.characterId)
      if (character.archived) throw new ConflictError(`${character.name} est archivé`)
      if (!SIGNUP_STATUSES.includes(input.status)) throw new ValidationError('Statut invalide')
      const existing = this.findSignup(raid.id, character.id)
      const spec = input.spec ?? existing?.spec ?? character.spec
      if (!isSpecKey(spec) || !specBelongsTo(spec, character.class))
        throw new ValidationError('Spécialisation invalide pour cette classe')
      // An absence reason is for officers only: it must not follow the player to another status.
      const leavingAbsent = existing?.status === 'absent' && input.status !== 'absent'
      const comment =
        input.comment !== undefined ? cleanText(input.comment, 200) : leavingAbsent ? null : (existing?.comment ?? null)
      const at = nowIso()

      // One character per Discord account and raid: switching character replaces the other sign-up.
      const replaced: Signup[] = []
      if (character.discordUserId) {
        const others = this.all(
          `SELECT s.id FROM signups s JOIN characters c ON c.id = s.character_id
           WHERE s.raid_id = $raid AND c.discord_user_id = $duid AND c.id != $char`,
          { raid: raid.id, duid: character.discordUserId, char: character.id },
        )
        for (const o of others) {
          const su = this.requireSignup(Number(o.id))
          replaced.push(su)
          this.run('DELETE FROM signups WHERE id = $id', { id: su.id })
        }
      }

      const clearGroup = input.status === 'absent' || input.status === 'bench'
      let id: number
      if (existing) {
        id = existing.id
        this.run(
          `UPDATE signups SET status = $status, spec = $spec, comment = $comment, source = $source, updated_at = $at,
             group_no = CASE WHEN $clear THEN NULL ELSE group_no END,
             group_pos = CASE WHEN $clear THEN NULL ELSE group_pos END
           WHERE id = $id`,
          { id, status: input.status, spec, comment, source: input.source, at, clear: clearGroup ? 1 : 0 },
        )
      } else {
        const res = this.run(
          `INSERT INTO signups (raid_id, character_id, status, spec, comment, source, created_at, updated_at)
           VALUES ($raid, $char, $status, $spec, $comment, $source, $at, $at)`,
          { raid: raid.id, char: character.id, status: input.status, spec, comment, source: input.source, at },
        )
        id = Number(res.lastInsertRowid)
      }
      this.audit(actor, existing ? 'signup.update' : 'signup.create', {
        raidId: raid.id,
        characterId: character.id,
        details: `${input.status}${replaced.length ? ` (remplace ${replaced.map((r) => r.character.name).join(', ')})` : ''}`,
      })
      return { signup: this.requireSignup(id), replaced, created: !existing }
    })
  }

  updateSignup(id: number, patch: SignupPatch, actor = 'system', opts: { force?: boolean } = {}): Signup {
    return this.tx(() => {
      const cur = this.requireSignup(id)
      const raid = this.requireRaid(cur.raidId)
      const keys = Object.keys(patch).filter((k) => patch[k as keyof SignupPatch] !== undefined)
      if (keys.length === 0) throw new ValidationError('Rien à modifier')
      const onlyAttendance = keys.every((k) => k === 'attended')
      if (!opts.force && !onlyAttendance) this.assertSignupsOpen(raid)
      const status = patch.status ?? cur.status
      if (!SIGNUP_STATUSES.includes(status)) throw new ValidationError('Statut invalide')
      const spec = patch.spec ?? cur.spec
      if (!isSpecKey(spec) || !specBelongsTo(spec, cur.character.class))
        throw new ValidationError('Spécialisation invalide pour cette classe')
      let groupNo = patch.groupNo !== undefined ? patch.groupNo : cur.groupNo
      let groupPos = patch.groupPos !== undefined ? patch.groupPos : cur.groupPos
      if (patch.status && (patch.status === 'absent' || patch.status === 'bench') && patch.groupNo === undefined) {
        groupNo = null
        groupPos = null
      }
      if ((groupNo == null) !== (groupPos == null)) throw new ValidationError('Groupe et place vont ensemble')
      if (groupNo != null && groupPos != null) {
        this.validateGroupSlot(raid, groupNo, groupPos)
        const clash = this.get(
          'SELECT id FROM signups WHERE raid_id = $raid AND group_no = $g AND group_pos = $p AND id != $id',
          { raid: raid.id, g: groupNo, p: groupPos, id },
        )
        if (clash) throw new ConflictError('Cette place est déjà prise')
      }
      this.run(
        `UPDATE signups SET status = $status, spec = $spec, comment = $comment, group_no = $g, group_pos = $p,
           attended = $attended, updated_at = $at WHERE id = $id`,
        {
          id,
          status,
          spec,
          comment:
            patch.comment !== undefined
              ? cleanText(patch.comment, 200)
              : cur.status === 'absent' && status !== 'absent'
                ? null
                : cur.comment,
          g: groupNo,
          p: groupPos,
          attended:
            patch.attended !== undefined
              ? patch.attended == null
                ? null
                : patch.attended
                  ? 1
                  : 0
              : cur.attended == null
                ? null
                : cur.attended
                  ? 1
                  : 0,
          at: nowIso(),
        },
      )
      this.audit(actor, 'signup.update', {
        raidId: raid.id,
        characterId: cur.characterId,
        details: JSON.stringify(patch),
      })
      return this.requireSignup(id)
    })
  }

  deleteSignup(id: number, actor = 'system', opts: { force?: boolean } = {}): Signup {
    return this.tx(() => {
      const cur = this.requireSignup(id)
      if (!opts.force) this.assertSignupsOpen(this.requireRaid(cur.raidId))
      this.run('DELETE FROM signups WHERE id = $id', { id })
      this.audit(actor, 'signup.delete', { raidId: cur.raidId, characterId: cur.characterId })
      return cur
    })
  }

  private validateGroupSlot(raid: Raid, groupNo: number, groupPos: number): void {
    const groups = groupCount(raid.size)
    if (!Number.isInteger(groupNo) || groupNo < 1 || groupNo > groups)
      throw new ValidationError(`Groupe invalide (1 à ${groups})`)
    if (!Number.isInteger(groupPos) || groupPos < 0 || groupPos > 4) throw new ValidationError('Place invalide (0 à 4)')
  }

  /** Replaces the group layout of the listed sign-ups in one transaction. */
  setGroups(raidId: number, assignments: GroupAssignment[], actor = 'system'): Signup[] {
    return this.tx(() => {
      const raid = this.requireRaid(raidId)
      const signups = new Map(this.listSignups(raidId).map((su) => [su.id, su]))
      const seen = new Set<string>()
      const ids = new Set<number>()
      for (const a of assignments) {
        if (!signups.has(a.signupId)) throw new ValidationError(`Inscription ${a.signupId} absente de ce raid`)
        if (ids.has(a.signupId)) throw new ValidationError('Inscription en double')
        ids.add(a.signupId)
        if ((a.groupNo == null) !== (a.groupPos == null)) throw new ValidationError('Groupe et place vont ensemble')
        if (a.groupNo != null && a.groupPos != null) {
          this.validateGroupSlot(raid, a.groupNo, a.groupPos)
          const slot = `${a.groupNo}:${a.groupPos}`
          if (seen.has(slot)) throw new ConflictError('Deux joueurs sur la même place')
          seen.add(slot)
        }
      }
      // Places held by sign-ups not listed must not collide either.
      for (const su of signups.values()) {
        if (ids.has(su.id) || su.groupNo == null || su.groupPos == null) continue
        if (seen.has(`${su.groupNo}:${su.groupPos}`)) throw new ConflictError('Cette place est déjà prise')
      }
      const at = nowIso()
      for (const a of assignments)
        this.run('UPDATE signups SET group_no = NULL, group_pos = NULL, updated_at = $at WHERE id = $id', { id: a.signupId, at })
      for (const a of assignments)
        if (a.groupNo != null)
          this.run('UPDATE signups SET group_no = $g, group_pos = $p WHERE id = $id', {
            id: a.signupId,
            g: a.groupNo,
            p: a.groupPos,
          })
      this.audit(actor, 'raid.groups', { raidId, details: `${assignments.length} places` })
      return this.listSignups(raidId)
    })
  }

  setAttendance(raidId: number, entries: { signupId: number; attended: boolean | null }[], actor = 'system'): void {
    this.tx(() => {
      this.requireRaid(raidId)
      for (const e of entries) {
        const su = this.requireSignup(e.signupId)
        if (su.raidId !== raidId) throw new ValidationError(`Inscription ${e.signupId} absente de ce raid`)
        this.run('UPDATE signups SET attended = $a, updated_at = $at WHERE id = $id', {
          id: e.signupId,
          a: e.attended == null ? null : e.attended ? 1 : 0,
          at: nowIso(),
        })
      }
      this.audit(actor, 'raid.attendance', { raidId, details: `${entries.length} joueurs` })
    })
  }

  // -------------------------------------------------------------------------
  // item cache (Wowhead tooltips)

  getCachedItems(ids: number[], locale: string): Map<number, CachedItem> {
    const map = new Map<number, CachedItem>()
    if (ids.length === 0) return map
    const unique = [...new Set(ids)]
    const rows = this.all(
      `SELECT * FROM item_cache WHERE locale = $locale AND item_id IN (${unique.map((_, i) => `$i${i}`).join(', ')})`,
      { locale, ...Object.fromEntries(unique.map((id, i) => [`i${i}`, id])) },
    )
    for (const r of rows)
      map.set(Number(r.item_id), {
        itemId: Number(r.item_id),
        locale: String(r.locale),
        name: s(r.name),
        quality: n(r.quality),
        icon: s(r.icon),
        itemLevel: n(r.item_level),
        tooltip: s(r.tooltip),
        fetchedAt: String(r.fetched_at),
      })
    return map
  }

  putCachedItem(item: Omit<CachedItem, 'fetchedAt'>): void {
    this.run(
      `INSERT INTO item_cache (item_id, locale, name, quality, icon, item_level, tooltip, fetched_at)
       VALUES ($id, $locale, $name, $quality, $icon, $ilvl, $tooltip, $at)
       ON CONFLICT (item_id, locale) DO UPDATE SET name = excluded.name, quality = excluded.quality, icon = excluded.icon,
         item_level = excluded.item_level, tooltip = excluded.tooltip, fetched_at = excluded.fetched_at`,
      {
        id: item.itemId,
        locale: item.locale,
        name: item.name,
        quality: item.quality,
        icon: item.icon,
        ilvl: item.itemLevel,
        tooltip: item.tooltip,
        at: nowIso(),
      },
    )
  }
}
