import { beforeEach, describe, expect, it } from 'vitest'
import {
  buildBoard,
  clearedOverrides,
  diffAssignments,
  effectivePlacements,
  moveTo,
  normalizeOverrides,
  parseChipDragId,
  parseDropId,
  placementSignature,
  chipDragId,
  slotDropId,
  type Overrides,
  type Slot,
} from '../../src/client/features/compo/layout.ts'
import { groupEffects, groupWarnings } from '../../src/client/features/compo/groupHints.ts'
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

const at = (groupNo: number, groupPos: number): Slot => ({ groupNo, groupPos })

describe('board layout', () => {
  it('shows the server placements when nothing is pending', () => {
    const a = su('A', 'MAGE', 'frost', 'confirmed', [1, 0])
    const b = su('B', 'PRIEST', 'disc', 'late')
    const c = su('C', 'ROGUE', 'combat', 'tentative')
    const d = su('D', 'WARRIOR', 'fury', 'bench', [2, 0])
    const p = effectivePlacements([a, b, c, d], 10)
    expect([...p.keys()]).toEqual([a.id])
    const board = buildBoard([a, b, c, d], 10, p)
    expect(board.groups).toHaveLength(2)
    expect(board.groups[0]!.slots[0]?.id).toBe(a.id)
    expect(board.pool.map((s) => s.id)).toEqual([b.id])
    expect(board.maybe.map((s) => s.id)).toEqual([c.id])
    // The bench player is neither on the board nor in the pool, and no change is pending.
    expect(board.groups[1]!.slots.every((s) => s == null)).toBe(true)
    expect(diffAssignments([a, b, c], p)).toEqual([])
  })

  it('lets a pending move win over a server placement made meanwhile', () => {
    const a = su('A', 'MAGE', 'frost')
    const b = su('B', 'MAGE', 'fire', 'confirmed', [1, 0])
    const p = effectivePlacements([a, b], 10, new Map([[a.id, at(1, 0)]]))
    expect(p.get(a.id)).toEqual(at(1, 0))
    expect(p.has(b.id)).toBe(false)
    expect(diffAssignments([a, b], p)).toEqual([
      { signupId: a.id, groupNo: 1, groupPos: 0 },
      { signupId: b.id, groupNo: null, groupPos: null },
    ])
  })

  it('drops slots outside the raid and unplaces players who left the board', () => {
    const a = su('A', 'MAGE', 'frost', 'confirmed', [5, 0])
    const b = su('B', 'MAGE', 'frost', 'absent', [1, 1])
    const p = effectivePlacements([a, b], 20)
    expect(p.size).toBe(0)
    expect(diffAssignments([a, b], p).map((x) => x.signupId)).toEqual([a.id, b.id])
  })

  it('swaps two placed players and replaces an occupant from the pool', () => {
    const a = su('A', 'MAGE', 'frost', 'confirmed', [1, 0])
    const b = su('B', 'ROGUE', 'combat', 'confirmed', [2, 3])
    const c = su('C', 'PRIEST', 'disc')
    const signups = [a, b, c]
    const p = effectivePlacements(signups, 10)

    const swapped = moveTo(p, new Map(), a.id, at(2, 3))
    expect(swapped.get(a.id)).toEqual(at(2, 3))
    expect(swapped.get(b.id)).toEqual(at(1, 0))

    const replaced = moveTo(p, new Map(), c.id, at(1, 0))
    expect(replaced.get(c.id)).toEqual(at(1, 0))
    expect(replaced.get(a.id)).toBeNull()
    const after = effectivePlacements(signups, 10, replaced)
    expect(buildBoard(signups, 10, after).pool.map((s) => s.id)).toEqual([a.id])

    const back = moveTo(p, new Map(), b.id, null)
    expect(back.get(b.id)).toBeNull()
  })

  it('forgets moves that were undone', () => {
    const a = su('A', 'MAGE', 'frost', 'confirmed', [1, 0])
    const b = su('B', 'ROGUE', 'combat', 'confirmed', [1, 1])
    const signups = [a, b]
    let overrides: Overrides = new Map()
    const step = (id: number, target: Slot | null) => {
      overrides = normalizeOverrides(moveTo(effectivePlacements(signups, 10, overrides), overrides, id, target), signups)
    }
    step(a.id, at(1, 1))
    expect(overrides.size).toBe(2)
    step(a.id, at(1, 0))
    expect(overrides.size).toBe(0)
  })

  it('clears every placed player', () => {
    const a = su('A', 'MAGE', 'frost', 'confirmed', [1, 0])
    const b = su('B', 'MAGE', 'frost', 'tentative', [2, 4])
    const p = effectivePlacements([a, b], 10)
    const cleared = clearedOverrides(p, new Map())
    const after = effectivePlacements([a, b], 10, cleared)
    expect(after.size).toBe(0)
    expect(diffAssignments([a, b], after)).toHaveLength(2)
  })

  it('fingerprints the server layout', () => {
    const a = su('A', 'MAGE', 'frost', 'confirmed', [1, 0])
    const b = su('B', 'MAGE', 'frost')
    expect(placementSignature([a, b])).toBe(placementSignature([b, a]))
    expect(placementSignature([a, b])).not.toBe(placementSignature([{ ...a, groupPos: 1 }, b]))
  })

  it('round-trips drag and drop ids', () => {
    expect(parseChipDragId(chipDragId(42))).toBe(42)
    expect(parseChipDragId('slot:1:2')).toBeNull()
    expect(parseDropId(slotDropId(at(3, 4)))).toEqual(at(3, 4))
    expect(parseDropId('pool')).toBeNull()
    expect(parseDropId('nope')).toBeUndefined()
    expect(parseDropId(undefined)).toBeUndefined()
  })
})

describe('group hints', () => {
  it('joins the auras of a single paladin as a choice', () => {
    const pala = su('Pala', 'PALADIN', 'ret')
    const fx = groupEffects([pala, su('War', 'WARRIOR', 'fury')])
    const auras = fx.items.find((i) => i.effects.some((e) => e.key === 'devotion_aura'))!
    expect(auras.effects.map((e) => e.key)).toEqual(['devotion_aura', 'concentration_aura'])
    expect(auras.choice).toBe(true)
    expect(fx.niche.map((e) => e.key)).toContain('retribution_aura')
    const two = groupEffects([pala, su('Pala2', 'PALADIN', 'hpal')])
    expect(two.items.find((i) => i.effects.some((e) => e.key === 'devotion_aura'))!.choice).toBe(false)
  })

  it('ignores tentative members for party effects', () => {
    expect(groupEffects([su('Sham', 'SHAMAN', 'rsham', 'tentative')]).items).toEqual([])
  })

  it('warns about mana users without Mana Spring only when a shaman could fix it', () => {
    const casters = [su('Mage', 'MAGE', 'frost'), su('Prêtre', 'PRIEST', 'disc')]
    const shaman = su('Sham', 'SHAMAN', 'ele')
    expect(groupWarnings(casters, [...casters, shaman])).toEqual(['pas de Fontaine de mana'])
    expect(groupWarnings(casters, casters)).toEqual([])
    expect(groupWarnings([...casters, shaman], [...casters, shaman])).toEqual([])
    expect(groupWarnings([casters[0]!], [...casters, shaman])).toEqual([])
  })

  it('warns about tanks without Devotion Aura when a paladin is around', () => {
    const tank = su('Mur', 'WARRIOR', 'prot')
    const pala = su('Pala', 'PALADIN', 'hpal')
    expect(groupWarnings([tank], [tank, pala])).toEqual(['tank sans Aura de dévotion'])
    expect(groupWarnings([tank, pala], [tank, pala])).toEqual([])
    expect(groupWarnings([tank], [tank])).toEqual([])
  })
})
