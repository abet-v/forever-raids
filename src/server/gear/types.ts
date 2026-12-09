// Types shared inside the gear module. Each source (Battle.net, Raider.IO, the in-game add-on,
// WoWSims) produces a draft; the service enriches its items with Wowhead data and turns it
// into the GearSnapshot stored on the character.

import type { GearSlot, GearSource, SpecKey, TalentTree } from '../../shared/types.ts'

export interface DraftItem {
  slot: GearSlot
  itemId: number
  /** English name given by the source, if any. */
  name: string | null
  /** French name given by the source (Battle.net fr_FR names carry the random suffix). */
  nameFr: string | null
  quality: number | null
  icon: string | null
  /** Item level given by the source; 0 and unknown are null. */
  itemLevel: number | null
  enchantId: number | null
  enchant: string | null
  suffixId: number | null
  /** Bonus ids (Forever random suffixes are bonus ids). */
  extra: number[]
  /** Whether the item is two-handed, when the source says so. */
  twoHand: boolean | null
}

export interface DraftSnapshot {
  source: GearSource
  capturedAt: string
  items: DraftItem[]
  level: number | null
  race: string | null
  guild: string | null
  /** Points per tree in the class's tree order, null when unknown or all zero. */
  talents: TalentTree[] | null
  /** Talent definition id → rank, when the source lists individual talents. */
  ranks: ReadonlyMap<number, number> | null
  /** Spec the source itself names (WoWSims), used when the talents cannot settle it. */
  specHint: SpecKey | null
  /** Average item level reported by the source, used when ours cannot be computed. */
  reportedItemLevel: number | null
  /** Oddities worth a log line (unknown tree names, skipped slots...). */
  warnings: string[]
}

export interface Logger {
  info(message: string): void
  warn(message: string, err?: unknown): void
  error(message: string, err?: unknown): void
}

export const consoleLogger: Logger = {
  info: (message) => console.log(`[gear] ${message}`),
  warn: (message, err) => (err === undefined ? console.warn(`[gear] ${message}`) : console.warn(`[gear] ${message}`, err)),
  error: (message, err) => (err === undefined ? console.error(`[gear] ${message}`) : console.error(`[gear] ${message}`, err)),
}

export interface Clock {
  now(): number
  sleep(ms: number): Promise<void>
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
}
