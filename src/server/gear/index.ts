// Gear module: armory fetch (Battle.net, or Raider.IO without a key), pasted exports (our
// /fraid add-on, WoWSims), Wowhead item data, the periodic Battle.net refresh, and the armory
// directory (character autocomplete and lookup).

import type { AppConfig } from '../config.ts'
import { HttpError, ValidationError } from '../errors.ts'
import type { Repo } from '../repo.ts'
import type { GearService } from '../services.ts'
import { characterSlug } from '../../shared/armory.ts'
import type { Character, GearSnapshot } from '../../shared/types.ts'
import { BattleNetClient, NO_SURNAME_MESSAGE, type QueueOptions } from './battlenet.ts'
import { createArmoryDirectory } from './directory.ts'
import { BACKGROUND_WAIT_MS, HttpClient, type HttpClientOptions } from './http.ts'
import { parseGearExport } from './imports.ts'
import { averageItemLevel } from './item-level.ts'
import { RaiderIoClient } from './raiderio.ts'
import { createArmoryRefresher, REFRESH_ACTOR, type ArmoryRefresher } from './refresh.ts'
import { detectSpec } from './talents.ts'
import { fullName } from './text.ts'
import { consoleLogger, systemClock, type Clock, type DraftSnapshot, type Logger } from './types.ts'
import { applyItemData, ItemEnricher } from './wowhead.ts'

export interface GearServiceDeps {
  config: AppConfig
  repo: Repo
  /** Seams for tests; production uses the globals. */
  fetch?: typeof fetch
  clock?: Clock
  log?: Logger
  /** Minimum gap between request starts, per host (ms). */
  pacing?: Partial<Record<'battlenet' | 'raiderio' | 'raiderioSearch' | 'wowhead', number>>
  /** Periodic Battle.net refresh (default on when a Battle.net key is set). */
  autoRefresh?: boolean
  /** Called when a background refresh (periodic, or refreshSoon) changed a character's gear. */
  onCharacterUpdated?: (characterId: number) => void
  /** Longest wait for a slow source during a name search (ms, default 1.8 s). */
  searchBudgetMs?: number
  /** Longest wait for a character lookup (ms, default 10 s). */
  lookupBudgetMs?: number
}

/**
 * Battle.net: 2 requests per second at most, token included. Raider.IO's name search runs
 * while people type: a shorter gap, and its answers are cached per query.
 */
const PACING = { battlenet: 500, raiderio: 1000, raiderioSearch: 250, wowhead: 100 }
/** refreshSoon leaves alone gear younger than this (the periodic refresh's own threshold). */
const FRESH_GEAR_MS = 20 * 60 * 60_000
/**
 * refreshSoon fetches running at once, at most: each keeps one request in the armory's queue,
 * so a burst of new characters (or a script creating them) never delays lookups for long.
 * The others are left to the periodic refresh (Battle.net) or a manual refresh.
 */
const SOON_MAX_PENDING = 5
/** A skipped refreshSoon is logged once per this delay at most. */
const SOON_SKIP_LOG_MS = 60_000

interface ArmorySource {
  fetchCharacter(character: Character, opts?: QueueOptions): Promise<DraftSnapshot>
}

export function createGearService(deps: GearServiceDeps): GearService {
  const { config, repo } = deps
  const fetchFn: typeof fetch = deps.fetch ?? ((input, init) => fetch(input, init))
  const clock = deps.clock ?? systemClock
  const log = deps.log ?? consoleLogger
  const pacing = { ...PACING, ...deps.pacing }
  const userAgent = `ForeverRaids/1.0 (guild raid planner; +${config.publicUrl})`
  // GUILD_RULESET=Normal must work too: Blizzard's ids and Raider.IO's realms use lower-case slugs.
  const ruleset = config.ruleset.trim().toLowerCase()

  const client = (name: string, options: Omit<HttpClientOptions, 'name' | 'fetch' | 'clock' | 'userAgent'>) =>
    new HttpClient({ name, fetch: fetchFn, clock, userAgent, ...options })

  let battlenet: BattleNetClient | null = null
  if (config.battlenetClientId && config.battlenetClientSecret) {
    battlenet = new BattleNetClient({
      clientId: config.battlenetClientId,
      clientSecret: config.battlenetClientSecret,
      region: config.region,
      ruleset,
      faction: config.faction,
      clock,
      http: client('battle.net', {
        intervalMs: pacing.battlenet,
        timeoutMs: 10_000,
        breaker: { threshold: 3, cooldownMs: 60_000, maxCooldownMs: 15 * 60_000 },
        retries: 1,
        retryDelayMs: 1000,
        // Blizzard answers 403 to an IP it has blocked.
        blockedCooldownMs: 30 * 60_000,
      }),
    })
  }
  // RAIDERIO_FALLBACK=0 keeps Raider.IO out entirely: no gear, no lookup, no name search.
  let raiderio: RaiderIoClient | null = null
  if (config.raiderIoFallback) {
    raiderio = new RaiderIoClient({
      region: config.region,
      ruleset,
      faction: config.faction,
      clock,
      http: client('raider.io', {
        intervalMs: pacing.raiderio,
        timeoutMs: 10_000,
        breaker: { threshold: 3, cooldownMs: 60_000, maxCooldownMs: 15 * 60_000 },
        retries: 1,
        retryDelayMs: 1000,
        blockedCooldownMs: 30 * 60_000,
      }),
      // Someone is typing: no retry, and a short timeout.
      searchHttp: client('raider.io search', {
        intervalMs: pacing.raiderioSearch,
        timeoutMs: 2500,
        breaker: { threshold: 3, cooldownMs: 60_000, maxCooldownMs: 15 * 60_000 },
        retries: 0,
        retryDelayMs: 0,
        blockedCooldownMs: 30 * 60_000,
      }),
    })
  }

  const armory: ArmorySource | null = battlenet ?? raiderio
  const armorySource: GearService['armorySource'] = battlenet ? 'battlenet' : raiderio ? 'raiderio' : null

  const enricher = new ItemEnricher({
    repo,
    clock,
    log,
    concurrency: 4,
    http: client('wowhead', {
      intervalMs: pacing.wowhead,
      timeoutMs: 5000,
      breaker: { threshold: 3, cooldownMs: 5 * 60_000, maxCooldownMs: 30 * 60_000 },
      retries: 0,
      retryDelayMs: 0,
      blockedCooldownMs: 30 * 60_000,
    }),
  })

  /** Wowhead data, spec and average item level on top of a source's draft. */
  async function complete(draft: DraftSnapshot, character: Character): Promise<GearSnapshot> {
    for (const warning of draft.warnings) log.warn(`${draft.source}, ${fullName(character.name, character.surname)}: ${warning}`)
    const { items, mainHandIsTwoHand } = applyItemData(draft.items, await enricher.lookup(draft.items.map((i) => i.itemId)))
    return {
      source: draft.source,
      capturedAt: draft.capturedAt,
      items,
      level: draft.level,
      race: draft.race,
      guild: draft.guild,
      talents: draft.talents,
      detectedSpec: detectSpec(character.class, { trees: draft.talents, ranks: draft.ranks, hint: draft.specHint }),
      averageItemLevel: averageItemLevel(items, mainHandIsTwoHand) ?? draft.reportedItemLevel,
    }
  }

  /** Fetches in progress, per character (and class and name, which the result depends on). */
  const inFlight = new Map<string, Promise<GearSnapshot>>()

  /**
   * One fetch per character at a time: the manual refresh, refreshSoon and the periodic refresh
   * share it (with the wait limit of the caller that started it).
   */
  function fetchFromArmory(character: Character, opts: QueueOptions = {}): Promise<GearSnapshot> {
    const source = armory
    if (!source) return Promise.reject(new HttpError(503, 'armory_disabled', 'L’armurerie n’est pas configurée'))
    if (!character.surname) return Promise.reject(new ValidationError(NO_SURNAME_MESSAGE))
    const key = `${character.id}:${character.class}:${characterSlug(character.name, character.surname)}`
    let pending = inFlight.get(key)
    if (!pending) {
      pending = source
        .fetchCharacter(character, opts)
        .then((draft) => complete(draft, character))
        .finally(() => inFlight.delete(key))
      inFlight.set(key, pending)
    }
    return pending
  }

  async function parseImport(text: string, character: Character): Promise<GearSnapshot> {
    const draft = parseGearExport(text, character, { faction: config.faction, now: new Date(clock.now()).toISOString() })
    return complete(draft, character)
  }

  let refresher: ArmoryRefresher | null = null
  if (armorySource === 'battlenet' && deps.autoRefresh !== false) {
    refresher = createArmoryRefresher({
      repo,
      clock,
      log,
      fetchSnapshot: fetchFromArmory,
      onCharacterUpdated: deps.onCharacterUpdated,
    })
    refresher.start()
  }

  const directory = createArmoryDirectory({
    repo,
    faction: config.faction,
    ruleset,
    battlenet,
    // Lookups follow the gear: Raider.IO only without a Battle.net key.
    raiderio: battlenet ? null : raiderio,
    raiderioSearch: raiderio,
    clock,
    log,
    searchBudgetMs: deps.searchBudgetMs,
    lookupBudgetMs: deps.lookupBudgetMs,
  })

  let soonPending = 0
  let soonSkipLoggedAt = Number.NEGATIVE_INFINITY

  /**
   * Background gear fetch of a character that just joined the roster. Failures are only logged:
   * a character the armory does not show yet (under level 10, never logged out) is common, and
   * nothing is cleared or put on hold for it. Bounded (SOON_MAX_PENDING, BACKGROUND_WAIT_MS):
   * past that, the gear comes with the periodic refresh.
   */
  function refreshSoon(characterId: number): void {
    if (!armory) return
    const character = repo.getCharacter(characterId)
    if (!character || character.archived || !character.surname) return
    const gearAge = character.gearUpdatedAt ? clock.now() - Date.parse(character.gearUpdatedAt) : Number.POSITIVE_INFINITY
    if (gearAge < FRESH_GEAR_MS) return
    const who = fullName(character.name, character.surname)
    if (soonPending >= SOON_MAX_PENDING) {
      if (clock.now() - soonSkipLoggedAt >= SOON_SKIP_LOG_MS) {
        soonSkipLoggedAt = clock.now()
        log.info(`many new characters at once: the gear of ${who} (and of the next ones for a minute) is left to the next refresh`)
      }
      return
    }
    soonPending += 1
    fetchFromArmory(character, { maxWaitMs: BACKGROUND_WAIT_MS })
      .then((snapshot) => {
        // Deleted, renamed or given another class meanwhile: this gear is not theirs any more.
        const current = repo.getCharacter(characterId)
        if (!current || characterSlug(current.name, current.surname) !== characterSlug(character.name, character.surname)) return
        if (current.class !== character.class) return
        repo.setGear(characterId, snapshot, REFRESH_ACTOR)
        deps.onCharacterUpdated?.(characterId)
      })
      .catch((err: unknown) => {
        const code = err instanceof HttpError ? err.code : null
        if (code === 'armory_not_found') log.info(`${who} is not on the armory yet: no gear for now`)
        else if (code === 'armory_busy') log.info(`armory busy: the gear of the new character ${who} is left to the next refresh`)
        else log.warn(`gear of the new character ${who} not fetched: ${err instanceof Error ? err.message : String(err)}`)
      })
      .finally(() => {
        soonPending -= 1
      })
  }

  return {
    armoryEnabled: armorySource != null,
    armorySource,
    fetchFromArmory,
    parseImport,
    directory,
    refreshSoon,
    async cacheItems(itemIds) {
      await enricher.lookup(itemIds)
    },
    shutdown() {
      refresher?.stop()
    },
  }
}
