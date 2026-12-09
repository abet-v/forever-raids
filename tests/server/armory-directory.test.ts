// Armory directory with a fake network: suggestions (roster, guild roster, Raider.IO), their
// caches and failures, character lookups, guild resolution and the background gear fetch of a
// new character. Names are invented.

import { describe, expect, it, vi } from 'vitest'
import type { AppConfig } from '../../src/server/config.ts'
import { HttpError } from '../../src/server/errors.ts'
import { syncArmoryGuild } from '../../src/server/gear/directory.ts'
import { createGearService } from '../../src/server/gear/index.ts'
import type { Repo } from '../../src/server/repo.ts'
import type { ArmoryGuild, ArmoryLookup } from '../../src/shared/types.ts'
import {
  BATTLENET,
  BNET_DOCS,
  battleNetDirectoryRoute,
  battleNetRoute,
  bnetGuild,
  bnetMedia,
  bnetRoster,
  bnetSummary,
  fakeFetch,
  frozenClock,
  jsonResponse,
  raiderIoDirectoryRoute,
  rioGuildMatch,
  rioMatch,
  rioProfile,
  testClock,
  testConfig,
  testLog,
  testRepo,
  wowheadRoute,
  type BattleNetCharacterDocs,
  type BattleNetGuildDocs,
  type Route,
  type TestClock,
} from './fixtures/gear/helpers.ts'

const MINUTE = 60_000
const GUILD: ArmoryGuild = { name: 'Les Gardiens du Phénix', slug: 'les-gardiens-du-phénix', memberCount: 3 }
const AVATAR = 'https://render.worldofwarcraft.com/forever-eu/character/12/345-avatar.jpg'

interface SetupOptions {
  config?: Partial<AppConfig>
  characters?: Record<string, BattleNetCharacterDocs>
  guilds?: Record<string, BattleNetGuildDocs>
  search?: (term: string) => unknown
  profiles?: Record<string, unknown>
  /** Routes tried before the fakes above (failures, delays). */
  before?: Route[]
  armoryGuild?: ArmoryGuild | null
  searchBudgetMs?: number
  lookupBudgetMs?: number
  /** Production pacing instead of none (ms between requests, per host). */
  pacing?: { battlenet?: number; raiderio?: number; raiderioSearch?: number }
  clock?: TestClock
}

function setup(opts: SetupOptions = {}) {
  const http = fakeFetch(
    ...(opts.before ?? []),
    battleNetDirectoryRoute({ characters: opts.characters, guilds: opts.guilds }),
    raiderIoDirectoryRoute({ search: opts.search, profiles: opts.profiles }),
    wowheadRoute(),
  )
  const repo = testRepo()
  const clock = opts.clock ?? testClock()
  const log = testLog()
  const updated: number[] = []
  const service = createGearService({
    config: testConfig({ ...BATTLENET, ...opts.config }),
    repo,
    fetch: http.fetch,
    clock,
    log,
    pacing: { battlenet: 0, raiderio: 0, raiderioSearch: 0, wowhead: 0, ...opts.pacing },
    autoRefresh: false,
    searchBudgetMs: opts.searchBudgetMs,
    lookupBudgetMs: opts.lookupBudgetMs,
    onCharacterUpdated: (id) => void updated.push(id),
  })
  if (opts.armoryGuild !== null) repo.updateSettings({ guildName: GUILD.name, armoryGuild: opts.armoryGuild ?? GUILD })
  const calls = (host: string, path?: string) =>
    http.calls.filter((c) => c.url.hostname === host && (path == null || decodeURIComponent(c.url.pathname) === path)).length
  return { http, repo, clock, log, service, directory: service.directory, updated, calls }
}

const GUILD_ROSTER = bnetRoster([
  { name: 'Esteban', surname: 'Delsol', classId: 8, level: 58 },
  { name: 'Estève', surname: 'Nadal', classId: 5 },
  { name: 'Brune', surname: 'Ollier', classId: 11 },
])

const RIO_EST = {
  matches: [
    rioMatch('Esteban Delsol'),
    rioMatch('Estève Nadal', { classId: 5, className: 'Priest' }),
    rioMatch('Estelle Garnier', { classId: 9, className: 'Warlock' }),
    rioMatch('Esther Brune', { region: 'us' }),
    rioMatch('Esther Calvet', { realm: 'pvp' }),
    rioMatch('Esther Dorval', { faction: 'horde' }),
    { type: 'guild', name: 'Esthètes', data: { name: 'Esthètes' } },
  ],
}

function addEsteban(repo: Repo, extra: { archived?: boolean } = {}) {
  const c = repo.createCharacter({ name: 'Esteban', surname: 'Delsol', class: 'MAGE', spec: 'frost' })
  return extra.archived ? repo.updateCharacter(c.id, { archived: true }) : c
}

const found = (res: ArmoryLookup) => {
  if (res.status !== 'found') throw new Error(`expected a character, got ${JSON.stringify(res)}`)
  return res.character
}

describe('armory directory: suggestions', () => {
  function searchSetup(extra: SetupOptions = {}) {
    return setup({
      guilds: { [GUILD.slug]: { guild: bnetGuild(GUILD.name), roster: GUILD_ROSTER } },
      search: (term) => (term.startsWith('est') ? RIO_EST : { matches: [] }),
      ...extra,
    })
  }

  it('lists the roster, then guild members, then Raider.IO, one line per character', async () => {
    const { directory, repo, http } = searchSetup()
    const esteban = addEsteban(repo)
    repo.createCharacter({ name: 'Estelle', class: 'PRIEST', spec: 'disc', discordUserId: '123456789012345678' })
    const list = await directory.search('est')
    expect(list.map((s) => [`${s.name} ${s.surname ?? ''}`.trim(), s.source])).toEqual([
      ['Esteban Delsol', 'roster'],
      ['Estelle', 'roster'],
      ['Estève Nadal', 'guild'],
      ['Estelle Garnier', 'raiderio'],
    ])
    expect(list[0]).toEqual({
      name: 'Esteban',
      surname: 'Delsol',
      class: 'MAGE',
      level: 58,
      inGuild: true,
      characterId: esteban.id,
      archived: false,
      source: 'roster',
    })
    expect(list[2]).toMatchObject({ class: 'PRIEST', level: 60, inGuild: true, characterId: null })
    expect(list[3]).toMatchObject({ class: 'WARLOCK', level: null, inGuild: false, characterId: null })
    // Never a Discord id in a suggestion.
    expect(JSON.stringify(list)).not.toContain('123456789012345678')
    const search = http.calls.find((c) => c.url.pathname === '/api/search')
    expect(search?.url.searchParams.get('term')).toBe('est')
  })

  it('ranks archived roster characters last', async () => {
    const { directory, repo } = searchSetup()
    addEsteban(repo, { archived: true })
    const list = await directory.search('est')
    expect(list.at(-1)).toMatchObject({ name: 'Esteban', source: 'roster', archived: true, inGuild: true })
  })

  it('asks Raider.IO from three letters on, with the typed words', async () => {
    const { directory, calls, http } = searchSetup()
    await directory.search('es')
    expect(calls('forever.raiderio.com')).toBe(0)
    await directory.search('  Est-D ')
    expect(http.calls.find((c) => c.url.pathname === '/api/search')?.url.searchParams.get('term')).toBe('est d')
  })

  it('keeps a Raider.IO answer 10 minutes per query, accents aside', async () => {
    const { directory, calls, clock } = searchSetup()
    await directory.search('est')
    await directory.search('EST')
    await directory.search('ést')
    expect(calls('forever.raiderio.com')).toBe(1)
    await directory.search('este')
    expect(calls('forever.raiderio.com')).toBe(2)
    clock.advance(10 * MINUTE)
    await directory.search('est')
    expect(calls('forever.raiderio.com')).toBe(3)
  })

  it('asks the guild roster once per 30 minutes', async () => {
    const { directory, calls, clock } = searchSetup()
    const roster = () => calls('eu.api.blizzard.com', `/data/wow/guild/${GUILD.slug}/roster`)
    await Promise.all([directory.search('bru'), directory.search('brun')])
    await directory.search('ollier')
    expect(roster()).toBe(1)
    clock.advance(30 * MINUTE)
    expect((await directory.search('brune')).map((s) => s.source)).toEqual(['guild'])
    expect(roster()).toBe(2)
  })

  it('serves a guild roster up to 6 hours old while Blizzard fails, and logs it once', async () => {
    let down = false
    const { directory, calls, clock, log } = searchSetup({
      before: [(url) => (down && url.pathname.endsWith('/roster') ? jsonResponse({}, 503) : undefined)],
    })
    const roster = () => calls('eu.api.blizzard.com', `/data/wow/guild/${GUILD.slug}/roster`)
    const sources = async (q: string) => (await directory.search(q)).map((s) => s.source)
    expect(await sources('brune')).toEqual(['guild'])

    down = true
    clock.advance(31 * MINUTE)
    expect(await sources('brune')).toEqual(['guild'])
    const asked = roster()
    // Not asked again on the next keystroke.
    expect(await sources('brune o')).toEqual(['guild'])
    expect(roster()).toBe(asked)
    expect(log.lines.filter((l) => l.includes('guild roster'))).toHaveLength(1)

    clock.advance(6 * 60 * MINUTE)
    expect(await sources('brune')).toEqual([])

    down = false
    clock.advance(2 * MINUTE)
    expect(await sources('brune')).toEqual(['guild'])
    expect(log.lines.some((l) => l.includes('guild roster (battle.net) answers again'))).toBe(true)
  })

  it('leaves out Raider.IO when it fails, logging it once', async () => {
    const { directory, repo, log } = searchSetup({ search: () => jsonResponse({ error: 'down' }, 500) })
    addEsteban(repo)
    expect((await directory.search('est')).map((s) => s.source)).toEqual(['roster', 'guild'])
    expect((await directory.search('esteb')).map((s) => s.source)).toEqual(['roster'])
    expect(log.lines.filter((l) => l.includes('raider.io search'))).toHaveLength(1)
  })

  it('does not wait for a slow source, whose answer still fills the cache', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const { directory, repo, calls } = searchSetup({
      searchBudgetMs: 20,
      before: [(url) => (url.pathname === '/api/search' ? held.then(() => jsonResponse(RIO_EST)) : undefined)],
    })
    addEsteban(repo)
    const started = Date.now()
    expect((await directory.search('est')).map((s) => s.source)).toEqual(['roster', 'guild'])
    expect(Date.now() - started).toBeLessThan(1000)
    release()
    await vi.waitFor(async () => expect((await directory.search('est')).map((s) => s.source)).toEqual(['roster', 'guild', 'raiderio']))
    expect(calls('forever.raiderio.com')).toBe(1)
  })

  it('skips the guild roster without an armory guild or a Battle.net key', async () => {
    const noGuild = searchSetup({ armoryGuild: null })
    await noGuild.directory.search('brune')
    expect(noGuild.calls('eu.api.blizzard.com')).toBe(0)

    const raiderIoOnly = searchSetup({ config: { battlenetClientId: null, battlenetClientSecret: null } })
    expect(raiderIoOnly.directory.enabled).toBe(true)
    expect((await raiderIoOnly.directory.search('est')).map((s) => s.source)).toEqual(['raiderio', 'raiderio', 'raiderio'])
    expect(raiderIoOnly.calls('eu.api.blizzard.com') + raiderIoOnly.calls('oauth.battle.net')).toBe(0)
  })

  it('without any armory, searches the roster alone and asks nothing', async () => {
    const { directory, repo, http } = searchSetup({ config: { battlenetClientId: null, battlenetClientSecret: null, raiderIoFallback: false } })
    addEsteban(repo)
    expect(directory.enabled).toBe(false)
    expect((await directory.search('est')).map((s) => s.source)).toEqual(['roster'])
    expect(await directory.lookup('Esteban', 'Delsol')).toMatchObject({ status: 'unavailable' })
    expect(await directory.resolveGuild(GUILD.name)).toBeNull()
    expect(http.calls).toHaveLength(0)
  })

  it('returns nothing below two letters and 25 suggestions at most', async () => {
    const { directory, repo } = searchSetup({ armoryGuild: null })
    for (let i = 0; i < 30; i++) repo.createCharacter({ name: `Al${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}`, class: 'MAGE', spec: 'fire' })
    expect(await directory.search('a')).toEqual([])
    expect(await directory.search('al')).toHaveLength(10)
    expect(await directory.search('al', { limit: 50 })).toHaveLength(25)
  })
})

describe('armory directory: lookup with Battle.net', () => {
  const SLUG = 'élodie-brûlevent'
  const docs = (summary: Record<string, unknown> = bnetSummary('Élodie', 'Brûlevent')): BattleNetCharacterDocs => ({
    summary,
    media: bnetMedia(AVATAR),
    specializations: BNET_DOCS.specializations,
    equipment: BNET_DOCS.equipment,
  })

  it('maps the character, its spec and its portrait, without the gear', async () => {
    const { directory, http } = setup({ characters: { [SLUG]: docs() } })
    const res = await directory.lookup('élodie', 'BRÛLEVENT')
    expect(res).toEqual({
      status: 'found',
      character: {
        name: 'Élodie',
        surname: 'Brûlevent',
        class: 'MAGE',
        level: 60,
        race: 'Nain',
        faction: 'Alliance',
        guild: { name: 'Les Gardiens du Phénix', slug: 'les-gardiens-du-phénix' },
        inGuild: true,
        detectedSpec: 'arcane',
        avatarUrl: AVATAR,
        characterId: null,
        source: 'battlenet',
        problem: null,
        problemMessage: null,
      },
    })
    expect(http.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      'POST /token',
      'GET /profile/wow/character/%C3%A9lodie-br%C3%BBlevent',
      'GET /profile/wow/character/%C3%A9lodie-br%C3%BBlevent/character-media',
      'GET /profile/wow/character/%C3%A9lodie-br%C3%BBlevent/specializations',
    ])
  })

  it('keeps an answer 5 minutes, and reads roster membership on each call', async () => {
    const { directory, repo, http, clock } = setup({ characters: { [SLUG]: docs() } })
    await Promise.all([directory.lookup('Élodie', 'Brûlevent'), directory.lookup('Élodie', 'Brûlevent')])
    const asked = http.calls.length
    expect(asked).toBe(4)
    const created = repo.createCharacter({ name: 'Élodie', surname: 'Brûlevent', class: 'MAGE', spec: 'arcane' })
    expect(found(await directory.lookup('Élodie', 'Brûlevent')).characterId).toBe(created.id)
    expect(http.calls).toHaveLength(asked)
    clock.advance(5 * MINUTE)
    await directory.lookup('Élodie', 'Brûlevent')
    expect(http.calls.length).toBeGreaterThan(asked)
  })

  it('tells guild members apart by armory slug, or by guild name without an armory guild', async () => {
    const other = bnetSummary('Élodie', 'Brûlevent', { guild: { name: 'Les Veilleurs', slug: 'les-veilleurs' } })
    const outsider = setup({ characters: { [SLUG]: docs(other) } })
    expect(found(await outsider.directory.lookup('Élodie', 'Brûlevent')).inGuild).toBe(false)

    const byName = setup({ characters: { [SLUG]: docs() }, armoryGuild: null })
    byName.repo.updateSettings({ guildName: 'les gardiens du phénix' })
    expect(found(await byName.directory.lookup('Élodie', 'Brûlevent')).inGuild).toBe(true)

    const guildless = setup({ characters: { [SLUG]: docs(bnetSummary('Élodie', 'Brûlevent', { guild: null })) } })
    expect(found(await guildless.directory.lookup('Élodie', 'Brûlevent'))).toMatchObject({ guild: null, inGuild: false })
  })

  it('explains why a character of the other faction or ruleset cannot raid', async () => {
    const horde = setup({ characters: { [SLUG]: docs(bnetSummary('Élodie', 'Brûlevent', { faction: 'HORDE', raceId: 2, raceName: 'Orc' })) } })
    const h = found(await horde.directory.lookup('Élodie', 'Brûlevent'))
    expect(h).toMatchObject({ faction: 'Horde', race: 'Orc', problem: 'wrong_faction' })
    expect(h.problemMessage).toBe(
      'Élodie Brûlevent est de la Horde, alors que la guilde est de l’Alliance : ce personnage ne peut pas raider avec elle.',
    )

    const pvp = setup({ characters: { [SLUG]: docs(bnetSummary('Élodie', 'Brûlevent', { rulesetId: 1 })) } })
    const p = found(await pvp.directory.lookup('Élodie', 'Brûlevent'))
    expect(p.problem).toBe('wrong_ruleset')
    expect(p.problemMessage).toBe(
      'Sur l’armurerie, Élodie Brûlevent joue en mode JcJ, pas en mode Normal comme la guilde : ce personnage ne peut pas raider avec elle.',
    )
  })

  it('stands without the portrait and the talents', async () => {
    const { directory, log } = setup({
      characters: { [SLUG]: { summary: bnetSummary('Élodie', 'Brûlevent') } },
      before: [(url) => (url.pathname.endsWith('/character-media') ? jsonResponse({}, 503) : undefined)],
    })
    expect(found(await directory.lookup('Élodie', 'Brûlevent'))).toMatchObject({ class: 'MAGE', avatarUrl: null, detectedSpec: null })
    expect(log.lines.some((l) => l.startsWith('warn lookup of Élodie Brûlevent'))).toBe(true)
  })

  it('says how to make a missing character visible', async () => {
    const { directory } = setup()
    const res = await directory.lookup('Élodie', 'Brûlevent')
    expect(res.status).toBe('not_found')
    expect(res.status !== 'found' && res.message).toContain('Élodie Brûlevent est introuvable sur l’armurerie')
    expect(res.status !== 'found' && res.message).toContain('niveau 10')
    expect(res.status !== 'found' && res.message).toContain('Sites et applications communautaires')
  })

  it('is unavailable while Blizzard fails, and asks again afterwards', async () => {
    let down = true
    const { directory, clock } = setup({
      characters: { [SLUG]: docs() },
      before: [(url) => (down && url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 503) : undefined)],
    })
    const res = await directory.lookup('Élodie', 'Brûlevent')
    expect(res).toEqual({
      status: 'unavailable',
      // What happened and when to try again; each caller says what to do meanwhile.
      message: 'L’armurerie de Blizzard ne répond pas pour le moment. Réessaie dans quelques minutes.',
    })
    down = false
    clock.advance(2 * MINUTE)
    expect((await directory.lookup('Élodie', 'Brûlevent')).status).toBe('found')
  })

  it('is unavailable when Blizzard refuses the key', async () => {
    const { directory } = setup({ before: [(url) => (url.pathname === '/token' ? jsonResponse({ error: 'invalid_client' }, 401) : undefined)] })
    const res = await directory.lookup('Élodie', 'Brûlevent')
    expect(res.status).toBe('unavailable')
    expect(res.status !== 'found' && res.message).toContain('BNET_CLIENT_ID')
  })

  it('refuses names that are not character names, without asking', async () => {
    const { directory, http } = setup()
    expect(await directory.lookup('Él0die', 'Brûlevent')).toMatchObject({ status: 'not_found' })
    expect(await directory.lookup('Élodie', '')).toMatchObject({ status: 'not_found' })
    expect(http.calls).toHaveLength(0)
  })
})

describe('armory directory: lookup with Raider.IO', () => {
  const RAIDERIO_ONLY = { battlenetClientId: null, battlenetClientSecret: null, raiderIoFallback: true }

  it('maps the light profile', async () => {
    const { directory, http } = setup({
      config: RAIDERIO_ONLY,
      profiles: { 'Mélusine Ardent': rioProfile('Mélusine Ardent', { race: 'Night Elf', guild: 'LES GARDIENS DU PHÉNIX' }) },
    })
    expect(await directory.lookup('Mélusine', 'Ardent')).toEqual({
      status: 'found',
      character: {
        name: 'Mélusine',
        surname: 'Ardent',
        class: 'SHAMAN',
        level: 42,
        race: 'Elfe de la nuit',
        faction: 'Alliance',
        guild: { name: 'LES GARDIENS DU PHÉNIX', slug: null },
        inGuild: true,
        detectedSpec: 'ele',
        avatarUrl: 'https://render.worldofwarcraft.com/forever-eu/character/65/123-avatar.jpg?alt=/wow/static/images/2d/avatar/3-1.jpg',
        characterId: null,
        source: 'raiderio',
        problem: null,
        problemMessage: null,
      },
    })
    expect(http.calls.map((c) => c.url.href)).toEqual([
      'https://forever.raiderio.com/api/v1/characters/profile?region=eu&realm=normal&name=M%C3%A9lusine%20Ardent&fields=guild,talents',
    ])
  })

  it('reports the other faction, an unknown character and a failure', async () => {
    const { directory } = setup({
      config: RAIDERIO_ONLY,
      profiles: {
        'Mélusine Ardent': rioProfile('Mélusine Ardent', { faction: 'horde', race: 'Troll', guild: null }),
        'Ondine Pratt': jsonResponse({ error: 'boom' }, 500),
      },
    })
    expect(found(await directory.lookup('Mélusine', 'Ardent'))).toMatchObject({ problem: 'wrong_faction', guild: null, inGuild: false, race: 'Troll' })
    const missing = await directory.lookup('Gaspard', 'Lune')
    expect(missing.status).toBe('not_found')
    expect(missing.status !== 'found' && missing.message).toContain('Raider.IO ne connaît pas Gaspard Lune')
    const failed = await directory.lookup('Ondine', 'Pratt')
    expect(failed.status).toBe('unavailable')
    expect(failed.status !== 'found' && failed.message).toContain('Raider.IO ne répond pas')
  })

  it('tells a character of another ruleset from an unknown one, through the search', async () => {
    const { directory, calls } = setup({
      config: RAIDERIO_ONLY,
      search: (term) =>
        term === 'Gaspard Lune'
          ? {
              matches: [
                rioMatch('Gaspard Lunel'),
                rioMatch('Gaspard Lune', { region: 'us' }),
                rioMatch('Gaspard Lune', { realm: 'pvp', classId: 1, className: 'Warrior' }),
              ],
            }
          : term === 'Ondine Pratt'
            ? jsonResponse({ error: 'boom' }, 500)
            : { matches: [] },
    })
    const pvp = found(await directory.lookup('Gaspard', 'Lune'))
    expect(pvp).toMatchObject({
      name: 'Gaspard',
      surname: 'Lune',
      class: 'WARRIOR',
      level: null,
      faction: 'Alliance',
      source: 'raiderio',
      problem: 'wrong_ruleset',
      characterId: null,
    })
    expect(pvp.problemMessage).toContain('joue en mode JcJ, pas en mode Normal')
    // Not on the search either, or the search fails: unknown, as before.
    expect((await directory.lookup('Brune', 'Ollier')).status).toBe('not_found')
    expect((await directory.lookup('Ondine', 'Pratt')).status).toBe('not_found')
    // One search for the other rulesets per name, and for an unknown name one more for its
    // spelling with accents (same name, accents aside: none here).
    expect(calls('forever.raiderio.com', '/api/search')).toBe(5)
    // The answer is cached with the lookup.
    await directory.lookup('Gaspard', 'Lune')
    expect(calls('forever.raiderio.com', '/api/search')).toBe(5)
  })
})

describe('armory directory: guild', () => {
  it('falls back on the slug it asked when Blizzard gives none', async () => {
    const { slug: _, ...noSlug } = bnetGuild(GUILD.name)
    const { directory } = setup({ guilds: { [GUILD.slug]: { guild: noSlug } } })
    expect(await directory.resolveGuild(GUILD.name)).toEqual(GUILD)
  })

  it('resolves a guild name to Blizzard’s spelling, slug and size', async () => {
    const { directory, http } = setup({ guilds: { [GUILD.slug]: { guild: bnetGuild('Les Gardiens du Phénix', { memberCount: 28 }) } } })
    expect(await directory.resolveGuild('  les gardiens   du PHÉNIX ')).toEqual({ ...GUILD, memberCount: 28 })
    expect(http.calls.at(-1)?.url.pathname).toBe('/data/wow/guild/les-gardiens-du-ph%C3%A9nix')
  })

  it('tries two slugs at most for a name with an apostrophe, and keeps Blizzard’s', async () => {
    const { directory, calls } = setup({ guilds: { 'l-ordre-d-azur': { guild: { ...bnetGuild('L’Ordre d’Azur'), slug: 'l-ordre-d-azur' } } } })
    expect(await directory.resolveGuild('L’Ordre d’Azur')).toEqual({ name: 'L’Ordre d’Azur', slug: 'l-ordre-d-azur', memberCount: 3 })
    expect(await directory.resolveGuild('L’Ordre d’Ombre')).toBeNull()
    expect(calls('eu.api.blizzard.com')).toBe(4)
  })

  it('ignores a guild of the other faction or ruleset', async () => {
    const { directory, log } = setup({
      guilds: {
        'les-veilleurs': { guild: bnetGuild('Les Veilleurs', { faction: 'HORDE' }) },
        'les-duellistes': { guild: bnetGuild('Les Duellistes', { rulesetId: 1 }) },
      },
    })
    expect(await directory.resolveGuild('Les Veilleurs')).toBeNull()
    expect(await directory.resolveGuild('Les Duellistes')).toBeNull()
    expect(log.lines.filter((l) => l.includes(': ignored'))).toHaveLength(2)
  })

  it('throws a French error when Blizzard fails, and needs a Battle.net key', async () => {
    const { directory } = setup({ before: [(url) => (url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 503) : undefined)] })
    const err = await directory.resolveGuild(GUILD.name).catch((e: unknown) => e)
    expect(err).toBeInstanceOf(HttpError)
    expect(err).toMatchObject({ code: 'armory_unavailable' })

    const keyless = setup({ config: { battlenetClientId: null, battlenetClientSecret: null }, guilds: { [GUILD.slug]: { guild: bnetGuild(GUILD.name) } } })
    expect(await keyless.directory.resolveGuild(GUILD.name)).toBeNull()
    expect(keyless.http.calls).toHaveLength(0)
  })

  it('stores what it finds for the guild name of Réglages', async () => {
    const { directory, repo } = setup({ armoryGuild: null, guilds: { [GUILD.slug]: { guild: bnetGuild(GUILD.name, { memberCount: 5 }) } } })
    repo.updateSettings({ guildName: GUILD.name })
    expect(await syncArmoryGuild(repo, directory)).toMatchObject({ changed: true, settings: { armoryGuild: { ...GUILD, memberCount: 5 } } })
    expect(repo.getSettings().armoryGuild).toEqual({ ...GUILD, memberCount: 5 })
    expect((await syncArmoryGuild(repo, directory)).changed).toBe(false)
    repo.updateSettings({ guildName: 'Les Veilleurs' })
    expect(await syncArmoryGuild(repo, directory)).toMatchObject({ changed: true, settings: { armoryGuild: null } })
  })

  it('stores nothing when the name changed during the lookup', async () => {
    const { repo } = setup({ armoryGuild: null })
    repo.updateSettings({ guildName: GUILD.name })
    const slow = {
      resolveGuild: async () => {
        repo.updateSettings({ guildName: 'Les Veilleurs' })
        return GUILD
      },
    }
    expect(await syncArmoryGuild(repo, slow)).toMatchObject({ changed: false, settings: { guildName: 'Les Veilleurs', armoryGuild: null } })
  })
})

describe('background gear fetch of a new character', () => {
  function refreshSetup(extra: { before?: Route[]; config?: Partial<AppConfig> } = {}) {
    const http = fakeFetch(...(extra.before ?? []), battleNetRoute(BNET_DOCS), wowheadRoute())
    const repo = testRepo()
    const log = testLog()
    const updated: number[] = []
    const service = createGearService({
      config: testConfig({ ...BATTLENET, ...extra.config }),
      repo,
      fetch: http.fetch,
      clock: testClock(),
      log,
      pacing: { battlenet: 0, raiderio: 0, raiderioSearch: 0, wowhead: 0 },
      autoRefresh: false,
      onCharacterUpdated: (id) => void updated.push(id),
    })
    const summaries = () => http.calls.filter((c) => c.url.pathname === '/profile/wow/character/esteban-delsol').length
    return { http, repo, log, service, updated, summaries }
  }

  it('stores the gear quietly and tells open pages', async () => {
    const { service, repo, updated } = refreshSetup()
    const esteban = addEsteban(repo)
    service.refreshSoon(esteban.id)
    await vi.waitFor(() => expect(repo.getCharacter(esteban.id)?.gearSource).toBe('armory'))
    expect(repo.getCharacter(esteban.id)).toMatchObject({ level: 60, race: 'Éolide de l’Ordre suprême' })
    expect(updated).toEqual([esteban.id])
    expect(repo.listAudit().some((a) => a.action === 'character.gear')).toBe(false)
  })

  it('shares one fetch with any refresh of the same character in progress', async () => {
    const { service, repo, summaries } = refreshSetup()
    const esteban = addEsteban(repo)
    service.refreshSoon(esteban.id)
    service.refreshSoon(esteban.id)
    const manual = await service.fetchFromArmory(esteban)
    expect(manual.source).toBe('armory')
    await vi.waitFor(() => expect(repo.getCharacter(esteban.id)?.gearSource).toBe('armory'))
    expect(summaries()).toBe(1)
  })

  it('leaves alone characters it cannot or need not fetch', async () => {
    const { service, repo, http } = refreshSetup()
    const surnameless = repo.createCharacter({ name: 'Brune', class: 'DRUID', spec: 'feral' })
    const archived = addEsteban(repo, { archived: true })
    service.refreshSoon(surnameless.id)
    service.refreshSoon(archived.id)
    service.refreshSoon(9999)
    const keyless = refreshSetup({ config: { battlenetClientId: null, battlenetClientSecret: null, raiderIoFallback: false } })
    const other = addEsteban(keyless.repo)
    keyless.service.refreshSoon(other.id)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(http.calls).toHaveLength(0)
    expect(keyless.http.calls).toHaveLength(0)

    // Gear fetched minutes ago is fresh enough.
    const fresh = refreshSetup()
    const c = addEsteban(fresh.repo)
    await fresh.service.fetchFromArmory(c).then((g) => fresh.repo.setGear(c.id, g))
    const count = fresh.http.calls.length
    fresh.service.refreshSoon(c.id)
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(fresh.http.calls).toHaveLength(count)
  })

  it('only logs failures', async () => {
    const missing = refreshSetup({ before: [(url) => (url.pathname.startsWith('/profile/') ? jsonResponse({}, 404) : undefined)] })
    const a = addEsteban(missing.repo)
    missing.service.refreshSoon(a.id)
    await vi.waitFor(() => expect(missing.log.lines).toContain('info Esteban Delsol is not on the armory yet: no gear for now'))
    expect(missing.repo.getCharacter(a.id)?.gearSource).toBeNull()
    expect(missing.updated).toEqual([])

    const wrongClass = refreshSetup()
    const b = wrongClass.repo.createCharacter({ name: 'Esteban', surname: 'Delsol', class: 'WARRIOR', spec: 'prot' })
    wrongClass.service.refreshSoon(b.id)
    await vi.waitFor(() => expect(wrongClass.log.lines.some((l) => l.startsWith('warn gear of the new character Esteban Delsol'))).toBe(true))
    expect(wrongClass.repo.getCharacter(b.id)?.gearSource).toBeNull()
  })
})

describe('armory directory: under load (one shared Battle.net queue, 2 requests a second)', () => {
  /** Battle.net knows every character asked: summary, portrait and talents. */
  const everyone: Route = (url) => {
    if (url.hostname !== 'eu.api.blizzard.com') return undefined
    const m = /^\/profile\/wow\/character\/([^/]+)(?:\/([a-z-]+))?$/.exec(url.pathname)
    if (!m) return undefined
    const [name = '', surname = ''] = decodeURIComponent(m[1]!).split('-')
    const cap = (s: string) => s.charAt(0).toLocaleUpperCase('fr-FR') + s.slice(1)
    const part = m[2] ?? 'summary'
    if (part === 'summary') return jsonResponse(bnetSummary(cap(name), cap(surname)))
    if (part === 'character-media') return jsonResponse(bnetMedia(AVATAR))
    if (part === 'specializations') return jsonResponse(BNET_DOCS.specializations)
    return undefined
  }
  const letters = 'abcdefghijklmnopqrstuvwxyz'
  const botName = (i: number) => `Bot${letters[i % 26]}${letters[Math.floor(i / 26) % 26]}`

  it('answers a flood of lookups at once past a few seconds of queue, instead of queueing them all', async () => {
    // A clock that never moves: the queue never drains, as when lookups come faster than 2 a second.
    const clock = frozenClock()
    const { directory, calls } = setup({ before: [everyone], pacing: { battlenet: 500 }, clock })
    const results = await Promise.all(Array.from({ length: 60 }, (_, i) => directory.lookup(botName(i), 'Spam')))
    const unavailable = results.filter((r) => r.status === 'unavailable')
    expect(results.filter((r) => r.status === 'found').length + unavailable.length).toBe(60)
    expect(unavailable.length).toBeGreaterThan(40)
    expect(unavailable[0]).toEqual({
      status: 'unavailable',
      message: 'L’armurerie de Blizzard : trop de demandes en attente, réessaie dans une minute.',
    })
    // The queue never got longer than 5 s (11 turns 500 ms apart), and nothing more was sent.
    expect(Math.max(...clock.sleeps)).toBeLessThanOrEqual(5_000)
    expect(calls('eu.api.blizzard.com')).toBeLessThanOrEqual(11)
    // The next member is answered at once too, and the queue did not grow for it.
    expect((await directory.lookup('Esteban', 'Delsol')).status).toBe('unavailable')
    expect(Math.max(...clock.sleeps)).toBeLessThanOrEqual(5_000)
  })

  it('keeps the gear fetches of new characters to a few at a time', async () => {
    const clock = frozenClock()
    const { service, repo, log, http } = setup({ before: [everyone], pacing: { battlenet: 500 }, clock, armoryGuild: null })
    const created = Array.from({ length: 30 }, (_, i) => repo.createCharacter({ name: botName(i), surname: 'Spam', class: 'MAGE', spec: 'frost' }))
    for (const c of created) service.refreshSoon(c.id)
    await vi.waitFor(() => expect(log.lines.filter((l) => l.includes('many new characters at once'))).toHaveLength(1))
    // Five fetches, each one summary first; the 25 others are left to the periodic refresh.
    await vi.waitFor(() =>
      expect(http.calls.filter((c) => /^\/profile\/wow\/character\/[^/]+$/.test(c.url.pathname))).toHaveLength(5),
    )
  })

  it('answers a lookup slower than its budget as unavailable, and keeps the late answer', async () => {
    let release: () => void = () => {}
    const held = new Promise<void>((resolve) => (release = resolve))
    const { directory } = setup({
      lookupBudgetMs: 20,
      characters: { 'élodie-brûlevent': { summary: bnetSummary('Élodie', 'Brûlevent'), media: bnetMedia(AVATAR) } },
      before: [(url) => (url.pathname.endsWith('/%C3%A9lodie-br%C3%BBlevent') ? held.then(() => undefined) : undefined)],
    })
    expect(await directory.lookup('Élodie', 'Brûlevent')).toEqual({
      status: 'unavailable',
      message: 'L’armurerie met trop de temps à répondre. Réessaie dans quelques minutes.',
    })
    release()
    await vi.waitFor(async () => expect((await directory.lookup('Élodie', 'Brûlevent')).status).toBe('found'))
  })
})

describe('armory directory: names typed without their accents, and hidden guild members', () => {
  const EVANGELINE = 'évangéline-lumebrune'
  const guildWith = (...members: { name: string; surname: string; classId: number; level?: number }[]) => ({
    [GUILD.slug]: { guild: bnetGuild(GUILD.name), roster: bnetRoster(members) },
  })

  it('finds the armory’s spelling in the guild roster, and stores it', async () => {
    const { directory, calls } = setup({
      guilds: guildWith({ name: 'Évangéline', surname: 'Lumebrune', classId: 5 }),
      characters: { [EVANGELINE]: { summary: bnetSummary('Évangéline', 'Lumebrune', { classId: 5 }), media: bnetMedia(AVATAR) } },
    })
    const res = found(await directory.lookup('Evangeline', 'Lumebrune'))
    expect(res).toMatchObject({ name: 'Évangéline', surname: 'Lumebrune', class: 'PRIEST', inGuild: true, avatarUrl: AVATAR })
    // The spelling typed is answered from the cache from now on.
    const asked = calls('eu.api.blizzard.com')
    expect(found(await directory.lookup('evangeline', 'LUMEBRUNE')).name).toBe('Évangéline')
    expect(calls('eu.api.blizzard.com')).toBe(asked)
  })

  it('finds it through Raider.IO’s search without a guild, never guessing between two spellings', async () => {
    const { directory } = setup({
      armoryGuild: null,
      characters: {
        [EVANGELINE]: { summary: bnetSummary('Évangéline', 'Lumebrune', { classId: 5 }) },
        'nïght-arrow': { summary: bnetSummary('Nïght', 'Arrow', { classId: 3 }) },
        'níght-arrow': { summary: bnetSummary('Níght', 'Arrow', { classId: 8 }) },
      },
      search: (term) =>
        term === 'evangeline lumebrune'
          ? { matches: [rioMatch('Évangéline Lumebrune', { classId: 5, className: 'Priest' }), rioMatch('Évangéline Lumebrunes')] }
          : term === 'night arrow'
            ? { matches: [rioMatch('Nïght Arrow', { classId: 3, className: 'Hunter' }), rioMatch('Níght Arrow')] }
            : { matches: [] },
    })
    expect(found(await directory.lookup('Evangeline', 'Lumebrune'))).toMatchObject({ name: 'Évangéline', class: 'PRIEST' })
    // "Night Arrow" could be either twin: unknown, as typed.
    expect((await directory.lookup('Night', 'Arrow')).status).toBe('not_found')
  })

  it('gives a guild member the armory does not show (under level 10) its class from the guild roster', async () => {
    const { directory } = setup({ guilds: guildWith({ name: 'Waddington', surname: 'Mayndargent', classId: 2, level: 1 }) })
    expect(await directory.lookup('Waddington', 'Mayndargent')).toEqual({
      status: 'found',
      character: {
        name: 'Waddington',
        surname: 'Mayndargent',
        class: 'PALADIN',
        level: 1,
        race: null,
        faction: 'Alliance',
        guild: { name: GUILD.name, slug: GUILD.slug },
        inGuild: true,
        detectedSpec: null,
        avatarUrl: null,
        characterId: null,
        source: 'battlenet',
        problem: null,
        problemMessage: null,
      },
    })
    // Typed without its accents too.
    const accented = setup({ guilds: guildWith({ name: 'Ôrphélia', surname: 'Bellaqua', classId: 8, level: 4 }) })
    expect(found(await accented.directory.lookup('Orphelia', 'Bellaqua'))).toMatchObject({ name: 'Ôrphélia', class: 'MAGE', level: 4 })
  })

  it('never counts a character who cannot raid with the guild as a member, whatever its guild’s name', async () => {
    // No armory guild found for "Ma guilde" (Blizzard's "Ma Guilde" is Horde): the name alone decides.
    const { directory, repo } = setup({
      armoryGuild: null,
      characters: {
        'ceegeenre-maameene': {
          summary: bnetSummary('Ceegeenre', 'Maameene', { faction: 'HORDE', raceId: 2, guild: { name: 'Ma Guilde', slug: 'ma-guilde' } }),
        },
        'ombeline-fendroc': { summary: bnetSummary('Ombeline', 'Fendroc', { guild: { name: 'Ma Guilde', slug: 'ma-guilde' } }) },
      },
    })
    repo.updateSettings({ guildName: 'Ma guilde' })
    expect(found(await directory.lookup('Ceegeenre', 'Maameene'))).toMatchObject({ problem: 'wrong_faction', inGuild: false })
    expect(found(await directory.lookup('Ombeline', 'Fendroc'))).toMatchObject({ problem: null, inGuild: true })
  })

  it('skips the portrait for the Discord bot, and asks it alone when a page needs it', async () => {
    const SLUG = 'élodie-brûlevent'
    const { directory, http } = setup({
      characters: { [SLUG]: { summary: bnetSummary('Élodie', 'Brûlevent'), media: bnetMedia(AVATAR), specializations: BNET_DOCS.specializations } },
    })
    const parts = () => http.calls.filter((c) => c.url.hostname === 'eu.api.blizzard.com').map((c) => c.url.pathname.split('/').at(-1))
    expect(found(await directory.lookup('Élodie', 'Brûlevent', { portrait: false }))).toMatchObject({ avatarUrl: null, detectedSpec: 'arcane' })
    expect(parts()).toEqual(['%C3%A9lodie-br%C3%BBlevent', 'specializations'])
    expect(found(await directory.lookup('Élodie', 'Brûlevent'))).toMatchObject({ avatarUrl: AVATAR, detectedSpec: 'arcane' })
    expect(parts()).toEqual(['%C3%A9lodie-br%C3%BBlevent', 'specializations', 'character-media'])
    await directory.lookup('Élodie', 'Brûlevent')
    await directory.lookup('Élodie', 'Brûlevent', { portrait: false })
    expect(parts()).toHaveLength(3)
  })
})

describe('armory directory: Raider.IO realms', () => {
  /** Raider.IO's own realm slugs: "roleplay" and "roleplay-pvp" are unknown to it (seen live). */
  const realms: Route = (url) => {
    if (url.pathname !== '/api/v1/characters/profile') return undefined
    const realm = url.searchParams.get('realm')
    return ['normal', 'pvp', 'rp', 'pvp-rp'].includes(realm ?? '')
      ? undefined
      : jsonResponse({ statusCode: 400, error: 'Bad Request', message: `Failed to find realm ${realm} in region eu` }, 400)
  }

  it('asks the roleplay rulesets under Raider.IO’s slugs', async () => {
    for (const [ruleset, realm] of [
      ['roleplay', 'rp'],
      ['roleplay-pvp', 'pvp-rp'],
    ] as const) {
      const { directory, http, service, repo } = setup({
        config: { battlenetClientId: null, battlenetClientSecret: null, ruleset },
        before: [realms],
        profiles: { 'Mélusine Ardent': rioProfile('Mélusine Ardent') },
      })
      expect(found(await directory.lookup('Mélusine', 'Ardent'))).toMatchObject({ class: 'SHAMAN', source: 'raiderio' })
      expect(http.calls.at(-1)?.url.searchParams.get('realm')).toBe(realm)
      const melusine = repo.createCharacter({ name: 'Mélusine', surname: 'Ardent', class: 'SHAMAN', spec: 'ele' })
      expect((await service.fetchFromArmory(melusine)).source).toBe('raiderio')
    }
  })

  it('reports a realm Raider.IO does not know as a configuration error, not as an unknown character', async () => {
    const { directory, service, repo, log } = setup({
      config: { battlenetClientId: null, battlenetClientSecret: null, ruleset: 'hardcore' },
      before: [realms],
      profiles: { 'Mélusine Ardent': rioProfile('Mélusine Ardent') },
    })
    const res = await directory.lookup('Mélusine', 'Ardent')
    expect(res.status).toBe('unavailable')
    expect(res.status !== 'found' && res.message).toContain('GUILD_RULESET')
    expect(log.lines.some((l) => l.startsWith('warn character lookup unavailable') && l.includes('GUILD_RULESET'))).toBe(true)
    const melusine = repo.createCharacter({ name: 'Mélusine', surname: 'Ardent', class: 'SHAMAN', spec: 'ele' })
    expect(await service.fetchFromArmory(melusine).catch((e: unknown) => e)).toMatchObject({ code: 'armory_config' })
  })
})

describe('armory directory: guild name typed without its accents', () => {
  it('finds the guild through Raider.IO’s guild search, only when one guild of ours has that name', async () => {
    const STORMWIND = { name: 'Fraternité de Stormwind', slug: 'fraternité-de-stormwind', memberCount: 28 }
    const { directory, http } = setup({
      armoryGuild: null,
      guilds: { [STORMWIND.slug]: { guild: bnetGuild(STORMWIND.name, { memberCount: 28 }) } },
      search: (term) =>
        term === 'Fraternite de Stormwind'
          ? {
              matches: [
                rioGuildMatch('Fraternité de Stormwind'),
                rioGuildMatch('Fraternité de Stormwind', { realm: 'pvp' }),
                rioGuildMatch('Fraternite de Stormwind', { faction: 'horde' }),
              ],
            }
          : term === 'Les Veilleurs'
            ? { matches: [rioGuildMatch('Les Véilleurs'), rioGuildMatch('Lés Veilleurs')] }
            : { matches: [] },
    })
    expect(await directory.resolveGuild('Fraternite de Stormwind')).toEqual(STORMWIND)
    expect(http.calls.filter((c) => c.url.hostname === 'eu.api.blizzard.com').map((c) => decodeURIComponent(c.url.pathname))).toEqual([
      '/data/wow/guild/fraternite-de-stormwind',
      '/data/wow/guild/fraternité-de-stormwind',
    ])
    // Two spellings of ours: no guess.
    expect(await directory.resolveGuild('Les Veilleurs')).toBeNull()
  })
})

describe('armory directory: how the guild lookup went', () => {
  it('records found, not found and a failure, which leaves a stored guild alone', async () => {
    let down = false
    const { directory, repo } = setup({
      armoryGuild: null,
      guilds: { [GUILD.slug]: { guild: bnetGuild(GUILD.name) } },
      before: [(url) => (down && url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 503) : undefined)],
    })
    repo.updateSettings({ guildName: 'Les Veilleurs' })
    expect((await syncArmoryGuild(repo, directory)).settings).toMatchObject({ armoryGuild: null, armoryGuildStatus: 'not_found', armoryGuildError: null })

    down = true
    const err = await syncArmoryGuild(repo, directory).catch((e: unknown) => e)
    expect(err).toMatchObject({ code: 'armory_unavailable' })
    expect(repo.getSettings()).toMatchObject({
      armoryGuild: null,
      armoryGuildStatus: 'failed',
      armoryGuildError: 'L’armurerie de Blizzard ne répond pas pour le moment. Réessaie dans quelques minutes.',
    })

    down = false
    repo.updateSettings({ guildName: GUILD.name })
    expect((await syncArmoryGuild(repo, directory)).settings).toMatchObject({ armoryGuild: GUILD, armoryGuildStatus: 'found', armoryGuildError: null })
    down = true
    await syncArmoryGuild(repo, directory).catch(() => {})
    expect(repo.getSettings()).toMatchObject({ armoryGuild: GUILD, armoryGuildStatus: 'found' })
  })
})
