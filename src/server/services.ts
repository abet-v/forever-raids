// Interfaces of the optional services plugged into the HTTP app. Keeping them here lets the
// routes, the Discord bot and the gear module be developed and tested separately.

import type {
  ArmoryGuild,
  ArmoryLookup,
  ArmorySuggestion,
  Character,
  DiscordChannel,
  GearSnapshot,
  PublicConfig,
  Raid,
} from '../shared/types.ts'

export interface DiscordService {
  status(): PublicConfig['discord']
  /** Text channels of the configured Discord server the bot can see (officer settings page). */
  listChannels(): Promise<DiscordChannel[]>
  /** Roles of the Discord server, to pick the one mentioned in announcements. */
  listRoles(): Promise<{ id: string; name: string; mentionable: boolean }[]>
  /**
   * Posts the announcement of a raid, or edits it when it already exists. Returns the message URL.
   * repost: false (background updates) never posts a new message when the old one was deleted:
   * that would ping the role again for a mere edit.
   */
  announce(raidId: number, opts?: { repost?: boolean }): Promise<{ url: string | null }>
  /** Deletes the announcement and scheduled event of a raid (raid deleted or cancelled). */
  removeAnnouncement(raid: Raid): Promise<void>
  /** Stops timers and closes the gateway connection. */
  shutdown(): Promise<void>
}

export interface GearService {
  /** Automatic refresh is available (Battle.net key, or the Raider.IO fallback). */
  readonly armoryEnabled: boolean
  /** Which source fetchFromArmory uses. */
  readonly armorySource: 'battlenet' | 'raiderio' | null
  /**
   * Fetches the character's current gear from the armory. Throws HttpError on failure.
   * maxWaitMs: longest wait for a turn in the request queue (`armory_busy` past it).
   */
  fetchFromArmory(character: Character, opts?: { maxWaitMs?: number }): Promise<GearSnapshot>
  /** Parses a gear export pasted by the player (in-game add-on string). Throws ValidationError when invalid. */
  parseImport(text: string, character: Character): Promise<GearSnapshot>
  /** Character autocomplete and lookup, shared by the site and the Discord bot. */
  readonly directory: ArmoryDirectory
  /**
   * Fetches a just-added character's gear in the background, so its sheet fills in without a
   * click. No-op without an armory or a surname; coalesced with any refresh already running.
   * Bounded: past a few pending fetches, or a long request queue, it is left to the periodic
   * refresh (so creating characters in bulk cannot pile up armory requests).
   */
  refreshSoon(characterId: number): void
  /**
   * Fetches Wowhead's data (names, quality, icon) of these items into the item cache, skipping
   * the fresh ones. Never throws. Optional: test doubles leave it out.
   */
  cacheItems?(itemIds: readonly number[]): Promise<void>
  /** Stops background jobs (periodic refresh). */
  shutdown(): void
}

/**
 * Finds characters by name for the "add a character" flows: suggestions while typing, then
 * the armory's own record (class, level, guild) so nobody has to pick a class by hand.
 */
export interface ArmoryDirectory {
  /** A source can be asked (Battle.net, or Raider.IO without a key): lookups and suggestions beyond the roster work. */
  readonly enabled: boolean
  /**
   * Suggestions for what was typed (a first name, a surname or both; 2+ letters): roster
   * characters first, then guild members, then Raider.IO. Upstream failures are logged and
   * leave out that source; this never throws for them.
   */
  search(query: string, opts?: { limit?: number }): Promise<ArmorySuggestion[]>
  /**
   * One character by first name and surname (a spelling without its accents is found when only
   * one character has it). Upstream failures and slowness give `unavailable`. portrait: false
   * skips the portrait (one request less), for callers that never show it.
   */
  lookup(name: string, surname: string, opts?: { portrait?: boolean }): Promise<ArmoryLookup>
  /**
   * The guild with this in-game name on the armory, null when not found or no Battle.net key.
   * A guild of the other faction counts as not found. Upstream failures (timeout, Blizzard
   * down or refusing the key) throw an HttpError with a French message: callers that must not
   * fail (saving Réglages, start-up) catch it and store no guild.
   */
  resolveGuild(name: string): Promise<ArmoryGuild | null>
}
