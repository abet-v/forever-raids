// Loot statistics, from GET /api/loot: who won what, filtered by instance, period and kinds of
// award. Pure functions, tested in tests/client/loot-stats.test.ts.

import { RAIDS, RAID_LIST } from '../../../shared/game/raids.ts'
import {
  LOOT_KINDS,
  type LootAward,
  type LootAwardWithRaid,
  type LootCharacter,
  type LootKind,
  type LootOverview,
  type LootReserve,
} from '../../../shared/loot.ts'
import type { ClassKey } from '../../../shared/types.ts'

const DAY_MS = 86_400_000

export const LOOT_PERIODS = ['all', '90', '30'] as const
export type LootPeriod = (typeof LOOT_PERIODS)[number]
export const PERIOD_LABELS: Record<LootPeriod, string> = { all: 'Tout', '90': '90 derniers jours', '30': '30 derniers jours' }

export function isLootPeriod(v: unknown): v is LootPeriod {
  return typeof v === 'string' && (LOOT_PERIODS as readonly string[]).includes(v)
}

export interface LootFilters {
  /** Instance key, null for all. */
  instance: string | null
  period: LootPeriod
  /** Kinds of award counted (disenchanted items are not loot anyone wins, by default). */
  kinds: readonly LootKind[]
}

export const DEFAULT_KINDS: readonly LootKind[] = ['sr', 'ms', 'os', 'free']
export const DEFAULT_FILTERS: LootFilters = { instance: null, period: 'all', kinds: DEFAULT_KINDS }

/** Kinds from the URL ("sr,ms"), the defaults when missing or unreadable. */
export function parseKinds(raw: string | null): LootKind[] {
  if (raw == null) return [...DEFAULT_KINDS]
  const kinds = LOOT_KINDS.filter((k) => raw.split(',').includes(k))
  return kinds.length > 0 ? kinds : [...DEFAULT_KINDS]
}

/** A raid in the instance and the period chosen. */
export function raidInScope(raid: { instance: string; startsAt: string }, f: Pick<LootFilters, 'instance' | 'period'>, now: number): boolean {
  if (f.instance && raid.instance !== f.instance) return false
  if (f.period === 'all') return true
  return Date.parse(raid.startsAt) >= now - Number(f.period) * DAY_MS
}

/** Instances with loot or attendance, in the game's order. */
export function lootInstances(overview: LootOverview): string[] {
  const seen = new Set<string>()
  for (const r of overview.raids) seen.add(r.instance)
  for (const a of overview.awards) seen.add(a.raid.instance)
  const known = RAID_LIST.map((r) => r.key).filter((k) => seen.has(k))
  return [...known, ...[...seen].filter((k) => !RAIDS[k]).sort()]
}

/** "Alicia Brisecorne", or the first name alone when the surname is unknown. */
export function characterLabel(c: Pick<LootCharacter, 'name' | 'surname'>): string {
  return c.surname ? `${c.name} ${c.surname}` : c.name
}

/** Same player whatever the award: their character, else the name the game gave. */
export function playerKeyOf(a: Pick<LootAward, 'character' | 'playerName'>): string {
  return a.character ? `c:${a.character.id}` : `n:${a.playerName.normalize('NFC').trim().toLocaleLowerCase('fr-FR')}`
}

// ---------------------------------------------------------------------------
// Per-player table

export interface LootPlayerRow {
  key: string
  name: string
  playerClass: ClassKey | null
  character: LootCharacter | null
  total: number
  sr: number
  ms: number
  os: number
  /** Given out (free) and disenchanted, when counted. */
  other: number
  /** Raids of the scope the player was at: attendance noted present, or an award won. */
  raids: number
  /** total / raids. */
  perRaid: number | null
  /** Newest award counted. */
  last: LootAwardWithRaid | null
}

const BUCKET: Record<LootKind, 'sr' | 'ms' | 'os' | 'other'> = { sr: 'sr', ms: 'ms', os: 'os', free: 'other', de: 'other' }

export function playerRows(overview: LootOverview, f: LootFilters, now: number): LootPlayerRow[] {
  const characters = new Map(overview.characters.map((c) => [c.id, c]))
  const rows = new Map<string, LootPlayerRow & { raidIds: Set<number> }>()
  const rowFor = (key: string, init: () => Pick<LootPlayerRow, 'name' | 'playerClass' | 'character'>) => {
    let row = rows.get(key)
    if (!row) {
      row = { key, ...init(), total: 0, sr: 0, ms: 0, os: 0, other: 0, raids: 0, perRaid: null, last: null, raidIds: new Set() }
      rows.set(key, row)
    }
    return row
  }
  const forCharacter = (c: LootCharacter) => () => ({ name: characterLabel(c), playerClass: c.class, character: c })

  for (const raid of overview.raids) {
    if (!raidInScope(raid, f, now)) continue
    for (const id of raid.attended) {
      const c = characters.get(id)
      if (c) rowFor(`c:${id}`, forCharacter(c)).raidIds.add(raid.id)
    }
  }
  for (const a of overview.awards) {
    if (!raidInScope(a.raid, f, now)) continue
    const row = rowFor(
      playerKeyOf(a),
      a.character ? forCharacter(a.character) : () => ({ name: a.playerName, playerClass: a.playerClass, character: null }),
    )
    // Winning something proves the presence, counted or not.
    row.raidIds.add(a.raid.id)
    if (!f.kinds.includes(a.kind)) continue
    row.total += 1
    row[BUCKET[a.kind]] += 1
    if (!row.last || a.awardedAt > row.last.awardedAt) row.last = a
  }
  return [...rows.values()].map(({ raidIds, ...row }) => ({
    ...row,
    raids: raidIds.size,
    perRaid: raidIds.size > 0 ? row.total / raidIds.size : null,
  }))
}

export const SORT_KEYS = ['name', 'total', 'sr', 'ms', 'os', 'other', 'raids', 'perRaid', 'last'] as const
export type LootSortKey = (typeof SORT_KEYS)[number]
export type SortDir = 'asc' | 'desc'

export function isSortKey(v: unknown): v is LootSortKey {
  return typeof v === 'string' && (SORT_KEYS as readonly string[]).includes(v)
}

/** Direction a column sorts in on its first click: names A to Z, numbers biggest first. */
export function defaultDir(key: LootSortKey): SortDir {
  return key === 'name' ? 'asc' : 'desc'
}

const collator = new Intl.Collator('fr-FR', { sensitivity: 'base' })

/** Sorted copy; empty values (no raid, no item) last whatever the direction, ties by name. */
export function sortRows(rows: readonly LootPlayerRow[], key: LootSortKey, dir: SortDir): LootPlayerRow[] {
  const value = (r: LootPlayerRow): number | string | null =>
    key === 'name' ? r.name : key === 'last' ? (r.last?.awardedAt ?? null) : key === 'perRaid' ? r.perRaid : r[key]
  const sign = dir === 'asc' ? 1 : -1
  return [...rows].sort((a, b) => {
    const va = value(a)
    const vb = value(b)
    if (va == null || vb == null) {
      if (va != null) return -1
      if (vb != null) return 1
    } else if (va !== vb) {
      return sign * (typeof va === 'string' && typeof vb === 'string' ? collator.compare(va, vb) : va < vb ? -1 : 1)
    }
    return collator.compare(a.name, b.name)
  })
}

// ---------------------------------------------------------------------------
// Feed and search

/** Lower case, accents aside: "Épée" finds "epee". */
export function fold(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '').toLocaleLowerCase('fr-FR').trim()
}

/** Awards in the scope and kinds, newest first, matching the search (item, item id or player). */
export function lootFeed(overview: LootOverview, f: LootFilters, query: string, now: number): LootAwardWithRaid[] {
  const q = fold(query)
  return overview.awards
    .filter((a) => raidInScope(a.raid, f, now) && f.kinds.includes(a.kind))
    .filter(
      (a) =>
        !q ||
        String(a.itemId) === q ||
        fold(a.itemName ?? '').includes(q) ||
        fold(a.playerName).includes(q) ||
        (a.character != null && fold(characterLabel(a.character)).includes(q)),
    )
    .sort((a, b) => (a.awardedAt === b.awardedAt ? b.id - a.id : a.awardedAt < b.awardedAt ? 1 : -1))
}

// ---------------------------------------------------------------------------
// A character's loot and a raid's loot

export function countByKind(awards: readonly Pick<LootAward, 'kind'>[]): Record<LootKind, number> {
  const counts = Object.fromEntries(LOOT_KINDS.map((k) => [k, 0])) as Record<LootKind, number>
  for (const a of awards) counts[a.kind] += 1
  return counts
}

export interface BossGroup {
  /** Boss key, "name:<game name>" for a boss the site does not know, "other" for none. */
  key: string
  title: string
  awards: LootAward[]
}

/**
 * A raid's awards by boss: the instance's bosses in their order, then bosses known only by
 * the game's name, then "Autres" (trash, chests, added without a boss). Awards in time order.
 */
export function groupByBoss(awards: readonly LootAward[], instance: string): BossGroup[] {
  const sorted = [...awards].sort((a, b) => (a.awardedAt === b.awardedAt ? a.id - b.id : a.awardedAt < b.awardedAt ? -1 : 1))
  const groups = new Map<string, BossGroup>()
  for (const a of sorted) {
    const key = a.bossKey ?? (a.bossName ? `name:${fold(a.bossName)}` : 'other')
    let group = groups.get(key)
    if (!group) {
      const title = a.bossKey ? (RAIDS[instance]?.bosses.find((b) => b.key === a.bossKey)?.nameFr ?? a.bossName ?? a.bossKey) : (a.bossName ?? 'Autres')
      group = { key, title, awards: [] }
      groups.set(key, group)
    }
    group.awards.push(a)
  }
  const order = (RAIDS[instance]?.bosses ?? []).map((b) => b.key)
  const rank = (g: BossGroup) => {
    if (g.key === 'other') return Number.MAX_SAFE_INTEGER
    const i = order.indexOf(g.key)
    return i >= 0 ? i : order.length
  }
  // Stable: groups of the same rank keep the order of their first award.
  return [...groups.values()].sort((a, b) => rank(a) - rank(b))
}

export interface ReservedItem {
  itemId: number
  itemName: string | null
  itemQuality: number | null
  itemIcon: string | null
  reserves: LootReserve[]
  /** Someone who reserved it got it. */
  won: boolean
}

/** Soft reserves by item, items in name order. */
export function reservesByItem(reserves: readonly LootReserve[]): ReservedItem[] {
  const items = new Map<number, ReservedItem>()
  for (const r of reserves) {
    let item = items.get(r.itemId)
    if (!item) {
      item = { itemId: r.itemId, itemName: r.itemName, itemQuality: r.itemQuality, itemIcon: r.itemIcon, reserves: [], won: false }
      items.set(r.itemId, item)
    }
    item.reserves.push(r)
    if (r.won) item.won = true
  }
  return [...items.values()].sort(
    (a, b) => collator.compare(a.itemName ?? `~${a.itemId}`, b.itemName ?? `~${b.itemId}`) || a.itemId - b.itemId,
  )
}
