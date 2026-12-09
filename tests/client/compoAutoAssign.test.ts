import { beforeEach, describe, expect, it } from 'vitest'
import { autoAssignGroups, playerKind } from '../../src/client/features/compo/autoAssign.ts'
import type { Slot } from '../../src/client/features/compo/layout.ts'
import type { Character, ClassKey, Signup, SignupStatus, SpecKey } from '../../src/shared/types.ts'

let nextId = 1
beforeEach(() => {
  nextId = 1
})

function su(name: string, cls: ClassKey, spec: SpecKey, status: SignupStatus = 'confirmed', slot: [number, number] | null = null): Signup {
  const id = nextId++
  const character: Character = {
    id, name, surname: null, class: cls, spec, offspec: null, race: null, level: 60, discordUserId: null, discordName: null,
    note: null, ilvl: null, gearSource: null, gearUpdatedAt: null, archived: false, createdAt: '', updatedAt: '',
  }
  return {
    id, raidId: 1, characterId: id, status, spec, comment: null, groupNo: slot?.[0] ?? null, groupPos: slot?.[1] ?? null,
    attended: null, source: 'web', createdAt: '', updatedAt: '', character,
  }
}

/** A typical 20-player roster: 2 tanks, 5 healers, 6 melee, 5 casters, 2 hunters. */
function roster20(): Signup[] {
  return [
    su('Bouclier', 'WARRIOR', 'prot'), su('Ourson', 'DRUID', 'bear'),
    su('Soinsoin', 'PRIEST', 'disc'), su('Prière', 'PRIEST', 'disc'), su('Totemix', 'SHAMAN', 'rsham'),
    su('Lumina', 'PALADIN', 'hpal'), su('Sève', 'DRUID', 'rdruid'),
    su('Rage', 'WARRIOR', 'fury'), su('Furie', 'WARRIOR', 'fury'), su('Dague', 'ROGUE', 'combat'),
    su('Ombrelame', 'ROGUE', 'assa'), su('Vindex', 'PALADIN', 'ret'), su('Foudre', 'SHAMAN', 'enh'),
    su('Givre', 'MAGE', 'frost'), su('Brasier', 'MAGE', 'fire'), su('Malefix', 'WARLOCK', 'destro'),
    su('Corrompu', 'WARLOCK', 'affli'), su('Néant', 'PRIEST', 'shadow'),
    su('Flèche', 'HUNTER', 'mm'), su('Pistage', 'HUNTER', 'bm'),
  ]
}

function groupsOf(result: Map<number, Slot>, signups: readonly Signup[]): Map<number, Signup[]> {
  const byId = new Map(signups.map((s) => [s.id, s]))
  const out = new Map<number, Signup[]>()
  for (const [id, slot] of result) {
    const list = out.get(slot.groupNo) ?? []
    list.push(byId.get(id)!)
    out.set(slot.groupNo, list)
  }
  return out
}

function groupOf(result: Map<number, Slot>, s: Signup): number | undefined {
  return result.get(s.id)?.groupNo
}

function expectValidLayout(result: Map<number, Slot>, groups: number) {
  const keys = [...result.values()].map((s) => `${s.groupNo}:${s.groupPos}`)
  expect(new Set(keys).size).toBe(keys.length)
  for (const s of result.values()) {
    expect(s.groupNo).toBeGreaterThanOrEqual(1)
    expect(s.groupNo).toBeLessThanOrEqual(groups)
    expect(s.groupPos).toBeGreaterThanOrEqual(0)
    expect(s.groupPos).toBeLessThanOrEqual(4)
  }
}

describe('autoAssignGroups', () => {
  it('never puts more than 5 players in a group and leaves the overflow out', () => {
    const specs = [
      ['WARRIOR', 'fury'], ['ROGUE', 'combat'], ['MAGE', 'frost'], ['PRIEST', 'disc'], ['HUNTER', 'mm'],
      ['WARLOCK', 'destro'], ['DRUID', 'rdruid'], ['PALADIN', 'hpal'], ['SHAMAN', 'rsham'],
    ] as const
    const signups = Array.from({ length: 45 }, (_, i) => {
      const [cls, spec] = specs[i % specs.length]!
      return su(`Joueur${i}`, cls, spec)
    })
    const result = autoAssignGroups(signups, 40)
    expect(result.size).toBe(40)
    expectValidLayout(result, 8)
    for (const members of groupsOf(result, signups).values()) expect(members.length).toBeLessThanOrEqual(5)

    const small = autoAssignGroups(signups.slice(0, 12), 10)
    expect(small.size).toBe(10)
    expectValidLayout(small, 2)
  })

  it('keeps existing placements and fills around them', () => {
    const fixedHealer = su('Fixe', 'PRIEST', 'disc', 'confirmed', [3, 2])
    const fixedRogue = su('Posé', 'ROGUE', 'combat', 'late', [1, 0])
    const signups = [...roster20(), fixedHealer, fixedRogue].slice(2) // 20 players, 2 of them placed
    const result = autoAssignGroups(signups, 20)
    expect(result.get(fixedHealer.id)).toEqual({ groupNo: 3, groupPos: 2 })
    expect(result.get(fixedRogue.id)).toEqual({ groupNo: 1, groupPos: 0 })
    expect(result.size).toBe(20)
    expectValidLayout(result, 4)
  })

  it('keeps tentative placements but never places tentative, bench or absent players', () => {
    const maybePlaced = su('Peutêtre', 'MAGE', 'fire', 'tentative', [2, 4])
    const maybe = su('Hésite', 'MAGE', 'arcane', 'tentative')
    const bench = su('Banc', 'WARRIOR', 'fury', 'bench')
    const absent = su('Loin', 'ROGUE', 'combat', 'absent', [1, 1])
    const present = su('Là', 'ROGUE', 'combat')
    const result = autoAssignGroups([maybePlaced, maybe, bench, absent, present], 10)
    expect(result.get(maybePlaced.id)).toEqual({ groupNo: 2, groupPos: 4 })
    expect(result.has(maybe.id)).toBe(false)
    expect(result.has(bench.id)).toBe(false)
    expect(result.has(absent.id)).toBe(false)
    expect(result.has(present.id)).toBe(true)
  })

  it('puts the tanks together with a paladin', () => {
    const signups = roster20()
    const result = autoAssignGroups(signups, 20)
    const tanks = signups.filter((s) => playerKind(s) === 'tank')
    const tankGroup = groupOf(result, tanks[0]!)
    for (const t of tanks) expect(groupOf(result, t)).toBe(tankGroup)
    const mates = groupsOf(result, signups).get(tankGroup!)!
    expect(mates.some((s) => s.character.class === 'PALADIN')).toBe(true)
  })

  it('gives the healer group a shaman, even a non-healing one', () => {
    const signups = [
      su('Tank', 'WARRIOR', 'prot'),
      su('Prêtre1', 'PRIEST', 'disc'),
      su('Prêtre2', 'PRIEST', 'disc'),
      su('Druide1', 'DRUID', 'rdruid'),
      su('Druide2', 'DRUID', 'rdruid'),
      su('Élé', 'SHAMAN', 'ele'),
      su('Mage1', 'MAGE', 'frost'),
      su('Mage2', 'MAGE', 'fire'),
      su('Démo', 'WARLOCK', 'destro'),
      su('Voleur', 'ROGUE', 'combat'),
    ]
    const result = autoAssignGroups(signups, 10)
    const shamanGroup = groupOf(result, signups.find((s) => s.spec === 'ele')!)
    const healers = signups.filter((s) => playerKind(s) === 'healer')
    for (const h of healers) expect(groupOf(result, h)).toBe(shamanGroup)
  })

  it('spreads resto shamans over the healer groups', () => {
    const signups = [
      su('Tank1', 'WARRIOR', 'prot'),
      su('Tank2', 'WARRIOR', 'prot'),
      su('Chaman1', 'SHAMAN', 'rsham'),
      su('Chaman2', 'SHAMAN', 'rsham'),
      ...Array.from({ length: 6 }, (_, i) => su(`Soigneur${i}`, i % 2 ? 'PRIEST' : 'DRUID', i % 2 ? 'disc' : 'rdruid')),
      ...Array.from({ length: 10 }, (_, i) => su(`Dps${i}`, i % 2 ? 'MAGE' : 'ROGUE', i % 2 ? 'frost' : 'combat')),
    ]
    const result = autoAssignGroups(signups, 20)
    const [c1, c2] = signups.filter((s) => s.spec === 'rsham')
    expect(groupOf(result, c1!)).not.toBe(groupOf(result, c2!))
    const groups = groupsOf(result, signups)
    for (const s of signups.filter((x) => playerKind(x) === 'healer')) {
      const mates = groups.get(groupOf(result, s)!)!
      expect(mates.some((m) => m.character.class === 'SHAMAN'), s.character.name).toBe(true)
    }
  })

  it('spreads paladins over different groups', () => {
    const signups = [
      ...roster20().filter((s) => s.character.class !== 'PALADIN'),
      su('Pala1', 'PALADIN', 'ret'),
      su('Pala2', 'PALADIN', 'hpal'),
      su('Pala3', 'PALADIN', 'ret'),
    ].slice(1) // 20 players
    const result = autoAssignGroups(signups, 20)
    const paladinGroups = signups.filter((s) => s.character.class === 'PALADIN').map((s) => groupOf(result, s))
    expect(new Set(paladinGroups).size).toBe(3)
  })

  it('keeps melee with melee and casters with casters', () => {
    const melee = Array.from({ length: 10 }, (_, i) => su(`Mêlée${i}`, i % 2 ? 'ROGUE' : 'WARRIOR', i % 2 ? 'combat' : 'fury'))
    const casters = Array.from({ length: 10 }, (_, i) => su(`Lanceur${i}`, 'MAGE', i % 2 ? 'frost' : 'fire'))
    const signups = [...casters, ...melee]
    const result = autoAssignGroups(signups, 20)
    expect(result.size).toBe(20)
    for (const members of groupsOf(result, signups).values()) {
      const kinds = new Set(members.map((s) => playerKind(s)))
      expect(kinds.size, members.map((s) => s.character.name).join(', ')).toBe(1)
    }
  })

  it('builds a sensible 40-player raid', () => {
    const signups = [
      su('Mur', 'WARRIOR', 'prot'), su('Rempart', 'WARRIOR', 'prot'), su('Bastion', 'WARRIOR', 'prot'), su('Grizzly', 'DRUID', 'bear'),
      su('Onde1', 'SHAMAN', 'rsham'), su('Onde2', 'SHAMAN', 'rsham'), su('Onde3', 'SHAMAN', 'rsham'),
      su('Lux1', 'PALADIN', 'hpal'), su('Lux2', 'PALADIN', 'hpal'), su('Lux3', 'PALADIN', 'hpal'),
      su('Prière1', 'PRIEST', 'disc'), su('Prière2', 'PRIEST', 'disc'), su('Prière3', 'PRIEST', 'disc'), su('Prière4', 'PRIEST', 'disc'),
      su('Sève1', 'DRUID', 'rdruid'), su('Sève2', 'DRUID', 'rdruid'),
      su('Rage1', 'WARRIOR', 'fury'), su('Rage2', 'WARRIOR', 'fury'), su('Rage3', 'WARRIOR', 'fury'), su('Rage4', 'WARRIOR', 'fury'), su('Rage5', 'WARRIOR', 'fury'),
      su('Lame1', 'ROGUE', 'combat'), su('Lame2', 'ROGUE', 'combat'), su('Lame3', 'ROGUE', 'combat'), su('Lame4', 'ROGUE', 'assa'),
      su('Vindicte1', 'PALADIN', 'ret'), su('Vindicte2', 'PALADIN', 'ret'), su('Tempête', 'SHAMAN', 'enh'),
      su('Arcane1', 'MAGE', 'frost'), su('Arcane2', 'MAGE', 'frost'), su('Arcane3', 'MAGE', 'fire'),
      su('Démo1', 'WARLOCK', 'destro'), su('Démo2', 'WARLOCK', 'destro'), su('Démo3', 'WARLOCK', 'affli'), su('Démo4', 'WARLOCK', 'demo'),
      su('Ombre', 'PRIEST', 'shadow'), su('Éclair', 'SHAMAN', 'ele'), su('Lune', 'DRUID', 'balance'),
      su('Arc1', 'HUNTER', 'mm'), su('Arc2', 'HUNTER', 'bm'),
    ]
    const result = autoAssignGroups(signups, 40)
    expect(result.size).toBe(40)
    expectValidLayout(result, 8)
    const groups = groupsOf(result, signups)
    // All four tanks in group 1, with a paladin.
    const g1 = groups.get(1)!
    expect(g1.filter((s) => playerKind(s) === 'tank')).toHaveLength(4)
    expect(g1.some((s) => s.character.class === 'PALADIN')).toBe(true)
    // Every healer shares a group with a shaman.
    for (const s of signups.filter((x) => playerKind(x) === 'healer')) {
      expect(groups.get(groupOf(result, s)!)!.some((m) => m.character.class === 'SHAMAN'), s.character.name).toBe(true)
    }
    // No two warlocks alone without Blood Pact elsewhere: they cover at least two groups.
    const lockGroups = new Set(signups.filter((s) => s.character.class === 'WARLOCK').map((s) => groupOf(result, s)))
    expect(lockGroups.size).toBeGreaterThanOrEqual(2)
    // Melee and casters do not share groups, apart from the tank group and the shamans and
    // paladins, who are placed for their totems and auras.
    for (const [no, members] of groups) {
      if (no === 1) continue
      const others = members.filter((s) => s.character.class !== 'SHAMAN' && s.character.class !== 'PALADIN')
      const melee = others.some((s) => playerKind(s) === 'melee')
      const casters = others.some((s) => playerKind(s) === 'caster')
      expect(melee && casters, members.map((s) => s.character.name).join(', ')).toBe(false)
    }
  })

  it('is deterministic whatever the input order', () => {
    const signups = roster20()
    const a = autoAssignGroups(signups, 20)
    const shuffled = [...signups].reverse()
    const mixed = [...signups.slice(7), ...signups.slice(0, 7)]
    expect([...autoAssignGroups(shuffled, 20)].sort((x, y) => x[0] - y[0])).toEqual([...a].sort((x, y) => x[0] - y[0]))
    expect([...autoAssignGroups(mixed, 20)].sort((x, y) => x[0] - y[0])).toEqual([...a].sort((x, y) => x[0] - y[0]))
    expect(autoAssignGroups(signups, 20)).toEqual(a)
  })

  it('never fills more places than the raid size, even with room left in the groups', () => {
    // A 12-player outing: 3 groups of 5, but 12 places. One place is already taken.
    const fixed = su('Posé', 'MAGE', 'frost', 'confirmed', [3, 4])
    const others = Array.from({ length: 14 }, (_, i) => su(`Joueur${i}`, i % 2 ? 'ROGUE' : 'PRIEST', i % 2 ? 'combat' : 'disc'))
    const result = autoAssignGroups([fixed, ...others], 12)
    expect(result.size).toBe(12)
    expect(result.get(fixed.id)).toEqual({ groupNo: 3, groupPos: 4 })
    expectValidLayout(result, 3)
    // Already over the size: nobody else is placed.
    const full = Array.from({ length: 13 }, (_, i) => su(`Plein${i}`, 'WARRIOR', 'fury', 'confirmed', [1 + Math.floor(i / 5), i % 5]))
    const extra = su('EnTrop', 'MAGE', 'fire')
    expect(autoAssignGroups([...full, extra], 12).has(extra.id)).toBe(false)
  })

  it('ignores slots that do not exist in a smaller raid', () => {
    const stray = su('Égaré', 'MAGE', 'frost', 'confirmed', [6, 0])
    const result = autoAssignGroups([stray], 20)
    expect(result.get(stray.id)?.groupNo).toBeLessThanOrEqual(4)
  })
})
