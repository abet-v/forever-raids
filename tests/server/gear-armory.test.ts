import { describe, expect, it } from 'vitest'
import { HttpError, ValidationError } from '../../src/server/errors.ts'
import { mapBattleNetProfile, rulesetMismatch } from '../../src/server/gear/battlenet.ts'
import { mapRaiderIoProfile } from '../../src/server/gear/raiderio.ts'
import type { Repo } from '../../src/server/repo.ts'
import type { Character } from '../../src/shared/types.ts'
import {
  BATTLENET,
  BNET_DOCS,
  SAGEBLADE,
  battleNetRoute,
  fakeFetch,
  fixture,
  jsonResponse,
  testConfig,
  testRepo,
  testService,
  wowheadRoute,
} from './fixtures/gear/helpers.ts'

function esteban(repo: Repo, surname: string | null = 'Delsol'): Character {
  return repo.createCharacter({ name: 'Esteban', surname, class: 'MAGE', spec: 'frost' })
}

async function rejection(promise: Promise<unknown>): Promise<HttpError> {
  try {
    await promise
  } catch (err) {
    if (err instanceof HttpError) return err
    throw err
  }
  throw new Error('expected a rejection')
}

describe('Battle.net mapping', () => {
  const draft = mapBattleNetProfile(BNET_DOCS, {
    cls: 'MAGE',
    frenchNames: true,
    faction: 'Alliance',
    capturedAt: '2026-12-01T20:00:00.000Z',
  })

  it('maps every slot but ammo, in paper-doll order', () => {
    expect(draft.items.map((i) => i.slot)).toEqual([
      'head', 'neck', 'shoulder', 'back', 'chest', 'shirt', 'tabard', 'wrist', 'hands', 'waist', 'legs', 'feet',
      'finger1', 'finger2', 'trinket1', 'trinket2', 'mainhand', 'offhand', 'ranged',
    ])
    expect(draft.items.some((i) => i.itemId === 19316)).toBe(false)
    expect(draft.warnings).toEqual([])
  })

  it('keeps the French name with its suffix and the bonus ids', () => {
    const back = draft.items.find((i) => i.slot === 'back')
    expect(back).toMatchObject({ itemId: 9898, nameFr: 'Cape jazeran de la bête', name: null, quality: 2, extra: [12752], suffixId: null })
  })

  it('takes the permanent enchant only, without the "Enchanté :" prefix', () => {
    const hands = draft.items.find((i) => i.slot === 'hands')
    expect(hands).toMatchObject({ enchantId: 8485, enchant: 'Puissance des sorts +24 et Armure +4' })
    const weapon = draft.items.find((i) => i.slot === 'mainhand')
    // Wizard Oil sits in enchantment slot 1 and is ignored.
    expect(weapon).toMatchObject({ itemId: 22383, enchantId: 8217, enchant: 'Révélation', itemLevel: 64, twoHand: false })
    expect(draft.items.find((i) => i.slot === 'head')?.enchantId).toBeNull()
  })

  it('reads the active talent group in the class order', () => {
    expect(draft.talents).toEqual([
      { name: 'Arcanes', points: 32 },
      { name: 'Feu', points: 16 },
      { name: 'Givre', points: 3 },
    ])
    expect(draft.ranks?.get(135342)).toBe(2)
    expect(draft.ranks?.get(135308)).toBe(3)
  })

  it('reads level, race and guild', () => {
    expect(draft).toMatchObject({ source: 'armory', level: 60, race: 'Éolide de l’Ordre suprême', guild: 'Prisme' })
  })

  it('sees Thick Hide and Holy Shock by id, spell or name', () => {
    const druid = mapBattleNetProfile(
      {
        summary: { ...BNET_DOCS.summary, character_class: { id: 11, name: 'Druid' } },
        equipment: { equipped_items: [] },
        specializations: {
          specialization_groups: [
            {
              is_active: true,
              specializations: [
                { specialization_name: 'Balance', spent_points: 0 },
                {
                  specialization_name: 'Feral Combat',
                  spent_points: 31,
                  talents: [{ talent: { id: 999, name: 'Peau épaisse' }, talent_rank: 3 }],
                },
                { specialization_name: 'Restoration', spent_points: 20 },
              ],
            },
          ],
        },
      },
      { cls: 'DRUID', frenchNames: false, faction: 'Alliance', capturedAt: '2026-12-01T20:00:00.000Z' },
    )
    expect(druid.talents?.map((t) => t.points)).toEqual([0, 31, 20])
    expect(druid.ranks?.get(134403)).toBe(3)
  })

  it('compares rulesets by id, never by name', () => {
    expect(rulesetMismatch({ ruleset: { id: 2, name: 'Normal' } }, 'normal')).toBeNull()
    expect(rulesetMismatch({ ruleset: { id: 1, name: 'Normal' } }, 'normal')).toBe('pvp')
    expect(rulesetMismatch({ ruleset: { slug: 'roleplay' } }, 'roleplay')).toBeNull()
    expect(rulesetMismatch({}, 'normal')).toBeNull()
    // GUILD_RULESET=Normal is the same ruleset.
    expect(rulesetMismatch({ ruleset: { id: 2, slug: 'normal' } }, 'Normal')).toBeNull()
    expect(rulesetMismatch({ ruleset: { slug: 'normal' } }, ' NORMAL ')).toBeNull()
  })
})

describe('Battle.net service', () => {
  function setup(routeDocs: Parameters<typeof battleNetRoute>[0] = BNET_DOCS) {
    const http = fakeFetch(battleNetRoute(routeDocs), wowheadRoute({ 22383: SAGEBLADE }))
    const ctx = testService({ config: testConfig(BATTLENET), fetch: http.fetch })
    return { ...ctx, http, character: esteban(ctx.repo) }
  }

  it('is the source when a Battle.net key is set', () => {
    expect(testService({ config: testConfig(BATTLENET), fetch: fakeFetch().fetch }).service).toMatchObject({
      armoryEnabled: true,
      armorySource: 'battlenet',
    })
    expect(testService({ config: testConfig({ raiderIoFallback: true }), fetch: fakeFetch().fetch }).service.armorySource).toBe('raiderio')
    expect(testService({ config: testConfig({ raiderIoFallback: false }), fetch: fakeFetch().fetch }).service).toMatchObject({
      armoryEnabled: false,
      armorySource: null,
    })
  })

  it('fetches a token, then summary, equipment and talents', async () => {
    const { service, http, character } = setup()
    const snapshot = await service.fetchFromArmory(character)

    const blizzard = http.calls.filter((c) => c.url.hostname !== 'nether.wowhead.com')
    expect(blizzard.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
      'POST /token',
      'GET /profile/wow/character/esteban-delsol',
      'GET /profile/wow/character/esteban-delsol/equipment',
      'GET /profile/wow/character/esteban-delsol/specializations',
    ])
    const token = blizzard[0]!
    expect(token.headers.authorization).toBe(`Basic ${Buffer.from('client-id:client-secret').toString('base64')}`)
    expect(token.body).toBe('grant_type=client_credentials')
    for (const call of blizzard.slice(1)) {
      expect(call.url.searchParams.get('namespace')).toBe('profile-forever-eu')
      expect(call.url.searchParams.get('locale')).toBe('fr_FR')
      expect(call.headers.authorization).toBe('Bearer token-1')
      expect(call.headers['user-agent']).toMatch(/^ForeverRaids\//)
    }

    expect(snapshot).toMatchObject({ source: 'armory', level: 60, guild: 'Prisme', detectedSpec: 'arcane' })
    const weapon = snapshot.items.find((i) => i.slot === 'mainhand')
    expect(weapon).toMatchObject({ name: 'Sageblade', nameFr: 'Lame feuille-de-saule', icon: 'inv_sword_51', itemLevel: 64 })
    const back = snapshot.items.find((i) => i.slot === 'back')
    // The API's French name keeps its suffix; the English one comes from Wowhead.
    expect(back).toMatchObject({ nameFr: 'Cape jazeran de la bête', name: 'Item 9898', itemLevel: 60 })
    // 16 items at 60 and Sageblade at 64; shirt and tabard left out.
    expect(snapshot.averageItemLevel).toBe(60.2)
  })

  it('keeps accents in the character slug', async () => {
    const repo = testRepo()
    const http = fakeFetch(battleNetRoute(BNET_DOCS, { slug: 'cham-répugne' }), wowheadRoute())
    const { service } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    const character = repo.createCharacter({ name: 'Cham', surname: 'Répugne', class: 'MAGE', spec: 'fire' })
    await service.fetchFromArmory(character)
    expect(http.calls[1]?.url.pathname).toBe('/profile/wow/character/cham-r%C3%A9pugne')
  })

  it('reuses its token until a minute before expiry, with one request for concurrent calls', async () => {
    const repo = testRepo()
    const http = fakeFetch(battleNetRoute(BNET_DOCS, { expiresIn: 3600 }), wowheadRoute())
    const { service, clock } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    const character = esteban(repo)
    await Promise.all([service.fetchFromArmory(character), service.fetchFromArmory(character)])
    await service.fetchFromArmory(character)
    const tokens = () => http.calls.filter((c) => c.url.pathname === '/token').length
    expect(tokens()).toBe(1)
    clock.advance(3600_000 - 60_000)
    await service.fetchFromArmory(character)
    expect(tokens()).toBe(2)
  })

  it('keeps a short-lived token for half its life, and refuses one without a lifetime', async () => {
    const repo = testRepo()
    const http = fakeFetch(battleNetRoute(BNET_DOCS, { expiresIn: 30 }), wowheadRoute())
    const { service, clock } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    const character = esteban(repo)
    await service.fetchFromArmory(character)
    await service.fetchFromArmory(character)
    const tokens = () => http.calls.filter((c) => c.url.pathname === '/token').length
    expect(tokens()).toBe(1)
    clock.advance(15_000)
    await service.fetchFromArmory(character)
    expect(tokens()).toBe(2)

    const broken = fakeFetch(battleNetRoute(BNET_DOCS, { expiresIn: 0 }), wowheadRoute())
    const other = testService({ config: testConfig(BATTLENET), fetch: broken.fetch, repo })
    expect(await rejection(other.service.fetchFromArmory(character))).toMatchObject({ status: 502, code: 'armory_bad_response' })
  })

  it('reads the ruleset setting without regard to case', async () => {
    const repo = testRepo()
    const http = fakeFetch(battleNetRoute(BNET_DOCS), wowheadRoute())
    const { service } = testService({ config: testConfig({ ...BATTLENET, ruleset: 'Normal' }), fetch: http.fetch, repo })
    await expect(service.fetchFromArmory(esteban(repo))).resolves.toMatchObject({ source: 'armory' })
  })

  it('needs a surname', async () => {
    const repo = testRepo()
    const { service } = testService({ config: testConfig(BATTLENET), fetch: fakeFetch().fetch, repo })
    const err = await rejection(service.fetchFromArmory(esteban(repo, null)))
    expect(err).toBeInstanceOf(ValidationError)
    expect(err.message).toBe('Ajoute le nom de famille du personnage : l’armurerie en a besoin')
  })

  it('explains a 404', async () => {
    const { service, character } = setup({ ...BNET_DOCS, summary: undefined })
    const err = await rejection(service.fetchFromArmory(character))
    expect(err).toMatchObject({ status: 404, code: 'armory_not_found' })
    expect(err.message).toContain('niveau 10')
    expect(err.message).toContain('Sites et applications communautaires')
  })

  it('refuses another ruleset or another class', async () => {
    const pvp = setup({ ...BNET_DOCS, summary: { ...BNET_DOCS.summary, ruleset: { id: 1, name: 'JcJ' } } })
    const err = await rejection(pvp.service.fetchFromArmory(pvp.character))
    expect(err).toMatchObject({ status: 409, code: 'armory_wrong_ruleset' })
    expect(err.message).toContain('JcJ')
    // Nothing else is fetched once the summary is wrong.
    expect(pvp.http.calls.some((c) => c.url.pathname.endsWith('/equipment'))).toBe(false)

    const warrior = setup({ ...BNET_DOCS, summary: { ...BNET_DOCS.summary, character_class: { id: 1, name: 'Guerrier' } } })
    const err2 = await rejection(warrior.service.fetchFromArmory(warrior.character))
    expect(err2).toMatchObject({ status: 409, code: 'armory_wrong_class' })
    expect(err2.message).toBe('Sur l’armurerie, Esteban Delsol est Guerrier, pas Mage comme dans le roster. Corrige sa classe d’abord.')
  })

  it('gets a new token once when the API answers 401', async () => {
    const repo = testRepo()
    let first = true
    const http = fakeFetch(
      (url) => {
        if (url.pathname === '/profile/wow/character/esteban-delsol' && first) {
          first = false
          return jsonResponse({ code: 401 }, 401)
        }
        return undefined
      },
      battleNetRoute(BNET_DOCS),
      wowheadRoute(),
    )
    const { service } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    await service.fetchFromArmory(esteban(repo))
    expect(http.calls.filter((c) => c.url.pathname === '/token')).toHaveLength(2)
  })

  it('stops calling Blizzard after a 429 until the delay is over', async () => {
    const repo = testRepo()
    const http = fakeFetch(
      (url) => (url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 429, { 'retry-after': '120' }) : undefined),
      battleNetRoute(BNET_DOCS),
    )
    const { service, clock } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    const character = esteban(repo)
    const err = await rejection(service.fetchFromArmory(character))
    expect(err).toMatchObject({ status: 503, code: 'armory_busy' })
    expect(err.message).toContain('2 min')
    const count = http.calls.length
    expect(await rejection(service.fetchFromArmory(character))).toMatchObject({ code: 'armory_busy' })
    expect(http.calls).toHaveLength(count)
    clock.advance(121_000)
    await rejection(service.fetchFromArmory(character))
    expect(http.calls.length).toBeGreaterThan(count)
  })

  it('opens the circuit after repeated server errors, with one retry per call', async () => {
    const repo = testRepo()
    const http = fakeFetch(
      (url) => (url.hostname === 'eu.api.blizzard.com' ? jsonResponse({}, 503) : undefined),
      battleNetRoute(BNET_DOCS),
    )
    const { service } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    const character = esteban(repo)
    expect(await rejection(service.fetchFromArmory(character))).toMatchObject({ status: 502, code: 'armory_unavailable' })
    expect(http.calls.filter((c) => c.url.hostname === 'eu.api.blizzard.com')).toHaveLength(2)
    await rejection(service.fetchFromArmory(character))
    const apiCalls = http.calls.filter((c) => c.url.hostname === 'eu.api.blizzard.com').length
    expect(await rejection(service.fetchFromArmory(character))).toMatchObject({ code: 'armory_busy' })
    expect(http.calls.filter((c) => c.url.hostname === 'eu.api.blizzard.com')).toHaveLength(apiCalls)
  })

  it('reports refused credentials without retrying', async () => {
    const repo = testRepo()
    const http = fakeFetch((url) => (url.pathname === '/token' ? jsonResponse({ error: 'invalid_client' }, 401) : undefined))
    const { service } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    const character = esteban(repo)
    expect(await rejection(service.fetchFromArmory(character))).toMatchObject({ status: 502, code: 'armory_auth' })
    expect(await rejection(service.fetchFromArmory(character))).toMatchObject({ code: 'armory_busy' })
    expect(http.calls).toHaveLength(1)
  })

  it('still returns the gear when Wowhead is down', async () => {
    const repo = testRepo()
    const http = fakeFetch(battleNetRoute(BNET_DOCS), (url) =>
      url.hostname === 'nether.wowhead.com' ? jsonResponse({ error: 'down' }, 500) : undefined,
    )
    const { service, log } = testService({ config: testConfig(BATTLENET), fetch: http.fetch, repo })
    const snapshot = await service.fetchFromArmory(esteban(repo))
    expect(snapshot.items).toHaveLength(19)
    expect(snapshot.items.find((i) => i.slot === 'back')).toMatchObject({ nameFr: 'Cape jazeran de la bête', name: null, icon: null })
    // Only Sageblade has a level of its own.
    expect(snapshot.averageItemLevel).toBe(64)
    // The circuit opened after 3 failures: the other items were not asked for.
    expect(http.calls.filter((c) => c.url.hostname === 'nether.wowhead.com').length).toBeLessThanOrEqual(6)
    expect(log.lines.some((l) => l.startsWith('warn wowhead'))).toBe(true)
  })
})

describe('Raider.IO', () => {
  const profile = fixture('raiderio-profile.json')

  it('maps gear by slot, bonuses and talent points', () => {
    const draft = mapRaiderIoProfile(profile, { cls: 'MAGE', faction: 'Alliance', fallbackCapturedAt: '2026-12-01T20:00:00.000Z' })
    expect(draft.items).toHaveLength(18)
    expect(draft.items.find((i) => i.slot === 'head')).toMatchObject({
      itemId: 14307,
      name: 'Bonecaster\'s Crown',
      itemLevel: 59,
      quality: 2,
      icon: 'inv_crown_02',
      extra: [12745],
      enchantId: null,
    })
    expect(draft.talents?.map((t) => t.points)).toEqual([32, 10, 9])
    // Raider.IO crawled the character long before: capturedAt says so.
    expect(draft.capturedAt).toBe('2026-11-18T16:40:56.047Z')
    expect(draft).toMatchObject({ source: 'raiderio', level: 60, race: 'Éolide de l’Ordre suprême', guild: 'Prisme', reportedItemLevel: 53 })
  })

  it('asks the profile by "Prénom Nom" and ruleset', async () => {
    const repo = testRepo()
    const http = fakeFetch((url) => (url.hostname === 'forever.raiderio.com' ? jsonResponse(profile) : undefined), wowheadRoute())
    const { service } = testService({ config: testConfig({ raiderIoFallback: true }), fetch: http.fetch, repo })
    const snapshot = await service.fetchFromArmory(esteban(repo))
    expect(http.calls[0]?.url.href).toBe(
      'https://forever.raiderio.com/api/v1/characters/profile?region=eu&realm=normal&name=Esteban%20Delsol&fields=gear,talents',
    )
    expect(snapshot).toMatchObject({ source: 'raiderio', detectedSpec: 'arcane', averageItemLevel: 53.1 })
    expect(snapshot.items.find((i) => i.slot === 'head')).toMatchObject({ name: 'Bonecaster\'s Crown', nameFr: 'Objet 14307', itemLevel: 59 })

    // Raider.IO's realm is the lower-case ruleset slug, whatever the setting's case.
    const upper = fakeFetch((url) => (url.hostname === 'forever.raiderio.com' ? jsonResponse(profile) : undefined), wowheadRoute())
    const other = testService({ config: testConfig({ raiderIoFallback: true, ruleset: 'Normal' }), fetch: upper.fetch })
    await other.service.fetchFromArmory(esteban(other.repo))
    expect(upper.calls[0]?.url.searchParams.get('realm')).toBe('normal')
  })

  it('explains an unknown character', async () => {
    const repo = testRepo()
    const http = fakeFetch(() => jsonResponse({ statusCode: 400, error: 'Bad Request', message: 'Could not find requested character' }, 400))
    const { service } = testService({ config: testConfig({ raiderIoFallback: true }), fetch: http.fetch, repo })
    const err = await rejection(service.fetchFromArmory(esteban(repo)))
    expect(err).toMatchObject({ status: 404, code: 'armory_not_found' })
    expect(err.message).toContain('Raider.IO')
  })
})
