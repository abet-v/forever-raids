// Shared helpers for the gear tests: JSON fixtures, a routed fake fetch (no network), a clock
// whose sleep is instant, and a gear service wired with them.

import fs from 'node:fs'
import { loadConfig, type AppConfig } from '../../../../src/server/config.ts'
import { openDb } from '../../../../src/server/db.ts'
import { Repo } from '../../../../src/server/repo.ts'
import { createGearService } from '../../../../src/server/gear/index.ts'
import type { Clock, Logger } from '../../../../src/server/gear/types.ts'

/** A JSON fixture of this folder, as an object (fresh copy on each call). */
export function fixture(name: string): Record<string, unknown> {
  return JSON.parse(fs.readFileSync(new URL(`./${name}`, import.meta.url), 'utf8')) as Record<string, unknown>
}

export function jsonResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } })
}

export interface FakeCall {
  url: URL
  method: string
  headers: Record<string, string>
  body: string | null
}

/** Answers a request, or returns undefined (now or later: a held request) to let the next route try. */
export type Route = (url: URL, call: FakeCall) => Response | Promise<Response | undefined> | undefined

export function fakeFetch(...routes: Route[]): { fetch: typeof fetch; calls: FakeCall[] } {
  const calls: FakeCall[] = []
  const fn: typeof fetch = async (input, init) => {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
    const call: FakeCall = {
      url: new URL(href),
      method: init?.method ?? 'GET',
      headers: Object.fromEntries(new Headers(init?.headers).entries()),
      body: typeof init?.body === 'string' ? init.body : null,
    }
    calls.push(call)
    for (const route of routes) {
      const res = await route(call.url, call)
      if (res) return res
    }
    return jsonResponse({ error: `no route for ${href}` }, 404)
  }
  return { fetch: fn, calls }
}

export interface WowheadEntry {
  fr?: unknown
  en?: unknown
}

/**
 * Wowhead nether tooltips. Ids without an entry get a generic item of level `defaultLevel`
 * ("Objet 123" / "Item 123", rare, one-handed).
 */
export function wowheadRoute(entries: Record<number, WowheadEntry> = {}, defaultLevel = 60): Route {
  return (url) => {
    if (url.hostname !== 'nether.wowhead.com') return undefined
    const m = /^\/forever\/tooltip\/item\/(\d+)$/.exec(url.pathname)
    if (!m) return jsonResponse({ error: 'Entity not found' }, 404)
    const id = Number(m[1])
    const fr = url.searchParams.get('locale') === '2'
    const entry = entries[id]
    const given = fr ? entry?.fr : entry?.en
    if (given !== undefined) return jsonResponse(given)
    return jsonResponse({
      name: fr ? `Objet ${id}` : `Item ${id}`,
      quality: 3,
      icon: `inv_test_${id}`,
      tooltip: `<table><tr><td>${fr ? 'Niveau d’objet' : 'Item Level'} <!--ilvl-->${defaultLevel}</td></tr></table>`,
      spells: [],
    })
  }
}

export const SAGEBLADE: WowheadEntry = { fr: fixture('wowhead-22383-fr.json'), en: fixture('wowhead-22383-en.json') }
export const WARDEN_STAFF: WowheadEntry = { fr: fixture('wowhead-943-fr.json'), en: fixture('wowhead-943-en.json') }

export interface TestClock extends Clock {
  advance(ms: number): void
  sleeps: number[]
}

/**
 * Starts now (the repo stamps cache rows with the real time, so the two must agree);
 * sleep() returns at once and moves the time forward.
 */
export function testClock(start = Date.now()): TestClock {
  let now = start
  const sleeps: number[] = []
  return {
    now: () => now,
    sleep: async (ms) => {
      sleeps.push(ms)
      now += ms
    },
    advance(ms) {
      now += ms
    },
    sleeps,
  }
}

export interface TestLog extends Logger {
  lines: string[]
}

export function testLog(): TestLog {
  const lines: string[] = []
  return {
    lines,
    info: (m) => void lines.push(`info ${m}`),
    warn: (m) => void lines.push(`warn ${m}`),
    error: (m) => void lines.push(`error ${m}`),
  }
}

export function testConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  return { ...loadConfig({}), ...overrides }
}

export const BATTLENET: Partial<AppConfig> = { battlenetClientId: 'client-id', battlenetClientSecret: 'client-secret' }

export function testRepo(): Repo {
  return new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
}

export function testService(opts: { config?: AppConfig; repo?: Repo; fetch: typeof fetch; clock?: TestClock; log?: TestLog }) {
  const clock = opts.clock ?? testClock()
  const log = opts.log ?? testLog()
  const repo = opts.repo ?? testRepo()
  const service = createGearService({
    config: opts.config ?? testConfig(),
    repo,
    fetch: opts.fetch,
    clock,
    log,
    pacing: { battlenet: 0, raiderio: 0, wowhead: 0 },
    autoRefresh: false,
  })
  return { service, repo, clock, log }
}

/** Battle.net: token endpoint plus the three profile documents of one character. */
export function battleNetRoute(docs: { summary?: unknown; equipment?: unknown; specializations?: unknown }, opts: { slug?: string; token?: string; expiresIn?: number } = {}): Route {
  const slug = opts.slug ?? 'esteban-delsol'
  return (url, call) => {
    if (url.href === 'https://oauth.battle.net/token' && call.method === 'POST')
      return jsonResponse({ access_token: opts.token ?? 'token-1', token_type: 'bearer', expires_in: opts.expiresIn ?? 86399 })
    if (url.hostname !== 'eu.api.blizzard.com') return undefined
    const base = `/profile/wow/character/${encodeURIComponent(slug)}`
    const doc =
      url.pathname === base
        ? docs.summary
        : url.pathname === `${base}/equipment`
          ? docs.equipment
          : url.pathname === `${base}/specializations`
            ? docs.specializations
            : undefined
    return doc === undefined ? jsonResponse({ code: 404, type: 'BLZWEBAPI00000404', detail: 'Not Found' }, 404) : jsonResponse(doc)
  }
}

export const BNET_DOCS = {
  summary: fixture('bnet-summary.json'),
  equipment: fixture('bnet-equipment.json'),
  specializations: fixture('bnet-specializations.json'),
}

// ---------------------------------------------------------------------------
// Armory directory (autocomplete and lookup). Names are invented.

export interface BattleNetCharacterDocs {
  summary?: unknown
  media?: unknown
  specializations?: unknown
  equipment?: unknown
}

export interface BattleNetGuildDocs {
  guild?: unknown
  roster?: unknown
}

const BLIZZARD_404 = () => jsonResponse({ code: 404, type: 'BLZWEBAPI00000404', detail: 'Not Found' }, 404)

/**
 * Battle.net token plus documents by slug: characters (summary, media, specializations,
 * equipment) and guilds (guild, roster). A missing document answers 404.
 */
export function battleNetDirectoryRoute(docs: {
  characters?: Record<string, BattleNetCharacterDocs>
  guilds?: Record<string, BattleNetGuildDocs>
}): Route {
  return (url, call) => {
    if (url.href === 'https://oauth.battle.net/token' && call.method === 'POST')
      return jsonResponse({ access_token: 'token-1', token_type: 'bearer', expires_in: 86399 })
    if (url.hostname !== 'eu.api.blizzard.com') return undefined
    const character = /^\/profile\/wow\/character\/([^/]+)(?:\/([a-z-]+))?$/.exec(url.pathname)
    if (character) {
      const entry = docs.characters?.[decodeURIComponent(character[1]!)]
      const part = character[2] ?? 'summary'
      const doc =
        part === 'summary'
          ? entry?.summary
          : part === 'character-media'
            ? entry?.media
            : part === 'specializations'
              ? entry?.specializations
              : part === 'equipment'
                ? entry?.equipment
                : undefined
      return doc === undefined ? BLIZZARD_404() : jsonResponse(doc)
    }
    const guild = /^\/data\/wow\/guild\/([^/]+)(\/roster)?$/.exec(url.pathname)
    if (guild) {
      const entry = docs.guilds?.[decodeURIComponent(guild[1]!)]
      const doc = guild[2] ? entry?.roster : entry?.guild
      return doc === undefined ? BLIZZARD_404() : jsonResponse(doc)
    }
    return BLIZZARD_404()
  }
}

/** A profile summary like Blizzard's, for an invented character. */
export function bnetSummary(
  name: string,
  surname: string,
  opts: {
    classId?: number
    raceId?: number
    raceName?: string
    level?: number
    faction?: 'ALLIANCE' | 'HORDE'
    rulesetId?: number
    guild?: { name: string; slug: string; id?: number } | null
  } = {},
): Record<string, unknown> {
  const summary: Record<string, unknown> = {
    id: 1000,
    name,
    surname,
    gender: { type: 'FEMALE', name: 'Femme' },
    faction: { type: opts.faction ?? 'ALLIANCE', name: opts.faction === 'HORDE' ? 'Horde' : 'Alliance' },
    race: { id: opts.raceId ?? 3, name: opts.raceName ?? 'Nain' },
    character_class: { id: opts.classId ?? 8, name: 'Mage' },
    ruleset: { id: opts.rulesetId ?? 2, name: opts.rulesetId === 1 ? 'JcJ' : 'Normal' },
    level: opts.level ?? 60,
    last_login_timestamp: 1795907303000,
    name_search: `${name} ${surname}`,
  }
  if (opts.guild !== null) {
    const guild = opts.guild ?? { name: 'Les Gardiens du Phénix', slug: 'les-gardiens-du-phénix', id: 77 }
    summary.guild = { name: guild.name, id: guild.id ?? 77, slug: guild.slug, faction: { type: 'ALLIANCE', name: 'Alliance' } }
  }
  return summary
}

export function bnetMedia(avatar: string | null): Record<string, unknown> {
  const assets = [{ key: 'inset', value: 'https://render.worldofwarcraft.com/forever-eu/character/1/1-inset.jpg' }]
  if (avatar) assets.unshift({ key: 'avatar', value: avatar })
  return { assets }
}

export function bnetGuild(
  name: string,
  opts: { faction?: 'ALLIANCE' | 'HORDE'; memberCount?: number; rulesetId?: number } = {},
): Record<string, unknown> {
  return {
    name,
    id: 77,
    slug: name.toLocaleLowerCase('fr-FR').replace(/ /g, '-'),
    faction: { type: opts.faction ?? 'ALLIANCE', name: opts.faction === 'HORDE' ? 'Horde' : 'Alliance' },
    member_count: opts.memberCount ?? 3,
    ruleset: { id: opts.rulesetId ?? 2, name: opts.rulesetId === 1 ? 'JcJ' : 'Normal' },
    roster: { href: 'https://eu.api.blizzard.com/data/wow/guild/x/roster?namespace=profile-forever-eu' },
  }
}

export function bnetRoster(members: { name: string; surname: string; classId: number; level?: number }[]): Record<string, unknown> {
  return {
    guild: { name: 'Les Gardiens du Phénix', id: 77 },
    members: members.map((m, i) => ({
      character: {
        name: m.name,
        surname: m.surname,
        slug: `${m.name}-${m.surname}`.toLocaleLowerCase('fr-FR'),
        id: 5000 + i,
        level: m.level ?? 60,
        playable_class: { id: m.classId },
        playable_race: { id: 3 },
        faction: { type: 'ALLIANCE' },
      },
      rank: i,
    })),
  }
}

/** One character of Raider.IO's site search. */
export function rioMatch(
  fullName: string,
  opts: { region?: string; realm?: string; faction?: 'alliance' | 'horde'; classId?: number; className?: string } = {},
): Record<string, unknown> {
  const className = opts.className ?? 'Mage'
  return {
    type: 'character',
    name: fullName,
    data: {
      id: 1,
      name: fullName,
      faction: opts.faction ?? 'alliance',
      region: { name: 'Europe', slug: opts.region ?? 'eu', short_name: 'EU' },
      realm: { id: 301, name: 'Normal', slug: opts.realm ?? 'normal', altSlug: opts.realm ?? 'normal', isNormalRealm: true },
      class: { id: opts.classId ?? 8, name: className, slug: className.toLowerCase() },
    },
  }
}

/** One guild of Raider.IO's site search. */
export function rioGuildMatch(
  name: string,
  opts: { region?: string; realm?: string; faction?: 'alliance' | 'horde' } = {},
): Record<string, unknown> {
  return {
    type: 'guild',
    name,
    data: {
      id: 2,
      name,
      displayName: name,
      faction: opts.faction ?? 'alliance',
      realm: { id: 301, name: 'Normal', slug: opts.realm ?? 'normal', altSlug: opts.realm ?? 'normal' },
      region: { name: 'Europe', slug: opts.region ?? 'eu', short_name: 'EU' },
    },
  }
}

/** A clock that never moves: each pacer sleep is recorded (that is the wait in the queue) and ends at once. */
export function frozenClock(start = Date.now()): TestClock {
  const sleeps: number[] = []
  return {
    now: () => start,
    sleep: async (ms) => {
      sleeps.push(ms)
    },
    advance() {
      throw new Error('a frozen clock does not move')
    },
    sleeps,
  }
}

/**
 * Raider.IO: the site search (answer per term) and light profiles by "Prénom Nom". A term or
 * name without an entry gets an empty search or Raider.IO's 400.
 */
export function raiderIoDirectoryRoute(opts: {
  search?: (term: string) => unknown
  profiles?: Record<string, unknown>
}): Route {
  return (url) => {
    if (url.hostname !== 'forever.raiderio.com') return undefined
    if (url.pathname === '/api/search') {
      const answer = opts.search?.(url.searchParams.get('term') ?? '') ?? { matches: [] }
      return answer instanceof Response ? answer : jsonResponse(answer)
    }
    if (url.pathname === '/api/v1/characters/profile') {
      const profile = opts.profiles?.[url.searchParams.get('name') ?? '']
      if (profile instanceof Response) return profile
      return profile === undefined
        ? jsonResponse({ statusCode: 400, error: 'Bad Request', message: 'Could not find requested character' }, 400)
        : jsonResponse(profile)
    }
    return jsonResponse({ error: 'not found' }, 404)
  }
}

/** A Raider.IO profile asked with fields=guild,talents. */
export function rioProfile(
  fullName: string,
  opts: { className?: string; race?: string; level?: number; faction?: 'alliance' | 'horde'; guild?: string | null; points?: number[] } = {},
): Record<string, unknown> {
  const profile: Record<string, unknown> = {
    name: fullName,
    race: opts.race ?? 'Dwarf',
    class: opts.className ?? 'Shaman',
    level: opts.level ?? 42,
    gender: 'female',
    faction: opts.faction ?? 'alliance',
    thumbnail_url: 'https://render.worldofwarcraft.com/forever-eu/character/65/123-avatar.jpg?alt=/wow/static/images/2d/avatar/3-1.jpg',
    region: 'eu',
    realm: 'Normal',
    last_crawled_at: '2026-11-29T21:56:52.727Z',
    profile_url: `https://forever.raiderio.com/characters/eu/normal/${encodeURIComponent(fullName)}`,
    talentLoadout: { spec: { id: 1, slug: 'shaman', name: 'Shaman', pointAllocation: opts.points ?? [31, 5, 15] } },
  }
  if (opts.guild !== null) profile.guild = { name: opts.guild ?? 'Les Gardiens du Phénix', realm: 'Normal' }
  return profile
}
