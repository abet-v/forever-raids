import { describe, expect, it } from 'vitest'
import { analyzeComposition } from '../../src/shared/compo.ts'
import { EFFECTS, EFFECTS_BY_KEY } from '../../src/shared/game/effects.ts'
import type { Character, ClassKey, Signup, SpecKey } from '../../src/shared/types.ts'
import {
  classNoun,
  describePlayer,
  dropTargetText,
  effectStatus,
  filterEffects,
  groupsText,
  listFr,
  listSeparators,
  moveMessage,
  pressureSentence,
  roleGap,
  roleTone,
  scopeLabel,
  shortEffectName,
  slotLabel,
  standbyText,
} from '../../src/client/features/compo/wording.ts'

let nextId = 1
function su(name: string, cls: ClassKey, spec: SpecKey): Signup {
  const id = nextId++
  const character: Character = {
    id, name, surname: null, class: cls, spec, offspec: null, race: null, level: 60, discordUserId: null, discordName: null,
    note: null, ilvl: null, gearSource: null, gearUpdatedAt: null, archived: false, createdAt: '', updatedAt: '',
  }
  return {
    id, raidId: 1, characterId: id, status: 'confirmed', spec, comment: null, groupNo: null, groupPos: null,
    attended: null, source: 'web', createdAt: '', updatedAt: '', character,
  }
}

const name = (key: string) => shortEffectName(EFFECTS_BY_KEY[key]!)

describe('pressure sentences', () => {
  it('writes the curse and totem examples', () => {
    const locks = analyzeComposition([su('L1', 'WARLOCK', 'affli'), su('L2', 'WARLOCK', 'destro')])
    const curse = locks.pressures.find((p) => p.slot === 'curse')!
    expect(pressureSentence(curse)).toBe('2 démonistes pour 3 malédictions : Témérité, Éléments, Faiblesse')

    const sham = analyzeComposition([su('S', 'SHAMAN', 'enh')])
    const air = sham.pressures.find((p) => p.slot === 'totem_air')!
    expect(pressureSentence(air)).toBe('1 chaman pour 2 totems d’air : Grâce aérienne, Furie-des-vents')
  })

  it('names blessings, auras and judgements for a lone paladin', () => {
    const a = analyzeComposition([su('P', 'PALADIN', 'hpal')])
    const sentences = a.pressures.map(pressureSentence)
    expect(sentences).toContain('1 paladin pour 3 bénédictions : Rois, Puissance, Sagesse')
    expect(sentences).toContain('1 paladin pour 2 auras : Dévotion, Concentration')
    expect(sentences).toContain('1 paladin pour 3 jugements : Sagesse, Croisé, Lumière')
  })

  it('shortens effect names by their family word only', () => {
    expect(name('curse_of_the_elements')).toBe('Éléments')
    expect(name('strength_of_earth')).toBe('Force de la Terre')
    expect(name('windfury_totem')).toBe('Furie-des-vents')
    expect(name('mana_spring')).toBe('Fontaine de mana')
    expect(name('judgement_of_the_crusader')).toBe('Croisé')
    expect(name('scorpid_sting')).toBe('Scorpide')
    expect(name('shadow_resistance_aura')).toBe('Résistance à l’Ombre')
    expect(name('sunder_armor')).toBe('Fracasser armure')
    expect(name('arcane_intellect')).toBe('Intelligence des Arcanes')
    for (const e of EFFECTS) expect(shortEffectName(e).length, e.key).toBeGreaterThan(2)
  })

  it('agrees class nouns with the count', () => {
    expect(classNoun('SHAMAN', 1)).toBe('chaman')
    expect(classNoun('SHAMAN', 2)).toBe('chamans')
    expect(classNoun('PRIEST', 3)).toBe('prêtres')
  })
})

describe('small French helpers', () => {
  it('lists names', () => {
    expect(listFr([])).toBe('')
    expect(listFr(['a'])).toBe('a')
    expect(listFr(['a', 'b'])).toBe('a et b')
    expect(listFr(['a', 'b', 'c'], 'ou')).toBe('a, b ou c')
    expect(listSeparators(1)).toEqual([])
    expect(listSeparators(3)).toEqual([', ', ' ou '])
    expect(standbyText(['Bob'])).toBe('si Bob vient')
    expect(standbyText(['Bob', 'Alice'])).toBe('si Bob ou Alice vient')
    expect(groupsText([2])).toBe('Dans le groupe 2')
    expect(groupsText([1, 3, 4])).toBe('Dans les groupes 1, 3 et 4')
  })

  it('announces moves on the group board', () => {
    expect(slotLabel({ groupNo: 2, groupPos: 0 })).toBe('groupe 2, place 1')
    expect(moveMessage('Bob', null, null, true)).toBe('Bob remis à placer.')
    expect(moveMessage('Bob', { groupNo: 3, groupPos: 1 }, null, false)).toBe('Bob placé dans le groupe 3.')
    expect(moveMessage('Bob', { groupNo: 3, groupPos: 1 }, 'Alice', true)).toBe('Bob et Alice échangés.')
    expect(moveMessage('Bob', { groupNo: 3, groupPos: 1 }, 'Alice', false)).toBe('Bob placé dans le groupe 3, Alice remis à placer.')
  })

  it('names drop targets and players for screen readers', () => {
    expect(dropTargetText({ groupNo: 2, groupPos: 2 })).toBe('la place 3 du groupe 2')
    expect(dropTargetText(null)).toBe('la liste « À placer »')
    expect(dropTargetText(undefined)).toBe('cette zone')
    const bob = su('Bob', 'WARRIOR', 'fury')
    expect(describePlayer(bob)).toBe('Bob, Fureur (Guerrier)')
    expect(describePlayer({ ...bob, status: 'late' })).toBe('Bob, Fureur (Guerrier), en retard')
    expect(describePlayer({ ...bob, status: 'tentative' })).toBe('Bob, Fureur (Guerrier), peut-être')
  })

  it('labels scopes, with Boss for debuffs', () => {
    expect(scopeLabel(EFFECTS_BY_KEY['mana_spring']!)).toBe('Groupe')
    expect(scopeLabel(EFFECTS_BY_KEY['blessing_of_kings']!)).toBe('Par classe')
    expect(scopeLabel(EFFECTS_BY_KEY['sunder_armor']!)).toBe('Boss')
    expect(scopeLabel(EFFECTS_BY_KEY['polymorph']!)).toBe('Ennemi')
    expect(scopeLabel(EFFECTS_BY_KEY['rebirth']!)).toBe('Une cible')
  })

  it('colours role counters against the guideline', () => {
    expect(roleTone(2, [2, 3])).toBe('ok')
    expect(roleTone(1, [2, 3])).toBe('warn')
    expect(roleTone(0, [1, 1])).toBe('bad')
    expect(roleTone(6, [8, 12])).toBe('bad')
    expect(roleTone(4, [2, 3])).toBe('warn')
    expect(roleTone(4, undefined)).toBeNull()
    expect(roleGap(1, [2, 3])).toBe('il en manque 1')
    expect(roleGap(5, [2, 3])).toBe('2 de plus')
    expect(roleGap(3, [2, 3])).toBe('dans le repère')
  })
})

describe('effect statuses and filters', () => {
  const a = analyzeComposition([su('War', 'WARRIOR', 'prot'), su('Hunt', 'HUNTER', 'bm')])
  const get = (k: string) => a.effects.find((e) => e.effect.key === k)!

  it('tells covered, talent-dependent, covered by a twin and missing apart', () => {
    expect(effectStatus(get('sunder_armor'))).toBe('covered')
    expect(effectStatus(get('trueshot_aura'))).toBe('maybe')
    expect(effectStatus(get('expose_armor'))).toBe('satisfied')
    expect(effectStatus(get('arcane_intellect'))).toBe('missing')
  })

  it('filters essentials, everything and what is missing', () => {
    const essentials = filterEffects(a.effects, 'essentials')
    expect(essentials.some((c) => c.effect.importance === 'niche')).toBe(false)
    expect(filterEffects(a.effects, 'all')).toHaveLength(a.effects.length)
    const missing = filterEffects(a.effects, 'missing').map((c) => c.effect.key)
    expect(missing).toContain('arcane_intellect')
    expect(missing).toContain('trueshot_aura')
    expect(missing).not.toContain('expose_armor')
    expect(missing).not.toContain('sunder_armor')
    expect(missing).not.toContain('polymorph')
  })
})
