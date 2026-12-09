import { describe, expect, it } from 'vitest'
import { analyzeComposition, partyEffectsOf } from '../../src/shared/compo.ts'
import type { EffectInfo } from '../../src/shared/game/effects.ts'
import type { Character, ClassKey, Signup, SignupStatus, SpecKey } from '../../src/shared/types.ts'

let nextId = 1
function su(name: string, cls: ClassKey, spec: SpecKey, status: SignupStatus = 'confirmed', groupNo: number | null = null): Signup {
  const id = nextId++
  const character: Character = {
    id, name, surname: null, class: cls, spec, offspec: null, race: null, level: 60, discordUserId: null, discordName: null,
    note: null, ilvl: null, gearSource: null, gearUpdatedAt: null, archived: false, createdAt: '', updatedAt: '',
  }
  return { id, raidId: 1, characterId: id, status, spec, comment: null, groupNo, groupPos: groupNo == null ? null : 0,
    attended: null, source: 'web', createdAt: '', updatedAt: '', character }
}

const base = { icon: 'x', spellId: 1, category: 'Test', effect: '', importance: 'core' as const }
const EFFECTS: EffectInfo[] = [
  { ...base, key: 'ai', kind: 'buff', nameFr: 'Intelligence', nameEn: 'AI', scope: 'raid', providers: [{ class: 'MAGE', specs: 'all' }] },
  { ...base, key: 'tsa', kind: 'buff', nameFr: 'Aura de précision', nameEn: 'TSA', scope: 'party',
    providers: [{ class: 'HUNTER', specs: ['mm'], talent: 'Trueshot Aura' }] },
  { ...base, key: 'scorch', kind: 'debuff', nameFr: 'Brûlure améliorée', nameEn: 'Imp Scorch', scope: 'enemy',
    providers: [{ class: 'MAGE', specs: ['fire'], maybeSpecs: ['frost'], talent: 'Improved Scorch' }] },
  { ...base, key: 'cor', kind: 'debuff', nameFr: 'Témérité', nameEn: 'CoR', scope: 'enemy', slot: 'curse', providers: [{ class: 'WARLOCK', specs: 'all' }] },
  { ...base, key: 'coe', kind: 'debuff', nameFr: 'Éléments', nameEn: 'CoE', scope: 'enemy', slot: 'curse', providers: [{ class: 'WARLOCK', specs: 'all' }] },
  { ...base, key: 'cos', kind: 'debuff', nameFr: 'Ombre', nameEn: 'CoS', scope: 'enemy', slot: 'curse', importance: 'useful', providers: [{ class: 'WARLOCK', specs: 'all' }] },
]

describe('analyzeComposition', () => {
  it('counts roles and classes of present players only', () => {
    const a = analyzeComposition([su('A', 'MAGE', 'frost'), su('B', 'PRIEST', 'disc'), su('C', 'WARRIOR', 'prot', 'tentative')], EFFECTS)
    expect(a.roleCounts).toEqual({ tank: 0, healer: 1, melee: 0, ranged: 1 })
    expect(a.classCounts.MAGE).toBe(1)
    expect(a.standby).toHaveLength(1)
  })

  it('distinguishes covered, maybe and missing', () => {
    const a = analyzeComposition([su('Frosty', 'MAGE', 'frost'), su('Lock', 'WARLOCK', 'destro')], EFFECTS)
    const get = (k: string) => a.effects.find((e) => e.effect.key === k)!
    expect(get('ai').coverage).toBe('covered')
    expect(get('scorch').coverage).toBe('maybe')
    expect(get('tsa').coverage).toBe('missing')
  })

  it('lists standby providers', () => {
    const a = analyzeComposition([su('Hunt', 'HUNTER', 'mm', 'tentative')], EFFECTS)
    const tsa = a.effects.find((e) => e.effect.key === 'tsa')!
    expect(tsa.coverage).toBe('missing')
    expect(tsa.standby.map((p) => p.name)).toEqual(['Hunt'])
  })

  it('reports curse pressure', () => {
    const a = analyzeComposition([su('L1', 'WARLOCK', 'affli'), su('L2', 'WARLOCK', 'destro')], EFFECTS)
    expect(a.pressures).toHaveLength(1)
    expect(a.pressures[0]).toMatchObject({ slot: 'curse', class: 'WARLOCK', casters: 2 })
    expect(a.pressures[0]!.wanted.map((e) => e.key)).toEqual(['cor', 'coe', 'cos'])
    const b = analyzeComposition([su('L1', 'WARLOCK', 'affli'), su('L2', 'WARLOCK', 'destro'), su('L3', 'WARLOCK', 'demo')], EFFECTS)
    expect(b.pressures).toHaveLength(0)
  })

  it('computes party effects per group', () => {
    const hunter = su('Hunt', 'HUNTER', 'mm', 'confirmed', 2)
    const a = analyzeComposition([hunter, su('Mage', 'MAGE', 'fire', 'confirmed', 1)], EFFECTS)
    expect(a.effects.find((e) => e.effect.key === 'tsa')!.groups).toEqual([2])
    expect(partyEffectsOf([hunter], EFFECTS).map((e) => e.key)).toEqual(['tsa'])
    expect(partyEffectsOf([su('Bm', 'HUNTER', 'bm')], EFFECTS)).toEqual([])
  })
})

describe('real Forever data', () => {
  it('treats Sunder as satisfying Expose Armor and flags missing debuffs', () => {
    const a = analyzeComposition([su('War', 'WARRIOR', 'prot'), su('Lock', 'WARLOCK', 'destro'), su('Lock2', 'WARLOCK', 'affli')])
    const get = (k: string) => a.effects.find((e) => e.effect.key === k)!
    expect(get('sunder_armor').coverage).toBe('covered')
    expect(get('expose_armor').coverage).toBe('missing')
    expect(get('expose_armor').groupSatisfiedBy).toEqual(['sunder_armor'])
    expect(get('faerie_fire').coverage).toBe('missing')
    expect(get('faerie_fire').groupSatisfiedBy).toEqual([])
    // 2 warlocks for Recklessness, Elements and Weakness
    expect(a.pressures.find((p) => p.slot === 'curse')).toMatchObject({ class: 'WARLOCK', casters: 2 })
  })

  it('needs two shamans for Windfury and Grace of Air', () => {
    const one = analyzeComposition([su('Sham', 'SHAMAN', 'enh')])
    expect(one.pressures.find((p) => p.slot === 'totem_air')).toMatchObject({ casters: 1 })
    expect(one.pressures.find((p) => p.slot === 'totem_air')!.wanted.map((e) => e.key)).toEqual(['grace_of_air', 'windfury_totem'])
    const two = analyzeComposition([su('Sham', 'SHAMAN', 'enh'), su('Sham2', 'SHAMAN', 'rsham')])
    expect(two.pressures.find((p) => p.slot === 'totem_air')).toBeUndefined()
  })

  it('knows Survival hunters are melee and Moonkin satisfies Leader of the Pack', () => {
    const a = analyzeComposition([su('Hunt', 'HUNTER', 'sv'), su('Boomy', 'DRUID', 'balance')])
    expect(a.roleCounts.melee).toBe(1)
    const lotp = a.effects.find((e) => e.effect.key === 'leader_of_the_pack')!
    expect(lotp.coverage).toBe('missing')
    expect(lotp.groupSatisfiedBy).toEqual(['moonkin_aura'])
  })

  it('has unique effect keys and valid spec references', async () => {
    const { EFFECTS } = await import('../../src/shared/game/effects.ts')
    const { SPECS } = await import('../../src/shared/game/specs.ts')
    const keys = EFFECTS.map((e) => e.key)
    expect(new Set(keys).size).toBe(keys.length)
    for (const e of EFFECTS)
      for (const p of e.providers) {
        const specs = p.specs === 'all' ? [] : [...p.specs, ...(p.maybeSpecs ?? [])]
        for (const s of specs) expect(SPECS[s]?.class, `${e.key}: ${s}`).toBe(p.class)
      }
  })
})
