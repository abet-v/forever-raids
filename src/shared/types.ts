// Domain types shared by the server, the Discord bot and the web client.
// Keep this file free of runtime dependencies: it is imported on both sides.

export const CLASS_KEYS = [
  'WARRIOR',
  'PALADIN',
  'HUNTER',
  'ROGUE',
  'PRIEST',
  'SHAMAN',
  'MAGE',
  'WARLOCK',
  'DRUID',
] as const
export type ClassKey = (typeof CLASS_KEYS)[number]

export const ROLES = ['tank', 'healer', 'melee', 'ranged'] as const
export type Role = (typeof ROLES)[number]

/** Spec keys are defined in src/shared/game/specs.ts (SPEC_KEYS). */
export type SpecKey = string

/**
 * confirmed: will come. tentative: maybe. late: will come, but late.
 * bench: available as a substitute. absent: will not come.
 */
export const SIGNUP_STATUSES = ['confirmed', 'late', 'tentative', 'bench', 'absent'] as const
export type SignupStatus = (typeof SIGNUP_STATUSES)[number]

/** Statuses that count as "in the raid" for the composition. */
export const PRESENT_STATUSES: readonly SignupStatus[] = ['confirmed', 'late']

export const RAID_STATUSES = ['planned', 'done', 'cancelled'] as const
export type RaidStatus = (typeof RAID_STATUSES)[number]

export type SignupSource = 'web' | 'discord' | 'officer'
export type SessionRole = 'officer' | 'member'

// ---------------------------------------------------------------------------
// Gear

export const GEAR_SLOTS = [
  'head',
  'neck',
  'shoulder',
  'back',
  'chest',
  'shirt',
  'tabard',
  'wrist',
  'hands',
  'waist',
  'legs',
  'feet',
  'finger1',
  'finger2',
  'trinket1',
  'trinket2',
  'mainhand',
  'offhand',
  'ranged',
] as const
export type GearSlot = (typeof GEAR_SLOTS)[number]

/** armory: Blizzard Profile API. raiderio: Raider.IO Forever API (no key, can lag). addon: pasted in-game export. */
export type GearSource = 'armory' | 'raiderio' | 'addon' | 'manual'

export interface GearItem {
  slot: GearSlot
  itemId: number
  /** English name, when known. */
  name: string | null
  /** French name (frFR client), when known. */
  nameFr: string | null
  /** 0 poor, 1 common, 2 uncommon, 3 rare, 4 epic, 5 legendary. */
  quality: number | null
  /** Wowhead icon name, e.g. "inv_helmet_09". */
  icon: string | null
  itemLevel: number | null
  enchantId: number | null
  /** Human-readable enchant text, when known. */
  enchant: string | null
  /** Random enchantment ("of the Bear") id, when present. */
  suffixId: number | null
  /** Extra numeric ids from the item link (bonus ids, gems...), kept for tooltips. */
  extra: number[]
}

export interface TalentTree {
  name: string
  points: number
}

export interface GearSnapshot {
  source: GearSource
  /** ISO timestamp of the capture. */
  capturedAt: string
  items: GearItem[]
  level: number | null
  race: string | null
  guild: string | null
  /** Points per talent tree, in the game's tree order. */
  talents: TalentTree[] | null
  /** Spec key inferred from the talent points, when they are known. */
  detectedSpec: SpecKey | null
  /**
   * Average item level of the equipped items with a known level: shirt and tabard excluded, ranged
   * included, a two-hander with an empty off-hand counted twice. Null when no level is known.
   */
  averageItemLevel: number | null
}

// ---------------------------------------------------------------------------
// Characters

export interface Character {
  id: number
  name: string
  /** Forever characters carry a surname; null when unknown. */
  surname: string | null
  class: ClassKey
  spec: SpecKey
  offspec: SpecKey | null
  race: string | null
  level: number | null
  discordUserId: string | null
  discordName: string | null
  note: string | null
  ilvl: number | null
  gearSource: GearSource | null
  gearUpdatedAt: string | null
  archived: boolean
  createdAt: string
  updatedAt: string
}

export interface AttendanceStats {
  /** Raids marked done since the character joined the roster. */
  eligible: number
  /** Of those, raids the character attended. */
  attended: number
  /** Raids the character signed up to as confirmed or late, any time. */
  signedUp: number
  /** attended / eligible, null when eligible is 0. */
  rate: number | null
}

export interface CharacterListItem extends Character {
  attendance: AttendanceStats
}

export interface CharacterRaidEntry {
  raidId: number
  title: string
  instance: string
  startsAt: string
  raidStatus: RaidStatus
  signupStatus: SignupStatus
  spec: SpecKey
  attended: boolean | null
}

export interface CharacterDetail extends Character {
  gear: GearSnapshot | null
  raids: CharacterRaidEntry[]
  attendance: AttendanceStats
}

// ---------------------------------------------------------------------------
// Raids and sign-ups

export interface Raid {
  id: number
  title: string
  /** Raid key from src/shared/game/raids.ts. */
  instance: string
  size: number
  /** ISO timestamp, UTC. */
  startsAt: string
  durationMinutes: number | null
  description: string | null
  leader: string | null
  status: RaidStatus
  signupsLocked: boolean
  discordChannelId: string | null
  discordMessageId: string | null
  discordEventId: string | null
  logUrl: string | null
  report: string | null
  /** Boss keys from the instance's boss list. */
  bossesKilled: string[]
  createdAt: string
  updatedAt: string
}

export type StatusCounts = Record<SignupStatus, number>
export type RoleCounts = Record<Role, number>

export interface RaidSummary extends Raid {
  counts: StatusCounts
  /** Roles of confirmed + late sign-ups. */
  roleCounts: RoleCounts
  /** Sign-ups ticked present in the raid report (0 until the raid is closed). */
  attendedCount: number
  /** When the recap was last published (src/shared/recap.ts), null without one. */
  recapAt: string | null
}

export interface Signup {
  id: number
  raidId: number
  characterId: number
  status: SignupStatus
  /** Spec played in this raid (defaults to the character's spec). */
  spec: SpecKey
  comment: string | null
  /** Raid group 1..8, null when not placed. */
  groupNo: number | null
  /** Slot inside the group, 0..4. */
  groupPos: number | null
  /** Filled after the raid: true present, false absent, null unknown. */
  attended: boolean | null
  source: SignupSource
  createdAt: string
  updatedAt: string
  character: Character
}

export interface RaidDetail extends Raid {
  signups: Signup[]
  /** When the recap was last published (src/shared/recap.ts), null without one. */
  recapAt: string | null
}

// ---------------------------------------------------------------------------
// Misc

export interface AuditEntry {
  id: number
  at: string
  actor: string
  action: string
  raidId: number | null
  characterId: number | null
  details: string | null
}

export interface DiscordChannel {
  id: string
  name: string
  parent: string | null
}

// ---------------------------------------------------------------------------
// Armory directory: character autocomplete and lookup

/** Where a suggestion comes from, most trusted first: the site's roster, the guild's armory roster, Raider.IO's search. */
export type ArmorySuggestionSource = 'roster' | 'guild' | 'raiderio'

/** One line of the character autocomplete. */
export interface ArmorySuggestion {
  name: string
  surname: string | null
  /** Null only when the source does not say (never for 'roster' and 'guild'). */
  class: ClassKey | null
  level: number | null
  /** Member of the guild set in Réglages, per its armory roster. */
  inGuild: boolean
  /** Id on the site when the character is already in the roster. */
  characterId: number | null
  /** Archived roster character: it cannot sign up until an officer restores it. */
  archived: boolean
  source: ArmorySuggestionSource
}

/** A character as the armory knows it, shown for confirmation before it joins the roster. */
export interface ArmoryCharacter {
  name: string
  surname: string
  class: ClassKey
  level: number | null
  /** French race name. */
  race: string | null
  faction: 'Alliance' | 'Horde' | null
  guild: { name: string; slug: string | null } | null
  /** Member of the guild set in Réglages. */
  inGuild: boolean
  /** Spec read from the talents, null when unknown (low level, no talents, Raider.IO without them). */
  detectedSpec: SpecKey | null
  /** Blizzard portrait, null when unavailable. */
  avatarUrl: string | null
  /** Id on the site when the character is already in the roster. */
  characterId: number | null
  source: 'battlenet' | 'raiderio'
  /** Why this character cannot raid with the guild (other faction or ruleset), null when it can. */
  problem: 'wrong_faction' | 'wrong_ruleset' | null
  /** French explanation of `problem`, null when there is none. */
  problemMessage: string | null
}

export type ArmoryLookup =
  | { status: 'found'; character: ArmoryCharacter }
  /** The armory answered: no such character (or hidden: level under 10, private profile, never logged out). */
  | { status: 'not_found'; message: string }
  /** No source configured, or the source failed: the class has to be picked by hand. */
  | { status: 'unavailable'; message: string }

/** The guild whose armory roster feeds the autocomplete, found from the guild name in Réglages. */
export interface ArmoryGuild {
  /** Exact in-game name, as Blizzard spells it. */
  name: string
  /** Blizzard slug: lower case, dashes, accents kept. */
  slug: string
  memberCount: number
}

export interface PublicConfig {
  guildName: string
  faction: 'Alliance' | 'Horde'
  region: string
  /** Role of the current session, null when not logged in. */
  role: SessionRole | null
  /** When true, members must enter the guild code before using the site. */
  memberCodeRequired: boolean
  /** The guild's time zone (IANA name): raid weeks start at the reset in it. */
  timeZone: string
  discord: {
    /** A bot token is configured. */
    enabled: boolean
    /** The bot is connected to the gateway. */
    ready: boolean
    /** Discord server the bot serves, to build message links. */
    guildId: string | null
    guildName: string | null
    channelId: string | null
    channelName: string | null
    inviteUrl: string | null
  }
  armory: {
    /** Automatic gear refresh is available. */
    enabled: boolean
    /** Where refreshes come from: the Blizzard API (key configured) or Raider.IO (fallback). */
    source: 'battlenet' | 'raiderio' | null
    /** Ruleset slug of the guild, e.g. "normal". */
    ruleset: string
    /** Characters can be looked up by name (Battle.net, or Raider.IO without a key). */
    lookup: boolean
    /** Guild found on the armory from the guild name; its members are suggested first. */
    guild: ArmoryGuild | null
  }
}

export interface Settings {
  guildName: string
  discordGuildId: string | null
  discordChannelId: string | null
  /** Minutes before the raid start to post a reminder; 0 disables it. */
  reminderMinutes: number
  /** Create a Discord scheduled event when announcing a raid. */
  discordEvents: boolean
  /** Role id to mention in announcements, null for none. */
  announceRoleId: string | null
  /**
   * Read-only: the guild found on the armory when the guild name was last saved (null when not
   * found or no armory). PUT /settings ignores it; the server sets it.
   */
  armoryGuild: ArmoryGuild | null
  /**
   * Read-only, like armoryGuild: how the last armory lookup of the guild name went. 'found'
   * (armoryGuild is set), 'not_found' (the armory has no guild of our faction and ruleset by
   * that name), 'failed' (the armory did not answer, see armoryGuildError), 'pending' (still
   * looking: a 'settings' live event follows), null (never looked up).
   */
  armoryGuildStatus: ArmoryGuildStatus | null
  /** Read-only: why the last lookup failed (French), when armoryGuildStatus is 'failed'. */
  armoryGuildError: string | null
}

export type ArmoryGuildStatus = 'found' | 'not_found' | 'failed' | 'pending'

/** Live update pushed over /api/events (server-sent events). */
export type LiveEvent =
  | { type: 'raid'; raidId: number }
  | { type: 'raid-deleted'; raidId: number }
  | { type: 'character'; characterId: number }
  | { type: 'settings' }
  /** Loot of a raid changed (import, correction, item names and icons arriving from Wowhead). */
  | { type: 'loot'; raidId: number }
  /** Who does what on the bosses of a raid changed. */
  | { type: 'strat'; raidId: number }
  /** Strategy notes of an instance changed: every raid of that instance shows them. */
  | { type: 'strat-notes'; instance: string }
  /** The recap of a raid was published, replaced or removed. */
  | { type: 'recap'; raidId: number }
  /** Someone's availability for a raid week changed (src/shared/availability.ts). */
  | { type: 'availability'; week: string }
  /** Someone's usual raid preferences changed. */
  | { type: 'preferences' }
