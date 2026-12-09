// Periodic armory refresh, Battle.net only. Characters are refreshed one at a time, well apart,
// so a pass never bursts against Blizzard. Blizzard's terms ask for stored profile data to be
// refreshed or dropped within 30 days (the player may have made their profile private since).

import { HttpError } from '../errors.ts'
import type { Repo } from '../repo.ts'
import type { Character, GearSnapshot } from '../../shared/types.ts'
import { fullName } from './text.ts'
import type { Clock, Logger } from './types.ts'

const HOUR_MS = 60 * 60_000

export const REFRESH_ACTOR = 'armory:auto'

export interface RefresherOptions {
  repo: Repo
  fetchSnapshot(character: Character): Promise<GearSnapshot>
  clock: Clock
  log: Logger
  /** Time between passes. */
  intervalMs?: number
  /** First pass after start-up. */
  firstRunDelayMs?: number
  /** Gear younger than this is left alone. */
  staleAfterMs?: number
  /** Armory gear older than this is dropped (Blizzard's 30-day rule). */
  maxAgeMs?: number
  /** Gap between two characters. */
  gapMs?: number
  /** A character the armory refused (not found, wrong class...) is skipped this long. */
  skipAfterRefusalMs?: number
  /** Called after a character's stored gear changed (live updates for open pages). */
  onCharacterUpdated?: (characterId: number) => void
}

const DEFAULTS = {
  intervalMs: 6 * HOUR_MS,
  firstRunDelayMs: 2 * 60_000,
  staleAfterMs: 20 * HOUR_MS,
  maxAgeMs: 30 * 24 * HOUR_MS,
  gapMs: 1500,
  skipAfterRefusalMs: 24 * HOUR_MS,
}

/** Errors that mean Blizzard will not answer anyone for a while: the pass stops. */
const STOP_CODES = new Set(['armory_busy', 'armory_blocked', 'armory_auth'])
/** Errors about the character itself: no point asking again before skipAfterRefusalMs. */
const REFUSAL_CODES = new Set(['armory_not_found', 'armory_wrong_class', 'armory_wrong_ruleset'])

export interface RefreshReport {
  refreshed: number
  notFound: number
  failed: number
  /** Stored armory gear dropped (404, or older than 30 days). */
  cleared: number
}

export interface ArmoryRefresher {
  /** One pass; null when a pass is already running or the refresher is stopped. */
  runOnce(): Promise<RefreshReport | null>
  /** Schedules the passes; the timers never keep the process alive. */
  start(): void
  stop(): void
}

/** Empty armory snapshot: what a character keeps once its Blizzard data must go. */
function clearedSnapshot(capturedAt: string): GearSnapshot {
  return {
    source: 'armory',
    capturedAt,
    items: [],
    level: null,
    race: null,
    guild: null,
    talents: null,
    detectedSpec: null,
    averageItemLevel: null,
  }
}

/**
 * Drops the character's stored armory gear. Uses repo.clearGear when the repo has it;
 * otherwise overwrites the gear with an empty armory snapshot (all the current repo allows).
 * Returns false when there was nothing to drop.
 */
function clearArmoryGear(repo: Repo, characterId: number, now: number): boolean {
  const detail = repo.getCharacterDetail(characterId)
  const gear = detail?.gear
  if (!detail || detail.gearSource !== 'armory' || !gear) return false
  // Level and race came with the armory gear (setGear): they go with it too.
  if (gear.items.length === 0 && gear.talents == null && detail.level == null && detail.race == null) return false
  const clearable = repo as Repo & { clearGear?: (id: number, actor?: string) => unknown }
  if (typeof clearable.clearGear === 'function') clearable.clearGear(characterId, REFRESH_ACTOR)
  else repo.setGear(characterId, clearedSnapshot(new Date(now).toISOString()), REFRESH_ACTOR)
  return true
}

function ageMs(iso: string | null, now: number): number {
  const at = iso ? Date.parse(iso) : Number.NaN
  return Number.isNaN(at) ? Number.POSITIVE_INFINITY : now - at
}

export function createArmoryRefresher(options: RefresherOptions): ArmoryRefresher {
  const settings = { ...DEFAULTS, ...options }
  const { repo, clock, log } = settings
  const skipUntil = new Map<number, number>()
  let running = false
  let stopped = false
  let timers: { first: NodeJS.Timeout; every: NodeJS.Timeout } | null = null

  async function refreshDue(report: RefreshReport): Promise<void> {
    const now = clock.now()
    const due = repo
      .listCharacters()
      .filter((c) => c.surname && ageMs(c.gearUpdatedAt, now) >= settings.staleAfterMs && (skipUntil.get(c.id) ?? 0) <= now)
      .sort((a, b) => (a.gearUpdatedAt ?? '').localeCompare(b.gearUpdatedAt ?? ''))
    for (const [index, listed] of due.entries()) {
      if (stopped) return
      if (index > 0) await clock.sleep(settings.gapMs)
      // Re-read: the character may have changed while the pass was waiting.
      const character = repo.getCharacter(listed.id)
      if (!character || character.archived || !character.surname) continue
      const who = fullName(character.name, character.surname)
      try {
        const snapshot = await settings.fetchSnapshot(character)
        if (stopped) return
        repo.setGear(character.id, snapshot, REFRESH_ACTOR)
        settings.onCharacterUpdated?.(character.id)
        report.refreshed += 1
      } catch (err) {
        const code = err instanceof HttpError ? err.code : null
        if (code && REFUSAL_CODES.has(code)) skipUntil.set(character.id, clock.now() + settings.skipAfterRefusalMs)
        if (code === 'armory_not_found') {
          report.notFound += 1
          if (clearArmoryGear(repo, character.id, clock.now())) {
            report.cleared += 1
            settings.onCharacterUpdated?.(character.id)
            log.info(`${who} is gone from the armory: stored armory gear dropped`)
          }
          continue
        }
        report.failed += 1
        const message = err instanceof Error ? err.message : String(err)
        if (code && STOP_CODES.has(code)) {
          log.warn(`armory refresh paused: ${message}`)
          return
        }
        log.warn(`armory refresh failed for ${who}: ${message}`)
      }
    }
  }

  /** Blizzard's 30-day rule, for whatever the refresh could not renew (archived, errors...). */
  function dropExpired(report: RefreshReport): void {
    const now = clock.now()
    for (const c of repo.listCharacters({ includeArchived: true })) {
      if (c.gearSource !== 'armory' || ageMs(c.gearUpdatedAt, now) < settings.maxAgeMs) continue
      if (clearArmoryGear(repo, c.id, now)) {
        report.cleared += 1
        settings.onCharacterUpdated?.(c.id)
      }
    }
  }

  async function runOnce(): Promise<RefreshReport | null> {
    if (running || stopped) return null
    running = true
    const report: RefreshReport = { refreshed: 0, notFound: 0, failed: 0, cleared: 0 }
    try {
      await refreshDue(report)
      dropExpired(report)
      if (report.refreshed + report.notFound + report.failed + report.cleared > 0)
        log.info(
          `armory refresh: ${report.refreshed} refreshed, ${report.notFound} not found, ${report.failed} failed, ${report.cleared} cleared`,
        )
      return report
    } finally {
      running = false
    }
  }

  function pass(): void {
    runOnce().catch((err: unknown) => log.error('armory refresh crashed', err))
  }

  return {
    runOnce,
    start() {
      if (stopped || timers) return
      timers = { first: setTimeout(pass, settings.firstRunDelayMs), every: setInterval(pass, settings.intervalMs) }
      timers.first.unref()
      timers.every.unref()
    },
    stop() {
      stopped = true
      if (timers) {
        clearTimeout(timers.first)
        clearInterval(timers.every)
        timers = null
      }
    },
  }
}
