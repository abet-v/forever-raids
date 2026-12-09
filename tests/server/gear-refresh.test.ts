import { afterEach, describe, expect, it, vi } from 'vitest'
import { HttpError } from '../../src/server/errors.ts'
import { notFoundError } from '../../src/server/gear/battlenet.ts'
import { createGearService } from '../../src/server/gear/index.ts'
import { REFRESH_ACTOR, createArmoryRefresher } from '../../src/server/gear/refresh.ts'
import type { Repo } from '../../src/server/repo.ts'
import type { Character, GearSnapshot, GearSource } from '../../src/shared/types.ts'
import { BATTLENET, BNET_DOCS, battleNetRoute, fakeFetch, testClock, testConfig, testLog, testRepo, wowheadRoute } from './fixtures/gear/helpers.ts'

const HOUR = 60 * 60_000
const DAY = 24 * HOUR

function snapshot(source: GearSource, capturedAt: string): GearSnapshot {
  return {
    source,
    capturedAt,
    items: [
      {
        slot: 'head',
        itemId: 16900,
        name: 'Stormrage Cover',
        nameFr: null,
        quality: 4,
        icon: null,
        itemLevel: 76,
        enchantId: null,
        enchant: null,
        suffixId: null,
        extra: [],
      },
    ],
    level: 60,
    race: 'Nain',
    guild: 'Prisme',
    talents: [
      { name: 'Combat élémentaire', points: 31 },
      { name: 'Amélioration', points: 5 },
      { name: 'Restauration', points: 15 },
    ],
    detectedSpec: 'ele',
    averageItemLevel: 76,
  }
}

function roster() {
  const repo = testRepo()
  const clock = testClock()
  const log = testLog()
  const ago = (ms: number) => new Date(clock.now() - ms).toISOString()
  const add = (name: string, surname: string | null, gear?: { source: GearSource; age: number }, archived = false): Character => {
    const c = repo.createCharacter({ name, surname, class: 'SHAMAN', spec: 'ele' })
    if (gear) repo.setGear(c.id, snapshot(gear.source, ago(gear.age)))
    if (archived) repo.updateCharacter(c.id, { archived: true })
    return c
  }
  const chars = {
    alpha: add('Alpha', 'Un'), // never fetched
    bravo: add('Bravo', 'Deux', { source: 'armory', age: 2 * HOUR }), // fresh
    charlie: add('Charlie', null, { source: 'armory', age: 2 * DAY }), // no surname
    delta: add('Delta', 'Quatre', { source: 'addon', age: 40 * DAY }, true), // archived, pasted gear
    echo: add('Echo', 'Cinq', { source: 'armory', age: 26 * HOUR }), // profile now private
    foxtrot: add('Foxtrot', 'Six', { source: 'armory', age: 31 * DAY }, true), // archived, armory gear too old
    golf: add('Golf', 'Sept', { source: 'addon', age: 25 * HOUR }), // pasted gear, private profile
  }
  const fetched: string[] = []
  let failWith: ((c: Character) => Error | null) | null = null
  const refresher = createArmoryRefresher({
    repo,
    clock,
    log,
    fetchSnapshot: async (c) => {
      fetched.push(c.name)
      const failure = failWith?.(c)
      if (failure) throw failure
      if (c.name === 'Echo' || c.name === 'Golf') throw notFoundError(c)
      return snapshot('armory', new Date(clock.now()).toISOString())
    },
  })
  return { repo, clock, log, chars, fetched, refresher, fail: (fn: (c: Character) => Error | null) => (failWith = fn) }
}

function gearOf(repo: Repo, c: Character) {
  return repo.getCharacterDetail(c.id)!
}

describe('armory refresh', () => {
  it('refreshes stale characters with a surname, one at a time, 1.5 s apart', async () => {
    const { refresher, fetched, clock, repo, chars } = roster()
    const report = await refresher.runOnce()
    expect(fetched).toEqual(['Alpha', 'Echo', 'Golf'])
    expect(clock.sleeps).toEqual([1500, 1500])
    expect(report).toEqual({ refreshed: 1, notFound: 2, failed: 0, cleared: 2 })
    expect(gearOf(repo, chars.alpha)).toMatchObject({ gearSource: 'armory', ilvl: 76 })
    // Automatic refreshes stay out of the officers' journal.
    expect(repo.listAudit().some((a) => a.characterId === chars.alpha.id && a.actor === REFRESH_ACTOR)).toBe(false)
  })

  it('drops armory gear the armory no longer serves, and nothing else', async () => {
    const { refresher, repo, chars } = roster()
    await refresher.runOnce()
    const echo = gearOf(repo, chars.echo)
    expect(echo.gear).toBeNull()
    expect(echo.gearSource).toBeNull()
    expect(echo.ilvl).toBeNull()
    // Level and race came with that armory gear: they go with it.
    expect(echo).toMatchObject({ level: null, race: null })
    // Gear pasted by the player is theirs, not Blizzard's: it stays, level and race too.
    expect(gearOf(repo, chars.golf).gear?.items).toHaveLength(1)
    expect(gearOf(repo, chars.golf)).toMatchObject({ level: 60, race: 'Nain' })
    expect(gearOf(repo, chars.delta).gear?.items).toHaveLength(1)
  })

  it('drops armory gear older than 30 days even when it cannot be refreshed', async () => {
    const { refresher, repo, chars } = roster()
    await refresher.runOnce()
    expect(gearOf(repo, chars.foxtrot).gear).toBeNull()
    expect(gearOf(repo, chars.foxtrot)).toMatchObject({ level: null, race: null })
    expect(gearOf(repo, chars.bravo).gear?.items).toHaveLength(1)
    expect(gearOf(repo, chars.charlie).gear?.items).toHaveLength(1)
  })

  it('uses repo.clearGear once the repo has it', async () => {
    const { refresher, repo, chars } = roster()
    const cleared: [number, string | undefined][] = []
    Object.assign(repo, { clearGear: (id: number, actor?: string) => void cleared.push([id, actor]) })
    expect(await refresher.runOnce()).toMatchObject({ cleared: 2 })
    expect(cleared.map(([id]) => id).sort()).toEqual([chars.echo.id, chars.foxtrot.id].sort())
    expect(cleared.every(([, actor]) => actor === REFRESH_ACTOR)).toBe(true)
    // No empty armory snapshot was written in its place.
    expect(gearOf(repo, chars.echo).gear?.items).toHaveLength(1)
  })

  it('waits a day before asking again for a refused character, and clears only once', async () => {
    const { refresher, fetched, clock, repo, chars } = roster()
    await refresher.runOnce()
    fetched.length = 0
    expect(await refresher.runOnce()).toEqual({ refreshed: 0, notFound: 0, failed: 0, cleared: 0 })
    expect(fetched).toEqual([])

    clock.advance(25 * HOUR)
    const report = await refresher.runOnce()
    expect(fetched.sort()).toEqual(['Alpha', 'Bravo', 'Echo', 'Golf'])
    expect(report).toMatchObject({ refreshed: 2, notFound: 2, cleared: 0 })
    const echoClears = repo.listAudit({ limit: 500 }).filter((a) => a.characterId === chars.echo.id && a.action === 'character.gear_cleared')
    expect(echoClears).toHaveLength(1)
  })

  it('stops the pass when Blizzard asks us to slow down, and skips other errors', async () => {
    const busy = roster()
    busy.fail(() => new HttpError(503, 'armory_busy', 'L’armurerie de Blizzard nous demande de ralentir : réessaie dans 2 min'))
    expect(await busy.refresher.runOnce()).toMatchObject({ refreshed: 0, failed: 1 })
    expect(busy.fetched).toEqual(['Alpha'])
    expect(busy.log.lines.some((l) => l.includes('paused'))).toBe(true)

    const flaky = roster()
    flaky.fail((c) => (c.name === 'Alpha' ? new Error('socket hang up') : null))
    expect(await flaky.refresher.runOnce()).toMatchObject({ refreshed: 0, notFound: 2, failed: 1 })
    expect(flaky.fetched).toEqual(['Alpha', 'Echo', 'Golf'])
  })

  it('never runs two passes at once, nor after stop()', async () => {
    const { refresher } = roster()
    const first = refresher.runOnce()
    expect(await refresher.runOnce()).toBeNull()
    await first
    refresher.stop()
    expect(await refresher.runOnce()).toBeNull()
  })
})

describe('gear service timers', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('refreshes two minutes after start, every 6 h, and stops on shutdown', async () => {
    vi.useFakeTimers()
    const repo = testRepo()
    const http = fakeFetch(battleNetRoute(BNET_DOCS), wowheadRoute())
    const esteban = repo.createCharacter({ name: 'Esteban', surname: 'Delsol', class: 'MAGE', spec: 'frost' })
    const service = createGearService({
      config: testConfig(BATTLENET),
      repo,
      fetch: http.fetch,
      clock: testClock(),
      log: testLog(),
      pacing: { battlenet: 0, wowhead: 0 },
    })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(http.calls).toHaveLength(0)
    await vi.advanceTimersByTimeAsync(61_000)
    await vi.waitFor(() => expect(repo.getCharacter(esteban.id)?.gearSource).toBe('armory'))

    service.shutdown()
    const count = http.calls.length
    await vi.advanceTimersByTimeAsync(7 * HOUR)
    expect(http.calls).toHaveLength(count)
  })

  it('has no timer without a Battle.net key', async () => {
    vi.useFakeTimers()
    const http = fakeFetch()
    const service = createGearService({ config: testConfig({ raiderIoFallback: true }), repo: testRepo(), fetch: http.fetch, log: testLog() })
    expect(vi.getTimerCount()).toBe(0)
    service.shutdown()
  })
})
