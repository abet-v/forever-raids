// Loot won in raids: the in-game add-on's export (the "!FRL1!" code of /butin export) and what
// the site stores and shows. Shared by the server and the client: no runtime dependency here.

import type { Character, ClassKey, RaidStatus } from './types.ts'

/**
 * How an item was given: sr soft reserve, ms main spec ("besoin"), os off spec ("second"),
 * free handed out without a roll, de to the disenchanter.
 */
export const LOOT_KINDS = ['sr', 'ms', 'os', 'free', 'de'] as const
export type LootKind = (typeof LOOT_KINDS)[number]

export function isLootKind(v: unknown): v is LootKind {
  return typeof v === 'string' && (LOOT_KINDS as readonly string[]).includes(v)
}

/** Badge labels. */
export const LOOT_KIND_LABELS: Record<LootKind, string> = {
  sr: 'Réservation SR',
  ms: 'Besoin MS',
  os: 'Second OS',
  free: 'Attribué',
  de: 'Désenchantement',
}

/** Column headers and compact badges. */
export const LOOT_KIND_SHORT: Record<LootKind, string> = {
  sr: 'SR',
  ms: 'MS',
  os: 'OS',
  free: 'Attribué',
  de: 'DE',
}

// ---------------------------------------------------------------------------
// The add-on's export, version 1, as decodeLootCode (src/server/loot/code.ts) returns it:
// validated, with every optional field filled (null, 0 or "").

export interface LootExportZone {
  /** Instance name in the client's language, "" when unknown. */
  name: string
  instanceId: number | null
  size: number | null
}

/** [player name "Firstname Surname", class token or ""]. */
export type LootExportPlayer = [name: string, cls: string]

export interface LootExportBoss {
  /** Encounter id, null when unknown. */
  id: number | null
  name: string
  /** Unix seconds. */
  at: number
}

export interface LootExportReserve {
  item: number
  player: string
  class: string
  plus: number
  note: string
}

export interface LootExportAward {
  /** Unique per award, stable across exports of the same session. */
  uid: string
  item: number
  itemString: string
  name: string
  quality: number | null
  /** 0 when unknown. */
  ilvl: number
  player: string
  class: string
  /** Unknown kinds read as "free". */
  kind: LootKind
  roll: number | null
  boss: number | null
  bossName: string
  /** Unix seconds. */
  at: number
  by: string
  /** Handed over (trade done), or kept by the master looter who won it. */
  traded: boolean
  note: string
}

export interface LootExport {
  v: 1
  kind: 'loot'
  addon: string
  /** Session id: one evening in one instance. */
  id: string
  /** Unix seconds. */
  startedAt: number
  /** Unix seconds, null while the session is still open in game. */
  endedAt: number | null
  zone: LootExportZone
  exportedBy: string
  players: LootExportPlayer[]
  bosses: LootExportBoss[]
  reserves: LootExportReserve[]
  awards: LootExportAward[]
}

// ---------------------------------------------------------------------------
// Stored loot, as the API returns it

/** The roster character an award or a reserve is linked to. */
export type LootCharacter = Pick<Character, 'id' | 'name' | 'surname' | 'class' | 'spec' | 'archived'>

export type LootSource = 'addon' | 'manual'

export interface LootAward {
  id: number
  raidId: number
  /** Add-on session the award came from; null for one added by hand. */
  sessionId: string | null
  source: LootSource
  itemId: number
  /** The game's "item:..." string, null when unknown (added by hand). */
  itemString: string | null
  /** Bonus ids of the item string (Forever's random suffixes), for the Wowhead tooltip. */
  bonusIds: number[]
  /** The game's name (with its suffix), else Wowhead's French name, else its English one. */
  itemName: string | null
  itemQuality: number | null
  itemLevel: number | null
  /** Wowhead icon name, once the item is in the site's cache. */
  itemIcon: string | null
  /** Winner as the game wrote it, "Firstname Surname". */
  playerName: string
  playerClass: ClassKey | null
  /** Null when the winner is not in the roster. */
  character: LootCharacter | null
  kind: LootKind
  roll: number | null
  /** Boss key of the raid's instance (src/shared/game/raids.ts), when it matched one. */
  bossKey: string | null
  bossName: string | null
  /** ISO timestamp. */
  awardedAt: string
  awardedBy: string | null
  traded: boolean
  note: string | null
  /** An officer corrected it: a later import of the same evening keeps the correction. */
  edited: boolean
}

export interface LootRaidRef {
  id: number
  title: string
  instance: string
  startsAt: string
  status: RaidStatus
}

export interface LootAwardWithRaid extends LootAward {
  raid: LootRaidRef
}

export interface LootReserve {
  sessionId: string
  itemId: number
  itemName: string | null
  itemQuality: number | null
  itemIcon: string | null
  playerName: string
  playerClass: ClassKey | null
  character: LootCharacter | null
  plus: number
  note: string | null
  /** The reserver won this item that evening. */
  won: boolean
}

/** One import of an add-on session into a raid. */
export interface LootImportInfo {
  sessionId: string
  addon: string | null
  zoneName: string | null
  startedAt: string
  endedAt: string | null
  exportedBy: string | null
  importedAt: string
  importedBy: string
  awards: number
  reserves: number
  players: number
}

/** GET /api/raids/:id/loot */
export interface RaidLoot {
  raidId: number
  awards: LootAward[]
  reserves: LootReserve[]
  imports: LootImportInfo[]
}

/** GET /api/loot: what the stats page aggregates (in the browser: a guild's loot stays small). */
export interface LootOverview {
  awards: LootAwardWithRaid[]
  /** Raids that are not cancelled, with the characters marked present (sign-ups attended). */
  raids: (LootRaidRef & { attended: number[] })[]
  /** Every character named by an award or an attendance above. */
  characters: LootCharacter[]
}

// ---------------------------------------------------------------------------
// Import from the add-on: preview, then import

export type LootWarningCode = 'date' | 'zone' | 'unmatched' | 'moved' | 'open' | 'not_traded' | 'empty'

export interface LootWarning {
  code: LootWarningCode
  /** French sentence for the officer. */
  message: string
}

export interface LootPreviewAward {
  uid: string
  itemId: number
  bonusIds: number[]
  itemName: string | null
  itemQuality: number | null
  itemLevel: number | null
  playerName: string
  playerClass: ClassKey | null
  character: LootCharacter | null
  kind: LootKind
  roll: number | null
  bossKey: string | null
  bossName: string | null
  awardedAt: string
  traded: boolean
  note: string | null
  /** Already imported and corrected by an officer: the correction stays. */
  keepsCorrection: boolean
  /** Already imported and then removed by an officer: it stays removed. */
  staysRemoved: boolean
}

export interface LootPreview {
  session: {
    id: string
    addon: string
    zoneName: string | null
    zoneSize: number | null
    startedAt: string
    endedAt: string | null
    exportedBy: string | null
    players: number
  }
  awards: LootPreviewAward[]
  reserves: { total: number; unmatched: string[] }
  attendance: {
    /** Sign-ups whose character was seen in the raid group. */
    seen: number
    /** Of those, the ones whose presence is not noted yet: the import would tick them. */
    toMark: number
    /** Players seen in game who are not signed up to this raid. */
    notSignedUp: string[]
  }
  /** Bosses killed that evening that match the raid's instance, and the ones not ticked yet. */
  bosses: { key: string; name: string; alreadyMarked: boolean }[]
  /** Kills that match no boss of the instance (shown, never ticked). */
  otherBosses: string[]
  warnings: LootWarning[]
  /** The same evening was already imported into this raid: importing again updates it. */
  replaces: { importedAt: string; awards: number } | null
  /** The same evening was imported into another raid: importing here moves it. */
  movesFrom: LootRaidRef | null
}

export interface LootImportResult {
  loot: RaidLoot
  awards: number
  attendanceMarked: number
  bossesMarked: number
  replaced: boolean
  movedFrom: LootRaidRef | null
}
