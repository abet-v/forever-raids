import fs from 'node:fs'
import path from 'node:path'
import { Hono, type Context } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { streamSSE } from 'hono/streaming'
import { serveStatic } from '@hono/node-server/serve-static'
import { getConnInfo } from '@hono/node-server/conninfo'
import { z } from 'zod'
import {
  actorOf,
  clearSession,
  createRateLimiter,
  loginKey,
  requireMember,
  requireOfficer,
  sessionMiddleware,
  setSession,
  type AppEnv,
  type Auth,
} from './auth.ts'
import type { AppConfig } from './config.ts'
import { ForbiddenError, HttpError, NotFoundError, ValidationError } from './errors.ts'
import type { Bus } from './events.ts'
import { AvailabilityStore } from './availability/store.ts'
import { createRosterDirectory, syncArmoryGuild } from './gear/directory.ts'
import { BACKGROUND_WAIT_MS } from './gear/http.ts'
import { MAX_QUERY_LENGTH, MAX_SUGGESTIONS } from './gear/name-search.ts'
import { normalizeName, parseFullName } from './names.ts'
import { decodeLootCode } from './loot/code.ts'
import { LootStore } from './loot/store.ts'
import { recapDocumentSchema } from './recap/schema.ts'
import { RecapStore } from './recap/store.ts'
import { StratStore } from './strat/store.ts'
import type { Repo } from './repo.ts'
import type { DiscordService, GearService } from './services.ts'
import { ADDON_ZIP_PATH, OLD_ADDON_ZIP_PATH } from '../shared/addon.ts'
import { AVAILABILITY_LIMITS, SLOT_ANSWERS, SLOT_COUNT, type WeekAnswer } from '../shared/availability.ts'
import { LOOT_KINDS } from '../shared/loot.ts'
import { STRAT_LIMITS } from '../shared/strat.ts'
import {
  CLASS_KEYS,
  RAID_STATUSES,
  SIGNUP_STATUSES,
  type Character,
  type LiveEvent,
  type PublicConfig,
  type Settings,
  type Signup,
} from '../shared/types.ts'

export interface AppDeps {
  config: AppConfig
  repo: Repo
  bus: Bus
  auth: Auth
  discord: DiscordService | null
  gear: GearService | null
}

// ---------------------------------------------------------------------------
// validation schemas

const id = z.coerce.number().int().positive()
const classKey = z.enum(CLASS_KEYS)
const specKey = z.string().min(1).max(20)
const nullableText = (max: number) => z.string().max(max).nullish()

const raidCreateSchema = z.object({
  title: z.string().trim().min(1).max(120),
  instance: z.string().min(1).max(20),
  size: z.number().int().min(5).max(40).optional(),
  startsAt: z.string().min(1).max(40),
  durationMinutes: z.number().int().min(15).max(24 * 60).nullish(),
  description: nullableText(2000),
  leader: nullableText(60),
  announce: z.boolean().optional(),
})

const raidPatchSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    instance: z.string().min(1).max(20),
    size: z.number().int().min(5).max(40),
    startsAt: z.string().min(1).max(40),
    durationMinutes: z.number().int().min(15).max(24 * 60).nullable(),
    description: nullableText(2000),
    leader: nullableText(60),
    status: z.enum(RAID_STATUSES),
    signupsLocked: z.boolean(),
    logUrl: nullableText(500),
    report: nullableText(5000),
    bossesKilled: z.array(z.string().max(40)).max(50),
  })
  .partial()

const closeSchema = z.object({
  attendance: z.array(z.object({ signupId: id, attended: z.boolean().nullable() })).max(200),
  bossesKilled: z.array(z.string().max(40)).max(50).optional(),
  logUrl: nullableText(500),
  report: nullableText(5000),
})

const groupsSchema = z.object({
  assignments: z
    .array(
      z.object({
        signupId: id,
        groupNo: z.number().int().min(1).max(8).nullable(),
        groupPos: z.number().int().min(0).max(4).nullable(),
      }),
    )
    .max(200),
})

/** Who does what on a boss; null goes back to the default lines. Labels are cleaned by the store. */
const assignmentsSchema = z.object({
  rows: z
    .array(
      z.object({
        label: z.string().max(STRAT_LIMITS.label * 2),
        characterIds: z.array(id).max(STRAT_LIMITS.playersPerRow),
      }),
    )
    .max(STRAT_LIMITS.rows)
    .nullable(),
})

/** A section of notes; null or empty goes back to the site's default. */
const stratNoteSchema = z.object({ text: z.string().max(STRAT_LIMITS.notes * 2).nullable() })

/** Every slot of a week, Wednesday afternoon first (src/shared/availability.ts). */
const slotsSchema = z.array(z.enum(SLOT_ANSWERS)).length(SLOT_COUNT)

/** A player's whole answer for a week; the comment is cleaned and cut by the store. */
const weekAnswerSchema = z.object({
  slots: slotsSchema,
  comment: nullableText(AVAILABILITY_LIMITS.comment * 2),
  actingAs: z.string().max(60).nullish(),
})

const preferencesSchema = z.object({
  slots: slotsSchema,
  nights: z.number().int().nullish(),
  instances: z.array(z.string().max(20)).max(10).optional(),
  comment: nullableText(AVAILABILITY_LIMITS.comment * 2),
  actingAs: z.string().max(60).nullish(),
})

const newCharacterSchema = z.object({
  name: z.string().trim().min(2).max(50),
  surname: z.string().trim().max(24).nullish(),
  class: classKey,
  spec: specKey,
  offspec: specKey.nullish(),
  note: nullableText(500),
})

const signupCreateSchema = z
  .object({
    characterId: id.optional(),
    character: newCharacterSchema.optional(),
    status: z.enum(SIGNUP_STATUSES),
    spec: specKey.optional(),
    comment: nullableText(200),
    /** Name the browser user claims to be, for the audit log only. */
    actingAs: z.string().max(60).nullish(),
  })
  .refine((v) => v.characterId != null || v.character != null, { message: 'characterId ou character requis' })

const signupPatchSchema = z
  .object({
    status: z.enum(SIGNUP_STATUSES),
    spec: specKey,
    comment: nullableText(200),
    groupNo: z.number().int().min(1).max(8).nullable(),
    groupPos: z.number().int().min(0).max(4).nullable(),
    attended: z.boolean().nullable(),
    actingAs: z.string().max(60).nullish(),
  })
  .partial()

const characterPatchSchema = z
  .object({
    name: z.string().trim().min(2).max(24),
    surname: z.string().trim().max(24).nullable(),
    class: classKey,
    spec: specKey,
    offspec: specKey.nullable(),
    note: nullableText(500),
    archived: z.boolean(),
    discordUserId: z.string().max(30).nullable(),
  })
  .partial()

const settingsSchema = z
  .object({
    guildName: z.string().trim().min(1).max(60),
    discordChannelId: z.string().max(30).nullable(),
    reminderMinutes: z.number().int().min(0).max(24 * 60),
    discordEvents: z.boolean(),
    announceRoleId: z.string().max(30).nullable(),
  })
  .partial()

const armorySearchSchema = z.object({
  q: z.string().max(MAX_QUERY_LENGTH).default(''),
  limit: z.coerce.number().int().min(1).max(MAX_SUGGESTIONS).optional(),
})

const armoryLookupSchema = z.object({ name: z.string().max(50), surname: z.string().max(50) })

/** A pasted loot code: the body limit (256 KB) bounds it anyway. */
const lootCodeSchema = z.object({ code: z.string().min(1).max(250_000) })

const lootImportSchema = lootCodeSchema.extend({
  markAttendance: z.boolean().default(true),
  markBosses: z.boolean().default(true),
})

const roll = z.number().int().min(0).max(1_000_000)

const lootAddSchema = z.object({
  /** Item id, Wowhead link or game item string. */
  item: z.union([z.number().int().positive().max(10_000_000), z.string().trim().min(1).max(500)]),
  characterId: id.nullish(),
  playerName: z.string().trim().max(60).nullish(),
  playerClass: classKey.nullish(),
  kind: z.enum(LOOT_KINDS),
  roll: roll.nullish(),
  bossKey: z.string().max(40).nullish(),
  note: nullableText(200),
  traded: z.boolean().optional(),
})

const lootPatchSchema = z
  .object({
    characterId: id.nullable(),
    playerName: z.string().trim().max(60).nullable(),
    playerClass: classKey.nullable(),
    kind: z.enum(LOOT_KINDS),
    roll: roll.nullable(),
    bossKey: z.string().max(40).nullable(),
    note: nullableText(200),
    traded: z.boolean(),
  })
  .partial()

/**
 * Item id from what an officer typed: "18205", a Wowhead link (".../item=18205/collier...") or
 * a game item string ("item:18205:..."). Throws ValidationError.
 */
export function parseItemRef(raw: number | string): number {
  if (typeof raw === 'number') return raw
  const text = raw.trim()
  const m = /^(\d+)$/.exec(text) ?? /item[=/:](\d+)/i.exec(text)
  const itemId = m ? Number(m[1]) : NaN
  if (!Number.isInteger(itemId) || itemId <= 0 || itemId > 10_000_000)
    throw new ValidationError('Donne le numéro de l’objet ou son lien Wowhead (…/item=12345).')
  return itemId
}

function validate<T>(schema: z.ZodType<T>, data: unknown): T {
  const res = schema.safeParse(data)
  if (!res.success) {
    const issue = res.error.issues[0]
    throw new ValidationError(issue ? `${issue.path.join('.') || 'requête'} : ${issue.message}` : 'Requête invalide')
  }
  return res.data
}

async function readJson<T>(c: Context, schema: z.ZodType<T>): Promise<T> {
  let data: unknown
  try {
    data = await c.req.json()
  } catch {
    throw new ValidationError('Corps JSON invalide')
  }
  return validate(schema, data)
}

/** Client address: Fly's proxy header, else the socket. */
function clientIp(c: Context): string {
  try {
    return c.req.header('fly-client-ip') ?? getConnInfo(c).remote.address ?? 'unknown'
  } catch {
    return 'unknown'
  }
}

/** Non-officers see that a character is linked to Discord, not the Discord account id. */
function viewCharacter<T extends Character>(officer: boolean, ch: T): T {
  return officer || !ch.discordUserId ? ch : { ...ch, discordUserId: 'linked' }
}

/** Non-officers never see the reason of an absence. */
function viewSignup(officer: boolean, s: Signup): Signup {
  return {
    ...s,
    comment: !officer && s.status === 'absent' ? null : s.comment,
    character: viewCharacter(officer, s.character),
  }
}

/** Open server-sent event streams, capped so a script cannot exhaust the machine. */
const MAX_EVENT_STREAMS = 200
/** A character's gear can be refreshed from the armory once per this delay. */
const REFRESH_COOLDOWN_MS = 2 * 60_000
/** Saving a new guild name waits this long for the armory; a later answer still lands (live update). */
const GUILD_LOOKUP_WAIT_MS = 4000
/** A raid's loot asks Wowhead for its missing item names and icons at most this often. */
const LOOT_ITEMS_RETRY_MS = 10 * 60_000
/** Items asked at once (the gear module paces Wowhead's requests). */
const LOOT_ITEMS_BATCH = 200

function param(c: Context, name: string): number {
  const res = id.safeParse(c.req.param(name))
  if (!res.success) throw new NotFoundError()
  return res.data
}

// ---------------------------------------------------------------------------

export function createApp(deps: AppDeps) {
  const { config, repo, bus, auth } = deps
  const app = new Hono<AppEnv>()
  const loginLimiter = createRateLimiter(10, 60_000)
  // IPv6 clients get a /64 key, and a global budget covers address rotation.
  const loginGlobal = createRateLimiter(60, 60_000)
  // The name search runs while people type; each lookup costs up to three armory requests. No
  // global budget here, unlike /login: the armory's request queue is bounded for lookups and
  // searches (INTERACTIVE_WAIT_MS), whatever the number of addresses, and a site-wide budget
  // would let two addresses lock every member out of lookups.
  const searchLimiter = createRateLimiter(120, 60_000)
  const lookupLimiter = createRateLimiter(30, 60_000)
  let openStreams = 0
  const lastRefresh = new Map<number, number>()
  // Without the gear module, suggestions come from the roster alone and lookups are unavailable.
  const directory = deps.gear?.directory ?? createRosterDirectory(repo)

  const emit = (e: LiveEvent) => bus.emit(e)
  const loot = new LootStore(repo, { timeZone: config.timezone })
  const strat = new StratStore(repo)
  const recaps = new RecapStore(repo)
  const availability = new AvailabilityStore(repo, { timeZone: config.timezone })
  const lootItemsAskedAt = new Map<number, number>()

  app.onError((err, c) => {
    if (err instanceof HttpError) return c.json({ error: err.code, message: err.message }, err.status as 400)
    console.error('[http]', c.req.method, c.req.path, err)
    return c.json({ error: 'internal', message: 'Erreur interne' }, 500)
  })

  // Security headers on every response.
  app.use('*', async (c, next) => {
    await next()
    c.header('X-Content-Type-Options', 'nosniff')
    c.header('Referrer-Policy', 'strict-origin-when-cross-origin')
    c.header('X-Frame-Options', 'DENY')
    c.header('X-Robots-Tag', 'noindex, nofollow')
  })

  const api = new Hono<AppEnv>()
  api.use('*', sessionMiddleware(auth))
  api.use('*', bodyLimit({ maxSize: 256 * 1024, onError: () => { throw new ValidationError('Requête trop volumineuse') } }))
  // CSRF: browsers send Origin on cross-site writes; refuse foreign origins.
  api.use('*', async (c, next) => {
    if (c.req.method !== 'GET' && c.req.method !== 'HEAD') {
      const origin = c.req.header('origin')
      if (origin) {
        const host = c.req.header('x-forwarded-host') ?? c.req.header('host')
        let originHost: string | null = null
        try {
          originHost = new URL(origin).host
        } catch {
          originHost = null
        }
        if (!host || originHost !== host) throw new ForbiddenError('Origine refusée')
      }
    }
    await next()
  })
  api.use('*', async (c, next) => {
    await next()
    c.header('Cache-Control', 'no-store')
  })

  // ---- public routes -------------------------------------------------------

  api.get('/health', (c) => c.json({ ok: true }))

  api.get('/config', (c) => {
    const settings = repo.getSettings()
    const cfg: PublicConfig = {
      guildName: settings.guildName,
      faction: config.faction,
      region: config.region,
      role: c.var.role,
      memberCodeRequired: auth.memberCodeRequired,
      timeZone: config.timezone,
      discord: discordStatus(c.var.role === 'officer'),
      armory: {
        enabled: deps.gear?.armoryEnabled ?? false,
        source: deps.gear?.armorySource ?? null,
        ruleset: config.ruleset,
        lookup: deps.gear?.directory.enabled ?? false,
        guild: settings.armoryGuild,
      },
    }
    return c.json(cfg)
  })

  /** The invite link only goes to officers: with it, anyone could add the bot to another server. */
  function discordStatus(officer: boolean): PublicConfig['discord'] {
    const settings = repo.getSettings()
    const status = deps.discord?.status() ?? {
        enabled: false,
        ready: false,
        guildId: settings.discordGuildId,
        guildName: null,
        channelId: settings.discordChannelId,
        channelName: null,
        inviteUrl: null,
      }
    return officer ? status : { ...status, inviteUrl: null }
  }

  api.post('/login', async (c) => {
    if (!loginLimiter(loginKey(clientIp(c))) || !loginGlobal('all'))
      return c.json({ error: 'rate_limited', message: 'Trop de tentatives, réessaie dans une minute' }, 429)
    const { password } = await readJson(c, z.object({ password: z.string().min(1).max(200) }))
    const role = auth.checkPassword(password)
    if (!role) return c.json({ error: 'bad_password', message: 'Mot de passe incorrect' }, 401)
    setSession(c, auth, role, config.isProd)
    return c.json({ role })
  })

  api.post('/logout', (c) => {
    // Leaving officer mode on a site behind the guild code keeps the member access.
    if (auth.memberCodeRequired && c.var.role === 'officer') setSession(c, auth, 'member', config.isProd)
    else clearSession(c)
    return c.json({ ok: true })
  })

  // Everything below needs the guild code when one is configured.
  api.use('*', requireMember(auth))

  // ---- live updates ----------------------------------------------------------

  api.get('/events', (c) => {
    if (openStreams >= MAX_EVENT_STREAMS) throw new HttpError(503, 'busy', 'Trop de connexions ouvertes')
    openStreams += 1
    return streamSSE(c, async (stream) => {
      try {
        await liveStream(stream)
      } finally {
        openStreams -= 1
      }
    })
  })

  async function liveStream(stream: Parameters<Parameters<typeof streamSSE>[1]>[0]): Promise<void> {
    const queue: LiveEvent[] = []
    let wake: (() => void) | null = null
    const off = bus.on((e) => {
      queue.push(e)
      wake?.()
    })
    stream.onAbort(() => {
      off()
      wake?.()
    })
    await stream.writeSSE({ event: 'hello', data: '{}' })
    while (!stream.aborted) {
      if (queue.length === 0) {
        // Wake on the next event, or after 25 s for a keep-alive ping; the timer is cleared
        // either way, so busy streams do not pile up timers.
        await new Promise<void>((resolve) => {
          const timer = setTimeout(resolve, 25_000)
          wake = () => {
            clearTimeout(timer)
            resolve()
          }
        })
        wake = null
      }
      if (stream.aborted) break
      if (queue.length === 0) {
        await stream.writeSSE({ event: 'ping', data: '{}' })
        continue
      }
      const batch = queue.splice(0, queue.length)
      for (const e of batch) await stream.writeSSE({ event: 'change', data: JSON.stringify(e) })
    }
    off()
  }

  // ---- raids -----------------------------------------------------------------

  api.get('/raids', (c) => {
    const scope = c.req.query('scope')
    const s = scope === 'upcoming' || scope === 'past' ? scope : 'all'
    // History is never cut short for a guild's lifetime (about 20 years of weekly raids).
    return c.json(repo.listRaids({ scope: s, limit: s === 'upcoming' ? 200 : 1000 }))
  })

  api.post('/raids', requireOfficer(), async (c) => {
    const input = await readJson(c, raidCreateSchema)
    const raid = repo.createRaid(input, actorOf(c))
    emit({ type: 'raid', raidId: raid.id })
    // The raid exists whatever happens on Discord; the officer is told why an announcement failed.
    let discordError: string | null = null
    if (input.announce) {
      if (!deps.discord) discordError = 'Le bot Discord n’est pas configuré'
      else
        try {
          await deps.discord.announce(raid.id)
          repo.audit(actorOf(c), 'raid.announce', { raidId: raid.id })
          emit({ type: 'raid', raidId: raid.id })
        } catch (err) {
          console.error('[discord] announce after create failed', err)
          discordError = err instanceof HttpError ? err.message : 'L’annonce Discord a échoué'
        }
    }
    return c.json({ ...repo.requireRaid(raid.id), discordError }, 201)
  })

  api.get('/raids/:id', (c) => {
    const raid = repo.getRaidDetail(param(c, 'id'))
    if (!raid) throw new NotFoundError('Raid introuvable')
    const officer = c.var.role === 'officer'
    return c.json({ ...raid, signups: raid.signups.map((s) => viewSignup(officer, s)) })
  })

  api.patch('/raids/:id', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const patch = await readJson(c, raidPatchSchema)
    const before = repo.requireRaid(raidId)
    const raid = repo.updateRaid(raidId, patch, actorOf(c))
    emit({ type: 'raid', raidId })
    // Background refresh of the announcement (the cancellation shows on it); never a new post.
    if (deps.discord && (raid.discordMessageId || before.discordEventId))
      deps.discord.announce(raidId, { repost: false }).catch((err) => console.error('[discord] update failed', err))
    return c.json(raid)
  })

  api.delete('/raids/:id', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const current = repo.requireRaid(raidId)
    // Remove the Discord message and event while their ids are still stored: once the row is
    // gone nothing could remove them. If Discord fails, the raid is deleted anyway and the
    // officer is told to remove the message by hand.
    let discordError: string | null = null
    if (deps.discord && (current.discordMessageId || current.discordEventId)) {
      try {
        await deps.discord.removeAnnouncement(current)
      } catch (err) {
        console.error('[discord] remove failed', err)
        discordError = err instanceof HttpError ? err.message : 'L’annonce Discord n’a pas pu être retirée'
      }
    }
    repo.deleteRaid(raidId, actorOf(c))
    emit({ type: 'raid-deleted', raidId })
    return c.json({ ok: true, discordError })
  })

  api.post('/raids/:id/close', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const input = await readJson(c, closeSchema)
    const detail = repo.closeRaid(raidId, input, actorOf(c))
    emit({ type: 'raid', raidId })
    if (deps.discord && detail.discordMessageId)
      deps.discord.announce(raidId, { repost: false }).catch((err) => console.error('[discord] update failed', err))
    return c.json(detail)
  })

  api.put('/raids/:id/groups', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const { assignments } = await readJson(c, groupsSchema)
    const signups = repo.setGroups(raidId, assignments, actorOf(c))
    emit({ type: 'raid', raidId })
    return c.json(signups)
  })

  api.post('/raids/:id/announce', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    repo.requireRaid(raidId)
    if (!deps.discord) throw new HttpError(503, 'discord_disabled', 'Le bot Discord n’est pas configuré')
    const res = await deps.discord.announce(raidId)
    repo.audit(actorOf(c), 'raid.announce', { raidId })
    emit({ type: 'raid', raidId })
    return c.json(res)
  })

  api.get('/raids/:id/audit', requireOfficer(), (c) => c.json(repo.listAudit({ raidId: param(c, 'id') })))

  // ---- strategy: notes per boss, who does what -------------------------------

  api.get('/raids/:id/strat', (c) => c.json(strat.raidStrat(param(c, 'id'))))

  api.put('/raids/:id/strat/:boss', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const { rows } = await readJson(c, assignmentsSchema)
    const res = strat.setAssignments(raidId, c.req.param('boss'), rows, actorOf(c))
    emit({ type: 'strat', raidId })
    return c.json(res)
  })

  api.put('/strat/:instance/:section', requireOfficer(), async (c) => {
    const instance = c.req.param('instance')
    const { text } = await readJson(c, stratNoteSchema)
    const note = strat.setNote(instance, c.req.param('section'), text, actorOf(c))
    emit({ type: 'strat-notes', instance })
    return c.json(note)
  })

  // ---- recap: what happened, published by an officer after the analysis of the logs -------

  /** The raid's recap, null when none was published (404 when the raid does not exist). */
  api.get('/raids/:id/recap', (c) => c.json(recaps.get(param(c, 'id'))))

  /** Publishes or replaces the whole recap (src/shared/recap.ts, docs/recap-api.md). */
  api.put('/raids/:id/recap', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const doc = await readJson(c, recapDocumentSchema)
    const recap = recaps.put(raidId, doc, actorOf(c))
    emit({ type: 'recap', raidId })
    return c.json(recap)
  })

  api.delete('/raids/:id/recap', requireOfficer(), (c) => {
    const raidId = param(c, 'id')
    const removed = recaps.delete(raidId, actorOf(c))
    if (removed) emit({ type: 'recap', raidId })
    return c.json({ ok: true, removed })
  })

  // ---- availability: who can raid when, week by week, and each player's usual rhythm ------

  const viewWeekAnswer = (officer: boolean, a: WeekAnswer): WeekAnswer => ({ ...a, character: viewCharacter(officer, a.character) })

  /** Answers for a raid week (its Wednesday, "2026-12-23"); without one, next week's. */
  api.get('/availability', (c) => {
    const officer = c.var.role === 'officer'
    const week = availability.week(c.req.query('week') ?? availability.defaultWeek())
    return c.json({
      ...week,
      answers: week.answers.map((a) => viewWeekAnswer(officer, a)),
      missing: week.missing.map((ch) => viewCharacter(officer, ch)),
    })
  })

  api.put('/availability/:week/:characterId', async (c) => {
    const week = c.req.param('week')
    const characterId = param(c, 'characterId')
    const { actingAs, ...input } = await readJson(c, weekAnswerSchema)
    const answer = availability.setWeek(week, characterId, input, actorOf(c, actingAs))
    emit({ type: 'availability', week })
    return c.json(viewWeekAnswer(c.var.role === 'officer', answer))
  })

  api.delete('/availability/:week/:characterId', (c) => {
    const week = c.req.param('week')
    const removed = availability.clearWeek(week, param(c, 'characterId'), actorOf(c, c.req.query('actingAs')))
    if (removed) emit({ type: 'availability', week })
    return c.json({ ok: true, removed })
  })

  api.get('/preferences', (c) => {
    const officer = c.var.role === 'officer'
    const overview = availability.preferences()
    return c.json({
      answers: overview.answers.map((a) => ({ ...a, character: viewCharacter(officer, a.character) })),
      missing: overview.missing.map((ch) => viewCharacter(officer, ch)),
    })
  })

  api.put('/preferences/:characterId', async (c) => {
    const characterId = param(c, 'characterId')
    const { actingAs, ...input } = await readJson(c, preferencesSchema)
    const prefs = availability.setPreferences(characterId, input, actorOf(c, actingAs))
    emit({ type: 'preferences' })
    return c.json({ ...prefs, character: viewCharacter(c.var.role === 'officer', prefs.character) })
  })

  api.delete('/preferences/:characterId', (c) => {
    const removed = availability.clearPreferences(param(c, 'characterId'), actorOf(c, c.req.query('actingAs')))
    if (removed) emit({ type: 'preferences' })
    return c.json({ ok: true, removed })
  })

  // ---- sign-ups --------------------------------------------------------------

  api.post('/raids/:id/signups', async (c) => {
    const raidId = param(c, 'id')
    const input = await readJson(c, signupCreateSchema)
    const officer = c.var.role === 'officer'
    const actor = actorOf(c, input.actingAs)
    // A character created here, or given its surname: the armory can now find its gear.
    let armoryCharacterId: number | null = null
    const result = repo.tx(() => {
      let characterId = input.characterId
      let created = false
      if (characterId == null && input.character) {
        const parsed = input.character.surname
          ? { name: input.character.name, surname: input.character.surname }
          : parseFullName(input.character.name)
        if (!parsed) throw new ValidationError('Nom de personnage invalide (lettres uniquement)')
        let existing = repo.findCharacterByName(parsed.name, parsed.surname)
        // "Prénom Nom" typed for a roster character saved without its surname: complete it
        // rather than creating a duplicate.
        if (!existing && parsed.surname) {
          const partial = repo.findSurnamelessMatch(parsed.name, input.character.class)
          if (partial) {
            existing = repo.updateCharacter(partial.id, { surname: parsed.surname }, actor)
            armoryCharacterId = existing.id
          }
        }
        if (existing) {
          if (existing.class !== input.character.class)
            throw new ValidationError(`${existing.name} est déjà dans le roster avec une autre classe`)
          characterId = existing.id
        } else {
          created = true
          characterId = repo.createCharacter(
            {
              name: parsed.name,
              surname: parsed.surname,
              class: input.character.class,
              spec: input.character.spec,
              offspec: input.character.offspec ?? null,
              note: input.character.note ?? null,
            },
            actor,
          ).id
          armoryCharacterId = characterId
        }
      }
      return repo.upsertSignup(
        {
          raidId,
          characterId: characterId!,
          status: input.status,
          // The new-character form's spec only applies to a character it created: a returning
          // player who retyped their name keeps their sign-up spec (or main spec).
          spec: input.spec ?? (created ? input.character?.spec : undefined),
          comment: input.comment,
          source: officer ? 'officer' : 'web',
          force: officer,
        },
        actor,
      )
    })
    emit({ type: 'raid', raidId })
    emit({ type: 'character', characterId: result.signup.characterId })
    for (const r of result.replaced) emit({ type: 'character', characterId: r.characterId })
    if (armoryCharacterId != null) deps.gear?.refreshSoon(armoryCharacterId)
    return c.json(
      { ...result, signup: viewSignup(officer, result.signup), replaced: result.replaced.map((s) => viewSignup(officer, s)) },
      result.created ? 201 : 200,
    )
  })

  api.patch('/signups/:id', async (c) => {
    const signupId = param(c, 'id')
    const { actingAs, ...patch } = await readJson(c, signupPatchSchema)
    const officer = c.var.role === 'officer'
    if (!officer && (patch.groupNo !== undefined || patch.groupPos !== undefined || patch.attended !== undefined))
      throw new ForbiddenError('Seuls les officiers placent les groupes et notent la présence')
    const signup = repo.updateSignup(signupId, patch, actorOf(c, actingAs), { force: officer })
    emit({ type: 'raid', raidId: signup.raidId })
    emit({ type: 'character', characterId: signup.characterId })
    return c.json(viewSignup(officer, signup))
  })

  api.delete('/signups/:id', async (c) => {
    const signupId = param(c, 'id')
    const officer = c.var.role === 'officer'
    const signup = repo.deleteSignup(signupId, actorOf(c, c.req.query('actingAs')), { force: officer })
    emit({ type: 'raid', raidId: signup.raidId })
    emit({ type: 'character', characterId: signup.characterId })
    return c.json({ ok: true })
  })

  // ---- loot (in-game add-on imports, officers' corrections) -----------------------

  /**
   * Fetches Wowhead's names and icons of the raid's items the site never asked about, in the
   * background, then tells open pages. `force` skips the retry delay (new items just arrived).
   */
  function fetchLootItems(raidId: number, force = false): void {
    const gear = deps.gear
    if (!gear?.cacheItems) return
    const now = Date.now()
    if (!force && now - (lootItemsAskedAt.get(raidId) ?? 0) < LOOT_ITEMS_RETRY_MS) return
    const missing = loot.itemsNotCached(loot.raidItemIds(raidId)).slice(0, LOOT_ITEMS_BATCH)
    if (missing.length === 0) return
    lootItemsAskedAt.set(raidId, now)
    gear
      .cacheItems(missing)
      .then(() => {
        if (loot.itemsNotCached(missing).length < missing.length) emit({ type: 'loot', raidId })
      })
      .catch((err: unknown) => console.warn('[loot] item data not fetched', err instanceof Error ? err.message : err))
  }

  api.get('/raids/:id/loot', (c) => {
    const raidId = param(c, 'id')
    const result = loot.raidLoot(raidId)
    fetchLootItems(raidId)
    return c.json(result)
  })

  api.post('/raids/:id/loot/preview', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const { code } = await readJson(c, lootCodeSchema)
    repo.requireRaid(raidId)
    return c.json(loot.preview(raidId, decodeLootCode(code)))
  })

  api.post('/raids/:id/loot/import', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const { code, markAttendance, markBosses } = await readJson(c, lootImportSchema)
    repo.requireRaid(raidId)
    const result = loot.importSession(raidId, decodeLootCode(code), { markAttendance, markBosses }, actorOf(c))
    emit({ type: 'loot', raidId })
    // Presence and bosses are the raid's own fields (and the Discord announcement shows them).
    if (result.attendanceMarked > 0 || result.bossesMarked > 0) emit({ type: 'raid', raidId })
    if (result.movedFrom) emit({ type: 'loot', raidId: result.movedFrom.id })
    fetchLootItems(raidId, true)
    return c.json(result)
  })

  api.delete('/raids/:id/loot/imports/:session', requireOfficer(), (c) => {
    const raidId = param(c, 'id')
    const session = c.req.param('session')
    if (!/^[A-Za-z0-9]{6,32}$/.test(session)) throw new NotFoundError('Cet import n’existe pas dans ce raid')
    loot.deleteSession(raidId, session, actorOf(c))
    emit({ type: 'loot', raidId })
    return c.json(loot.raidLoot(raidId))
  })

  api.post('/raids/:id/loot', requireOfficer(), async (c) => {
    const raidId = param(c, 'id')
    const input = await readJson(c, lootAddSchema)
    const award = loot.addAward(raidId, { ...input, itemId: parseItemRef(input.item) }, actorOf(c))
    emit({ type: 'loot', raidId })
    fetchLootItems(raidId, true)
    return c.json(award, 201)
  })

  api.patch('/loot/:id', requireOfficer(), async (c) => {
    const awardId = param(c, 'id')
    const patch = await readJson(c, lootPatchSchema)
    const award = loot.updateAward(awardId, patch, actorOf(c))
    emit({ type: 'loot', raidId: award.raidId })
    return c.json(award)
  })

  api.delete('/loot/:id', requireOfficer(), (c) => {
    const award = loot.deleteAward(param(c, 'id'), actorOf(c))
    emit({ type: 'loot', raidId: award.raidId })
    return c.json({ ok: true })
  })

  api.get('/characters/:id/loot', (c) => c.json(loot.characterLoot(param(c, 'id'))))

  api.get('/loot', (c) => c.json(loot.overview()))

  // ---- characters ------------------------------------------------------------

  api.get('/characters', (c) => {
    const officer = c.var.role === 'officer'
    const includeArchived = c.req.query('archived') === '1' && officer
    return c.json(repo.listCharacters({ includeArchived }).map((ch) => viewCharacter(officer, ch)))
  })

  api.get('/characters/search', (c) =>
    c.json(repo.searchCharacters(c.req.query('q') ?? '', 20).map((ch) => viewCharacter(c.var.role === 'officer', ch))),
  )

  api.post('/characters', async (c) => {
    const input = await readJson(c, newCharacterSchema)
    const parsed = input.surname ? { name: input.name, surname: input.surname } : parseFullName(input.name)
    if (!parsed) throw new ValidationError('Nom de personnage invalide (lettres uniquement)')
    const character = repo.createCharacter(
      {
        name: parsed.name,
        surname: parsed.surname,
        class: input.class,
        spec: input.spec,
        offspec: input.offspec ?? null,
        note: input.note ?? null,
      },
      actorOf(c),
    )
    emit({ type: 'character', characterId: character.id })
    // Its gear shows up on its own a moment later (a live "character" event).
    deps.gear?.refreshSoon(character.id)
    return c.json(viewCharacter(c.var.role === 'officer', character), 201)
  })

  api.get('/characters/:id', (c) => {
    const detail = repo.getCharacterDetail(param(c, 'id'))
    if (!detail) throw new NotFoundError('Personnage introuvable')
    return c.json(viewCharacter(c.var.role === 'officer', detail))
  })

  api.patch('/characters/:id', async (c) => {
    const characterId = param(c, 'id')
    const patch = await readJson(c, characterPatchSchema)
    if (c.var.role !== 'officer' && (patch.archived !== undefined || patch.discordUserId !== undefined))
      throw new ForbiddenError('Réservé aux officiers')
    // Upcoming raids this character is in, read before the update: archiving removes the sign-ups.
    const touched = repo.listRaids({ scope: 'upcoming' }).filter((r) => repo.findSignup(r.id, characterId))
    const character = repo.updateCharacter(
      characterId,
      { ...patch, ...(patch.discordUserId === null ? { discordName: null } : {}) },
      actorOf(c),
    )
    // The bot re-renders its announcements from these events.
    emit({ type: 'character', characterId })
    for (const r of touched) emit({ type: 'raid', raidId: r.id })
    return c.json(viewCharacter(c.var.role === 'officer', character))
  })

  api.delete('/characters/:id', requireOfficer(), (c) => {
    const characterId = param(c, 'id')
    repo.deleteCharacter(characterId, actorOf(c))
    emit({ type: 'character', characterId })
    return c.json({ ok: true })
  })

  api.post('/characters/:id/gear/import', async (c) => {
    const characterId = param(c, 'id')
    if (!deps.gear) throw new HttpError(503, 'gear_disabled', 'Import du stuff indisponible')
    const { text } = await readJson(c, z.object({ text: z.string().min(1).max(100_000) }))
    const character = repo.requireCharacter(characterId)
    const snapshot = await deps.gear.parseImport(text, character)
    repo.setGear(characterId, snapshot, actorOf(c))
    emit({ type: 'character', characterId })
    return c.json(viewCharacter(c.var.role === 'officer', repo.getCharacterDetail(characterId)!))
  })

  api.post('/characters/:id/gear/refresh', async (c) => {
    const characterId = param(c, 'id')
    if (!deps.gear?.armoryEnabled) throw new HttpError(503, 'armory_disabled', 'L’armurerie n’est pas configurée')
    const character = repo.requireCharacter(characterId)
    // Not again right away: each call costs requests against Blizzard's (or Raider.IO's)
    // limits. A click while this character's gear is being fetched (by another click,
    // refreshSoon or the periodic refresh) joins that fetch: the gear service coalesces them.
    const since = Date.now() - (lastRefresh.get(characterId) ?? 0)
    if (since < REFRESH_COOLDOWN_MS)
      throw new HttpError(429, 'refresh_cooldown', 'Stuff déjà actualisé à l’instant : réessaie dans deux minutes')
    let snapshot
    try {
      // Bounded wait in the armory's queue: clicks on many characters cannot pile up requests.
      snapshot = await deps.gear.fetchFromArmory(character, { maxWaitMs: BACKGROUND_WAIT_MS })
    } catch (err) {
      // Refused before anything was asked (queue full, armory paused): no cooldown for that.
      if (!(err instanceof HttpError && err.code === 'armory_busy')) lastRefresh.set(characterId, Date.now())
      // Blizzard's terms: data of a profile that is gone (or private) must not be kept.
      if (err instanceof HttpError && err.code === 'armory_not_found' && character.gearSource === 'armory') {
        repo.clearGear(characterId, actorOf(c))
        emit({ type: 'character', characterId })
      }
      throw err
    }
    lastRefresh.set(characterId, Date.now())
    repo.setGear(characterId, snapshot, actorOf(c))
    emit({ type: 'character', characterId })
    return c.json(viewCharacter(c.var.role === 'officer', repo.getCharacterDetail(characterId)!))
  })

  // ---- armory directory (character autocomplete and lookup) ------------------------

  api.get('/armory/search', async (c) => {
    if (!searchLimiter(loginKey(clientIp(c))))
      throw new HttpError(429, 'rate_limited', 'Trop de recherches d’un coup : réessaie dans une minute')
    const { q, limit } = validate(armorySearchSchema, c.req.query())
    return c.json(await directory.search(q, { limit }))
  })

  api.get('/armory/character', async (c) => {
    if (!lookupLimiter(loginKey(clientIp(c))))
      throw new HttpError(429, 'rate_limited', 'Trop de personnages cherchés sur l’armurerie : réessaie dans une minute')
    const input = validate(armoryLookupSchema, c.req.query())
    const name = normalizeName(input.name)
    const surname = normalizeName(input.surname)
    if (!name || !surname) throw new ValidationError('Prénom et nom de famille invalides (lettres uniquement)')
    return c.json(await directory.lookup(name, surname))
  })

  /**
   * Looks the current guild name up on the armory again and stores the result. Upstream errors
   * reach the officer (French HttpError); the stored guild is then left as it was (without one,
   * Réglages now says the armory failed: see syncArmoryGuild).
   */
  api.post('/armory/guild/check', requireOfficer(), async (c) => {
    if (deps.gear?.armorySource !== 'battlenet')
      throw new HttpError(503, 'armory_disabled', 'Retrouver la guilde sur l’armurerie demande une clé d’API Battle.net')
    let synced: Awaited<ReturnType<typeof syncArmoryGuild>>
    try {
      synced = await syncArmoryGuild(repo, directory)
    } catch (err) {
      emit({ type: 'settings' })
      throw err
    }
    const { settings, changed } = synced
    if (changed) {
      repo.audit(actorOf(c), 'settings.armory_guild', { details: settings.armoryGuild?.name ?? null })
      emit({ type: 'settings' })
    }
    return c.json(settings)
  })

  /**
   * Looks the (new) guild name up on the armory and stores the result. Waits a few seconds at
   * most: the settings then say 'pending', and the later answer is stored and pushed as a live
   * update. A failure leaves no guild, and the settings say the armory failed (not the name).
   */
  async function resolveRenamedGuild(): Promise<Settings> {
    const lookup = syncArmoryGuild(repo, directory)
      .then(({ settings, changed }) => {
        if (changed) emit({ type: 'settings' })
        return settings
      })
      .catch((err: unknown) => {
        console.warn('[gear] armory guild lookup failed', err instanceof Error ? err.message : err)
        emit({ type: 'settings' })
        return repo.getSettings()
      })
    let timer: NodeJS.Timeout | undefined
    const waited = new Promise<Settings>((resolve) => {
      timer = setTimeout(() => resolve(repo.getSettings()), GUILD_LOOKUP_WAIT_MS)
      timer.unref()
    })
    try {
      return await Promise.race([lookup, waited])
    } finally {
      clearTimeout(timer)
    }
  }

  // ---- settings (officers) ---------------------------------------------------

  api.get('/settings', requireOfficer(), (c) => c.json(repo.getSettings()))

  api.put('/settings', requireOfficer(), async (c) => {
    const patch = await readJson(c, settingsSchema)
    const renamed = patch.guildName !== undefined && patch.guildName !== repo.getSettings().guildName
    // Only Battle.net finds a guild (its roster feeds the suggestions).
    const lookUp = renamed && deps.gear?.armorySource === 'battlenet'
    // The armory guild belongs to the old name until the new one is looked up.
    const cleared: Partial<Settings> = renamed
      ? { armoryGuild: null, armoryGuildStatus: lookUp ? 'pending' : null, armoryGuildError: null }
      : {}
    let settings = repo.updateSettings({ ...patch, ...cleared })
    repo.audit(actorOf(c), 'settings.update', { details: JSON.stringify(Object.keys(patch)) })
    if (lookUp) settings = await resolveRenamedGuild()
    emit({ type: 'settings' })
    return c.json(settings)
  })

  api.get('/discord/channels', requireOfficer(), async (c) => {
    if (!deps.discord) return c.json([])
    return c.json(await deps.discord.listChannels())
  })

  api.get('/discord/roles', requireOfficer(), async (c) => {
    if (!deps.discord) return c.json([])
    return c.json(await deps.discord.listRoles())
  })

  api.get('/audit', requireOfficer(), (c) => {
    const limit = Number(c.req.query('limit') ?? 200)
    return c.json(repo.listAudit({ limit: Number.isFinite(limit) ? limit : 200 }))
  })

  api.all('*', () => {
    throw new NotFoundError('Route inconnue')
  })

  app.route('/api', api)

  // The add-on was called ForeverRaids up to 2.0.0: links to that zip shared on Discord still work.
  app.get(OLD_ADDON_ZIP_PATH, (c) => c.redirect(ADDON_ZIP_PATH))

  // ---- static client (production build) ---------------------------------------

  const indexFile = path.join(config.staticDir, 'index.html')
  if (fs.existsSync(indexFile)) {
    app.use(
      '/assets/*',
      serveStatic({
        root: path.relative(process.cwd(), config.staticDir) || '.',
        onFound: (_p, c) => {
          c.header('Cache-Control', 'public, max-age=31536000, immutable')
        },
      }),
    )
    // Files only (robots.txt, favicon, add-on zip...): paths without an extension are client routes.
    const staticFiles = serveStatic({ root: path.relative(process.cwd(), config.staticDir) || '.', index: '' })
    app.use('*', (c, next) => (/\.[a-z0-9]+$/i.test(c.req.path) ? staticFiles(c, next) : next()))
    const indexHtml = () => fs.readFileSync(indexFile, 'utf8')
    app.get('*', (c) => {
      // A missing file (old hashed chunk after a deploy...) is a 404, not the app shell.
      if (/\.[a-z0-9]+$/i.test(c.req.path)) return c.text('Introuvable', 404)
      c.header('Cache-Control', 'no-cache')
      return c.html(indexHtml())
    })
  } else {
    app.get('/', (c) => c.text('Client non construit : lance `npm run build` (ou `npm run dev` pour le développement).'))
  }

  return app
}
