// HTTP routes of the armory directory: validation, rate limits, the roster-only fallback, the
// guild found from Réglages, and the background gear fetch after a character is created.
// Names are invented.

import { describe, expect, it, vi, type Mock } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createAuth } from '../../src/server/auth.ts'
import type { AppConfig } from '../../src/server/config.ts'
import { createBus } from '../../src/server/events.ts'
import { createRosterDirectory } from '../../src/server/gear/directory.ts'
import { HttpError } from '../../src/server/errors.ts'
import { createGearService } from '../../src/server/gear/index.ts'
import type { Repo } from '../../src/server/repo.ts'
import type { GearService } from '../../src/server/services.ts'
import type { LiveEvent } from '../../src/shared/types.ts'
import {
  BATTLENET,
  BNET_DOCS,
  battleNetDirectoryRoute,
  bnetGuild,
  bnetMedia,
  bnetSummary,
  fakeFetch,
  jsonResponse,
  raiderIoDirectoryRoute,
  rioMatch,
  testClock,
  testConfig,
  testLog,
  testRepo,
  wowheadRoute,
  type Route,
} from './fixtures/gear/helpers.ts'

const OFFICER = 'officer-pass'
const GUILD = { name: 'Les Gardiens du Phénix', slug: 'les-gardiens-du-phénix', memberCount: 3 }

function realGear(repo: Repo, opts: { config?: Partial<AppConfig>; before?: Route[] } = {}) {
  const http = fakeFetch(
    ...(opts.before ?? []),
    battleNetDirectoryRoute({
      characters: {
        'élodie-brûlevent': { summary: bnetSummary('Élodie', 'Brûlevent'), media: bnetMedia(null), specializations: BNET_DOCS.specializations },
        'esteban-delsol': BNET_DOCS,
      },
      guilds: { [GUILD.slug]: { guild: bnetGuild(GUILD.name, { memberCount: 3 }) } },
    }),
    raiderIoDirectoryRoute({ search: () => ({ matches: [rioMatch('Esther Nadal')] }) }),
    wowheadRoute(),
  )
  const gear = createGearService({
    config: testConfig({ ...BATTLENET, ...opts.config }),
    repo,
    fetch: http.fetch,
    clock: testClock(),
    log: testLog(),
    pacing: { battlenet: 0, raiderio: 0, raiderioSearch: 0, wowhead: 0 },
    autoRefresh: false,
  })
  return { gear, http }
}

type StubGear = GearService & { refreshSoon: Mock<(characterId: number) => void> }

/** A gear service whose refreshSoon is a spy; the directory searches the roster. */
function stubGear(repo: Repo): StubGear {
  return {
    armoryEnabled: true,
    armorySource: 'battlenet',
    fetchFromArmory: () => Promise.reject(new Error('not in this test')),
    parseImport: () => Promise.reject(new Error('not in this test')),
    directory: createRosterDirectory(repo),
    refreshSoon: vi.fn<(characterId: number) => void>(),
    shutdown: () => {},
  }
}

function setup(opts: { gear?: (repo: Repo) => GearService | null; memberCode?: string | null } = {}) {
  const repo = testRepo()
  const config = { ...testConfig(), officerPassword: OFFICER, memberCode: opts.memberCode ?? null }
  const auth = createAuth({ secret: 's3cret', officerPassword: config.officerPassword, memberCode: config.memberCode })
  const bus = createBus()
  const events: LiveEvent[] = []
  bus.on((e) => void events.push(e))
  const gear = opts.gear ? opts.gear(repo) : null
  const app = createApp({ config, repo, bus, auth, discord: null, gear })
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await app.request(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') }
  }
  const officer = async () => {
    const res = await call('POST', '/login', { password: OFFICER })
    return { cookie: res.setCookie?.split(';')[0] ?? '' }
  }
  return { repo, call, officer, events, gear }
}

const soon = () => new Date(Date.now() + 86_400_000).toISOString()
const q = (s: string) => encodeURIComponent(s)

describe('GET /api/armory/search', () => {
  it('suggests characters, without Discord ids', async () => {
    const { repo, call } = setup({ gear: (r) => realGear(r).gear })
    repo.createCharacter({ name: 'Esteban', surname: 'Delsol', class: 'MAGE', spec: 'frost', discordUserId: '123456789012345678' })
    const res = await call('GET', `/armory/search?q=${q('est')}`)
    expect(res.status).toBe(200)
    expect(res.body.map((s: { name: string; surname: string; source: string }) => `${s.name} ${s.surname} ${s.source}`)).toEqual([
      'Esteban Delsol roster',
      'Esther Nadal raiderio',
    ])
    expect(JSON.stringify(res.body)).not.toContain('123456789012345678')
    expect((await call('GET', `/armory/search?q=${q('e')}`)).body).toEqual([])
    expect((await call('GET', '/armory/search')).body).toEqual([])
  })

  it('validates the query', async () => {
    const { call } = setup({ gear: (r) => realGear(r).gear })
    const long = await call('GET', `/armory/search?q=${'a'.repeat(51)}`)
    expect(long).toMatchObject({ status: 400, body: { error: 'invalid' } })
    expect((await call('GET', '/armory/search?q=est&limit=0')).status).toBe(400)
    expect((await call('GET', '/armory/search?q=est&limit=deux')).status).toBe(400)
    expect((await call('GET', '/armory/search?q=est&limit=25')).status).toBe(200)
  })

  it('is rate-limited per client', async () => {
    const { call } = setup()
    const from = (ip: string) => ({ 'fly-client-ip': ip })
    for (let i = 0; i < 120; i++) expect((await call('GET', '/armory/search?q=al', undefined, from('203.0.113.7'))).status).toBe(200)
    const limited = await call('GET', '/armory/search?q=al', undefined, from('203.0.113.7'))
    expect(limited).toMatchObject({ status: 429, body: { error: 'rate_limited' } })
    expect(limited.body.message).toContain('réessaie dans une minute')
    expect((await call('GET', '/armory/search?q=al', undefined, from('203.0.113.8'))).status).toBe(200)
  })

  it('needs the guild code like the rest of the API', async () => {
    const { call } = setup({ memberCode: 'code' })
    expect((await call('GET', '/armory/search?q=al')).status).toBe(401)
    expect((await call('GET', '/armory/character?name=Alix&surname=Roy')).status).toBe(401)
  })

  it('searches the roster alone without the gear module', async () => {
    const { repo, call } = setup()
    repo.createCharacter({ name: 'Agnès', surname: 'Morel', class: 'PRIEST', spec: 'disc' })
    const archived = repo.createCharacter({ name: 'Agathe', surname: 'Morel', class: 'MAGE', spec: 'fire' })
    repo.updateCharacter(archived.id, { archived: true })
    const res = await call('GET', `/armory/search?q=${q('morel')}`)
    expect(res.body.map((s: { name: string; archived: boolean }) => [s.name, s.archived])).toEqual([
      ['Agnès', false],
      ['Agathe', true],
    ])
    expect((await call('GET', `/armory/character?name=Agn%C3%A8s&surname=Morel`)).body).toMatchObject({ status: 'unavailable' })
    expect((await call('GET', '/config')).body.armory).toMatchObject({ enabled: false, lookup: false, guild: null })
  })
})

describe('GET /api/armory/character', () => {
  it('returns the armory’s record of the character', async () => {
    const { call } = setup({ gear: (r) => realGear(r).gear })
    const res = await call('GET', `/armory/character?name=${q('élodie')}&surname=${q('brûlevent')}`)
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({
      status: 'found',
      character: { name: 'Élodie', surname: 'Brûlevent', class: 'MAGE', detectedSpec: 'arcane', source: 'battlenet', problem: null },
    })
    expect((await call('GET', `/armory/character?name=Gaspard&surname=Lune`)).body).toMatchObject({ status: 'not_found' })
  })

  it('refuses invalid names', async () => {
    const { call } = setup({ gear: (r) => realGear(r).gear })
    expect(await call('GET', '/armory/character?name=Al1x&surname=Roy')).toMatchObject({ status: 400, body: { error: 'invalid' } })
    expect((await call('GET', '/armory/character?name=Alix')).status).toBe(400)
    expect((await call('GET', '/armory/character?name=Alix&surname=Roy%20Martin')).status).toBe(400)
    expect((await call('GET', `/armory/character?name=Alix&surname=${'r'.repeat(51)}`)).status).toBe(400)
  })

  it('is rate-limited per client', async () => {
    const { call } = setup()
    const from = { 'fly-client-ip': '198.51.100.4' }
    for (let i = 0; i < 30; i++) expect((await call('GET', '/armory/character?name=Alix&surname=Roy', undefined, from)).status).toBe(200)
    expect((await call('GET', '/armory/character?name=Alix&surname=Roy', undefined, from)).status).toBe(429)
  })
})

describe('armory guild in Réglages', () => {
  it('is looked up when the guild name changes', async () => {
    const { call, officer, repo, events } = setup({ gear: (r) => realGear(r).gear })
    const { cookie } = await officer()
    const res = await call('PUT', '/settings', { guildName: 'Les Gardiens du Phénix', armoryGuild: { name: 'X', slug: 'x', memberCount: 1 } }, { cookie })
    expect(res.status).toBe(200)
    expect(res.body.armoryGuild).toEqual(GUILD)
    expect(repo.getSettings().armoryGuild).toEqual(GUILD)
    expect(events).toContainEqual({ type: 'settings' })
    expect((await call('GET', '/config')).body.armory).toMatchObject({ lookup: true, guild: GUILD })

    expect(res.body).toMatchObject({ armoryGuildStatus: 'found', armoryGuildError: null })

    // Not found: no guild, and Réglages can say the armory answered so.
    const other = await call('PUT', '/settings', { guildName: 'Les Veilleurs' }, { cookie })
    expect(other.body).toMatchObject({ guildName: 'Les Veilleurs', armoryGuild: null, armoryGuildStatus: 'not_found' })
  })

  it('says the lookup is still running while Blizzard has not answered', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    let asked = false
    const slow: Route = (url) => {
      if (!url.pathname.startsWith('/data/wow/guild/')) return undefined
      asked = true
      return held.then(() => undefined)
    }
    const { call, officer, repo } = setup({ gear: (r) => realGear(r, { before: [slow] }).gear })
    const { cookie } = await officer()
    const put = call('PUT', '/settings', { guildName: GUILD.name }, { cookie })
    await vi.waitFor(() => expect(asked).toBe(true))
    expect(repo.getSettings()).toMatchObject({ guildName: GUILD.name, armoryGuild: null, armoryGuildStatus: 'pending' })
    release()
    expect((await put).body).toMatchObject({ armoryGuild: GUILD, armoryGuildStatus: 'found' })
  })

  it('is not looked up again when the name stays, and a client cannot set it', async () => {
    let lookups = 0
    const counting: Route = (url) => {
      if (url.pathname.startsWith('/data/wow/guild/')) lookups += 1
      return undefined
    }
    const { call, officer, repo } = setup({ gear: (r) => realGear(r, { before: [counting] }).gear })
    const { cookie } = await officer()
    await call('PUT', '/settings', { guildName: GUILD.name }, { cookie })
    expect(lookups).toBe(1)
    const res = await call('PUT', '/settings', { guildName: GUILD.name, reminderMinutes: 30, armoryGuild: null }, { cookie })
    expect(lookups).toBe(1)
    expect(res.body).toMatchObject({ reminderMinutes: 30, armoryGuild: GUILD })
    expect(repo.getSettings().armoryGuild).toEqual(GUILD)
  })

  it('saves the new name even when Blizzard fails, without a guild, saying the armory failed (not the name)', async () => {
    const down: Route = (url) => (url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 503) : undefined)
    const { call, officer, repo, events } = setup({ gear: (r) => realGear(r, { before: [down] }).gear })
    repo.updateSettings({ armoryGuild: { name: 'Ancienne', slug: 'ancienne', memberCount: 9 } })
    const { cookie } = await officer()
    const res = await call('PUT', '/settings', { guildName: GUILD.name }, { cookie })
    expect(res.status).toBe(200)
    expect(res.body).toMatchObject({ guildName: GUILD.name, armoryGuild: null, armoryGuildStatus: 'failed' })
    expect(res.body.armoryGuildError).toContain('L’armurerie de Blizzard ne répond pas')
    expect(events).toContainEqual({ type: 'settings' })
  })

  it('records a failed check when no guild was found yet, and tells open pages', async () => {
    const down: Route = (url) => (url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 503) : undefined)
    const { call, officer, repo, events } = setup({ gear: (r) => realGear(r, { before: [down] }).gear })
    repo.updateSettings({ guildName: GUILD.name })
    const { cookie } = await officer()
    expect((await call('POST', '/armory/guild/check', undefined, { cookie })).status).toBe(502)
    expect(repo.getSettings()).toMatchObject({ armoryGuild: null, armoryGuildStatus: 'failed' })
    expect(events).toContainEqual({ type: 'settings' })
  })

  it('does not look a guild up without a Battle.net key when the name changes', async () => {
    const { call, officer } = setup({ gear: (r) => realGear(r, { config: { battlenetClientId: null, battlenetClientSecret: null } }).gear })
    const { cookie } = await officer()
    const res = await call('PUT', '/settings', { guildName: GUILD.name }, { cookie })
    expect(res.body).toMatchObject({ armoryGuild: null, armoryGuildStatus: null })
  })

  it('can be checked again by an officer', async () => {
    const { call, officer, repo } = setup({ gear: (r) => realGear(r).gear })
    repo.updateSettings({ guildName: GUILD.name })
    expect((await call('POST', '/armory/guild/check')).status).toBe(403)
    const { cookie } = await officer()
    const res = await call('POST', '/armory/guild/check', undefined, { cookie })
    expect(res).toMatchObject({ status: 200, body: { guildName: GUILD.name, armoryGuild: GUILD } })
    expect(repo.listAudit().some((a) => a.action === 'settings.armory_guild')).toBe(true)
  })

  it('reports a Blizzard failure on check, keeping the stored guild', async () => {
    const down: Route = (url) => (url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 503) : undefined)
    const { call, officer, repo } = setup({ gear: (r) => realGear(r, { before: [down] }).gear })
    repo.updateSettings({ guildName: GUILD.name, armoryGuild: GUILD })
    const { cookie } = await officer()
    const res = await call('POST', '/armory/guild/check', undefined, { cookie })
    expect(res).toMatchObject({ status: 502, body: { error: 'armory_unavailable' } })
    expect(res.body.message).toContain('L’armurerie de Blizzard')
    expect(repo.getSettings().armoryGuild).toEqual(GUILD)
  })

  it('needs a Battle.net key to check', async () => {
    const raiderIoOnly = setup({ gear: (r) => realGear(r, { config: { battlenetClientId: null, battlenetClientSecret: null } }).gear })
    const { cookie } = await raiderIoOnly.officer()
    expect(await raiderIoOnly.call('POST', '/armory/guild/check', undefined, { cookie })).toMatchObject({
      status: 503,
      body: { error: 'armory_disabled' },
    })
    const none = setup()
    const officer = await none.officer()
    expect((await none.call('POST', '/armory/guild/check', undefined, { cookie: officer.cookie })).status).toBe(503)
  })
})

describe('gear of a new character', () => {
  it('is fetched in the background after POST /characters', async () => {
    const { call, gear } = setup({ gear: stubGear })
    const res = await call('POST', '/characters', { name: 'Élodie', surname: 'Brûlevent', class: 'MAGE', spec: 'arcane' })
    expect(res.status).toBe(201)
    expect((gear as StubGear).refreshSoon).toHaveBeenCalledWith(res.body.id)
  })

  it('is fetched after a sign-up that created the character, only then', async () => {
    const { call, gear, repo } = setup({ gear: stubGear })
    const refreshSoon = (gear as StubGear).refreshSoon
    const raid = repo.createRaid({ title: 'Ony', instance: 'ony', startsAt: soon() })
    const first = await call('POST', `/raids/${raid.id}/signups`, {
      character: { name: 'Élodie', surname: 'Brûlevent', class: 'MAGE', spec: 'arcane' },
      status: 'confirmed',
    })
    expect(first.status).toBe(201)
    expect(refreshSoon).toHaveBeenCalledTimes(1)
    expect(refreshSoon).toHaveBeenCalledWith(first.body.signup.characterId)
    // The same player signing up again: the character exists, nothing to fetch.
    await call('POST', `/raids/${raid.id}/signups`, {
      character: { name: 'Élodie', surname: 'Brûlevent', class: 'MAGE', spec: 'arcane' },
      status: 'late',
    })
    const existing = repo.createCharacter({ name: 'Brune', surname: 'Ollier', class: 'DRUID', spec: 'feral' })
    await call('POST', `/raids/${raid.id}/signups`, { characterId: existing.id, status: 'confirmed' })
    expect(refreshSoon).toHaveBeenCalledTimes(1)
  })

  it('is fetched after a sign-up gave a roster character its surname: the armory can find it now', async () => {
    const { call, gear, repo } = setup({ gear: stubGear })
    const refreshSoon = (gear as StubGear).refreshSoon
    const raid = repo.createRaid({ title: 'Ony', instance: 'ony', startsAt: soon() })
    const surnameless = repo.createCharacter({ name: 'Brune', class: 'DRUID', spec: 'feral' })
    const res = await call('POST', `/raids/${raid.id}/signups`, {
      character: { name: 'Brune', surname: 'Ollier', class: 'DRUID', spec: 'feral' },
      status: 'confirmed',
    })
    expect(res.body.signup.characterId).toBe(surnameless.id)
    expect(repo.getCharacter(surnameless.id)?.surname).toBe('Ollier')
    expect(refreshSoon).toHaveBeenCalledWith(surnameless.id)
  })

  it('starts no cooldown when the armory refused before asking (queue full)', async () => {
    const { call, gear, repo } = setup({ gear: stubGear })
    const asked: unknown[] = []
    gear!.fetchFromArmory = (_c, opts) => {
      asked.push(opts)
      return Promise.reject(new HttpError(503, 'armory_busy', 'L’armurerie de Blizzard : trop de demandes en attente, réessaie dans une minute.'))
    }
    const esteban = repo.createCharacter({ name: 'Esteban', surname: 'Delsol', class: 'MAGE', spec: 'frost' })
    expect(await call('POST', `/characters/${esteban.id}/gear/refresh`)).toMatchObject({ status: 503, body: { error: 'armory_busy' } })
    expect((await call('POST', `/characters/${esteban.id}/gear/refresh`)).status).toBe(503)
    // Its wait in the queue is bounded too.
    expect(asked).toEqual([{ maxWaitMs: 30_000 }, { maxWaitMs: 30_000 }])
  })

  it('leaves the manual refresh and its cooldown working', async () => {
    const { call, repo } = setup({ gear: (r) => realGear(r).gear })
    const esteban = repo.createCharacter({ name: 'Esteban', surname: 'Delsol', class: 'MAGE', spec: 'frost' })
    const first = await call('POST', `/characters/${esteban.id}/gear/refresh`)
    expect(first).toMatchObject({ status: 200, body: { gearSource: 'armory' } })
    expect((await call('POST', `/characters/${esteban.id}/gear/refresh`)).status).toBe(429)
  })
})
