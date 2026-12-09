// /butin statistics, the raid's loot tab grouping and when the tab shows.

import { describe, expect, it } from 'vitest'
import {
  countByKind,
  DEFAULT_FILTERS,
  groupByBoss,
  lootFeed,
  lootInstances,
  parseKinds,
  playerRows,
  reservesByItem,
  sortRows,
  type LootFilters,
} from '../../src/client/features/loot/stats.ts'
import { actionLabel } from '../../src/client/features/admin/audit.ts'
import { resolveTab } from '../../src/client/features/raid/tabs.ts'
import type { LootAwardWithRaid, LootCharacter, LootOverview, LootRaidRef, LootReserve } from '../../src/shared/loot.ts'

const NOW = Date.parse('2026-12-20T12:00:00.000Z')

const alicia: LootCharacter = { id: 1, name: 'Alicia', surname: 'Brisecorne', class: 'PRIEST', spec: 'disc', archived: false }
const bran: LootCharacter = { id: 2, name: 'Bran', surname: null, class: 'WARRIOR', spec: 'prot', archived: false }
const sarou: LootCharacter = { id: 3, name: 'Sarouelman', surname: 'Lebabos', class: 'SHAMAN', spec: 'rsham', archived: false }

const mc: LootRaidRef = { id: 10, title: 'Cœur du Magma', instance: 'mc', startsAt: '2026-12-17T19:00:00.000Z', status: 'done' }
const ony: LootRaidRef = { id: 11, title: 'Onyxia', instance: 'ony', startsAt: '2026-10-01T19:00:00.000Z', status: 'done' }

let nextId = 100
function award(raid: LootRaidRef, over: Partial<LootAwardWithRaid> = {}): LootAwardWithRaid {
  const id = nextId++
  return {
    id,
    raidId: raid.id,
    sessionId: null,
    source: 'addon',
    itemId: 18203,
    itemString: null,
    bonusIds: [],
    itemName: 'Brassards d’Eskhandar',
    itemQuality: 4,
    itemLevel: 66,
    itemIcon: null,
    playerName: 'Alicia Brisecorne',
    playerClass: 'PRIEST',
    character: alicia,
    kind: 'ms',
    roll: null,
    bossKey: null,
    bossName: null,
    awardedAt: raid.startsAt,
    awardedBy: null,
    traded: true,
    note: null,
    edited: false,
    raid,
    ...over,
  }
}

function overview(): LootOverview {
  return {
    awards: [
      award(mc, { kind: 'sr', awardedAt: '2026-12-17T19:30:00.000Z' }),
      award(mc, { kind: 'ms', itemId: 16800, itemName: 'Bottes d’Arcaniste', awardedAt: '2026-12-17T20:00:00.000Z' }),
      award(mc, { kind: 'de', itemId: 17000, itemName: 'Épaulières', character: sarou, playerName: 'Sarouelman Lebabos', playerClass: 'SHAMAN' }),
      award(ony, { kind: 'os', itemId: 17078, itemName: 'Sabre d’Onyxia', character: bran, playerName: 'Bran', playerClass: 'WARRIOR' }),
      award(ony, { kind: 'free', itemId: 18423, itemName: 'Tête d’Onyxia', character: null, playerName: 'Kaelis Inconnu', playerClass: 'MAGE' }),
    ],
    raids: [
      { ...mc, attended: [1, 2, 3] },
      { ...ony, attended: [1, 2] },
    ],
    characters: [alicia, bran, sarou],
  }
}

const filters = (over: Partial<LootFilters> = {}): LootFilters => ({ ...DEFAULT_FILTERS, ...over })

describe('playerRows', () => {
  it('counts each player’s items by kind, disenchanting aside by default', () => {
    const rows = Object.fromEntries(playerRows(overview(), filters(), NOW).map((r) => [r.name, r]))
    expect(rows['Alicia Brisecorne']).toMatchObject({ key: 'c:1', total: 2, sr: 1, ms: 1, os: 0, other: 0, raids: 2, perRaid: 1 })
    expect(rows['Alicia Brisecorne']!.last?.itemName).toBe('Bottes d’Arcaniste')
    expect(rows['Bran']).toMatchObject({ total: 1, os: 1, raids: 2, perRaid: 0.5 })
    // Present, a disenchanted item not counted: in the table with nothing.
    expect(rows['Sarouelman Lebabos']).toMatchObject({ total: 0, raids: 1, perRaid: 0, last: null })
    // Not in the roster: keyed by name, present where they won.
    expect(rows['Kaelis Inconnu']).toMatchObject({ key: 'n:kaelis inconnu', character: null, playerClass: 'MAGE', total: 1, other: 1, raids: 1 })
  })

  it('follows the instance, the period and the kinds counted', () => {
    const onlyMc = playerRows(overview(), filters({ instance: 'mc' }), NOW)
    expect(onlyMc.map((r) => r.name).sort()).toEqual(['Alicia Brisecorne', 'Bran', 'Sarouelman Lebabos'])
    expect(onlyMc.find((r) => r.name === 'Bran')).toMatchObject({ total: 0, raids: 1 })
    const lastMonth = playerRows(overview(), filters({ period: '30' }), NOW)
    expect(lastMonth.some((r) => r.name === 'Kaelis Inconnu')).toBe(false)
    const withDe = playerRows(overview(), filters({ kinds: ['de'] }), NOW)
    expect(withDe.find((r) => r.name === 'Sarouelman Lebabos')).toMatchObject({ total: 1, other: 1 })
    expect(withDe.find((r) => r.name === 'Alicia Brisecorne')).toMatchObject({ total: 0, raids: 2 })
  })
})

describe('sortRows', () => {
  it('sorts by a column, ties by name, empty values last', () => {
    const rows = playerRows(overview(), filters(), NOW)
    expect(sortRows(rows, 'total', 'desc').map((r) => r.name)).toEqual(['Alicia Brisecorne', 'Bran', 'Kaelis Inconnu', 'Sarouelman Lebabos'])
    expect(sortRows(rows, 'name', 'asc').map((r) => r.name)).toEqual(['Alicia Brisecorne', 'Bran', 'Kaelis Inconnu', 'Sarouelman Lebabos'])
    expect(sortRows(rows, 'last', 'asc').map((r) => r.name)).toEqual(['Bran', 'Kaelis Inconnu', 'Alicia Brisecorne', 'Sarouelman Lebabos'])
    expect(sortRows(rows, 'last', 'desc').at(-1)!.name).toBe('Sarouelman Lebabos')
    expect(sortRows(rows, 'perRaid', 'asc').map((r) => r.perRaid)).toEqual([0, 0.5, 1, 1])
  })
})

describe('lootFeed', () => {
  it('lists the awards counted, newest first, and finds who had an item', () => {
    const o = overview()
    // Same time: the last one recorded first.
    expect(lootFeed(o, filters(), '', NOW).map((a) => a.itemId)).toEqual([16800, 18203, 18423, 17078])
    expect(lootFeed(o, filters(), 'bottes d’arcaniste', NOW).map((a) => a.playerName)).toEqual(['Alicia Brisecorne'])
    expect(lootFeed(o, filters(), 'TETE', NOW).map((a) => a.playerName)).toEqual(['Kaelis Inconnu'])
    expect(lootFeed(o, filters(), '17078', NOW).map((a) => a.playerName)).toEqual(['Bran'])
    expect(lootFeed(o, filters(), 'brisecorne', NOW)).toHaveLength(2)
    expect(lootFeed(o, filters({ kinds: ['de'] }), 'épaul', NOW).map((a) => a.playerName)).toEqual(['Sarouelman Lebabos'])
  })

  it('offers the instances with loot, in the game’s order', () => {
    expect(lootInstances(overview())).toEqual(['ony', 'mc'])
  })
})

describe('a raid’s loot', () => {
  it('groups awards by boss in the instance’s order, unknown bosses next, the rest last', () => {
    const awards = [
      award(mc, { bossName: 'Trash', awardedAt: '2026-12-17T19:05:00.000Z' }),
      award(mc, { bossKey: 'magmadar', bossName: 'Magmadar', awardedAt: '2026-12-17T19:50:00.000Z' }),
      award(mc, { awardedAt: '2026-12-17T21:00:00.000Z' }),
      award(mc, { bossKey: 'lucifron', bossName: 'Lucifron', awardedAt: '2026-12-17T19:30:00.000Z' }),
      award(mc, { bossKey: 'lucifron', bossName: 'Lucifron', awardedAt: '2026-12-17T19:31:00.000Z' }),
    ]
    const groups = groupByBoss(awards, 'mc')
    expect(groups.map((g) => [g.title, g.awards.length])).toEqual([
      ['Lucifron', 2],
      ['Magmadar', 1],
      ['Trash', 1],
      ['Autres', 1],
    ])
  })

  it('puts reserves under their item and says whether one was won', () => {
    const reserve = (itemId: number, playerName: string, won: boolean, itemName: string | null = null): LootReserve => ({
      sessionId: 'k3f9a2c71b',
      itemId,
      itemName,
      itemQuality: 4,
      itemIcon: null,
      playerName,
      playerClass: null,
      character: null,
      plus: 0,
      note: null,
      won,
    })
    const items = reservesByItem([
      reserve(18203, 'Alicia Brisecorne', false, 'Brassards'),
      reserve(16800, 'Bran', true, 'Bottes'),
      reserve(18203, 'Sarouelman Lebabos', true, 'Brassards'),
    ])
    expect(items.map((i) => [i.itemName, i.reserves.map((r) => r.playerName), i.won])).toEqual([
      ['Bottes', ['Bran'], true],
      ['Brassards', ['Alicia Brisecorne', 'Sarouelman Lebabos'], true],
    ])
  })

  it('counts a character’s loot by kind', () => {
    expect(countByKind(overview().awards)).toEqual({ sr: 1, ms: 1, os: 1, free: 1, de: 1 })
  })
})

describe('filters from the URL', () => {
  it('reads the kinds counted, the defaults when missing or unreadable', () => {
    expect(parseKinds(null)).toEqual(['sr', 'ms', 'os', 'free'])
    expect(parseKinds('de,sr')).toEqual(['sr', 'de'])
    expect(parseKinds('rien')).toEqual(['sr', 'ms', 'os', 'free'])
  })
})

describe('the loot tab', () => {
  it('shows for officers, and for members once the raid has loot', () => {
    expect(resolveTab('butin', true, false)).toBe('inscriptions')
    expect(resolveTab('butin', false, true)).toBe('butin')
    expect(resolveTab('bilan', false, true)).toBe('inscriptions')
  })

  it('writes the journal in words', () => {
    expect(actionLabel('loot.import', 'officer')).toBe('a importé le butin de')
    expect(actionLabel('loot.delete', 'officer')).toBe('a retiré un objet du butin de')
  })
})
