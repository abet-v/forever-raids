// An evening exported by the in-game add-on (/butin export), as the JSON inside the code.
// Molten Core on Thursday 2026-12-10, 20:00 to 23:00 in Paris.

/** 2026-12-10 19:00 UTC, in Unix seconds. */
export const START = 1_796_929_200
export const RAID_START = '2026-12-10T19:00:00.000Z'
export const SESSION_ID = 'k3f9a2c71b'

type Json = Record<string, unknown>

/** The n-th award of the evening, with every field the add-on writes. */
export function award(n: number, overrides: Json = {}): Json {
  return {
    uid: `${SESSION_ID}-${n}`,
    item: 18203,
    itemString: 'item:18203::::::::60:::::',
    name: 'Brassards d’Eskhandar',
    quality: 4,
    ilvl: 66,
    player: 'Sarouelman-Lebabos',
    class: 'SHAMAN',
    kind: 'sr',
    roll: null,
    boss: 663,
    bossName: 'Lucifron',
    at: START + 1600,
    by: 'Sokushi-Seigen',
    traded: true,
    note: '',
    ...overrides,
  }
}

export function sampleSession(overrides: Json = {}): Json {
  return {
    v: 1,
    kind: 'loot',
    addon: '1.0.0',
    id: SESSION_ID,
    startedAt: START,
    endedAt: START + 3 * 3600,
    zone: { name: 'Cœur du Magma', instanceId: 409, size: 40 },
    exportedBy: 'Sokushi-Seigen',
    players: [
      ['Sokushi-Seigen', 'PRIEST'],
      ['Sarouelman-Lebabos', 'SHAMAN'],
      ['Alicia-Brisecorne', 'PRIEST'],
    ],
    bosses: [
      { id: 663, name: 'Lucifron', at: START + 1500 },
      { id: 664, name: 'Magmadar', at: START + 3000 },
    ],
    reserves: [
      { item: 18203, player: 'Sarouelman-Lebabos', class: 'SHAMAN', plus: 0, note: '' },
      { item: 16800, player: 'Sokushi-Seigen', class: 'PRIEST', plus: 1, note: 'pour le set' },
    ],
    awards: [
      award(1),
      award(2, {
        item: 16800,
        itemString: 'item:16800::::::::60:::::',
        name: 'Bottes d’Arcaniste',
        player: 'Alicia-Brisecorne',
        class: 'PRIEST',
        kind: 'ms',
        roll: 87,
        boss: 664,
        bossName: 'Magmadar',
        at: START + 3100,
      }),
    ],
    ...overrides,
  }
}
