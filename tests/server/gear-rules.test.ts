import { describe, expect, it } from 'vitest'
import { raceLabel } from '../../src/server/gear/identity.ts'
import { parseItemString } from '../../src/server/gear/imports.ts'
import { averageItemLevel } from '../../src/server/gear/item-level.ts'
import { slotFromBlizzard, slotFromInventoryId, sortBySlot } from '../../src/server/gear/slots.ts'
import { detectSpec, treeIndex, treesFromNamed, treesFromPoints } from '../../src/server/gear/talents.ts'
import { cleanGameText, deName, enchantLabel } from '../../src/server/gear/text.ts'
import type { ClassKey, GearSlot } from '../../src/shared/types.ts'

const THICK_HIDE = 134403
const SHREDDING_ATTACKS = 134406
const HOLY_SHOCK = 134818
const CHAMPION_OF_THE_LIGHT = 142634

function spec(cls: ClassKey, points: number[], ranks?: Record<number, number> | null, hint?: string | null) {
  return detectSpec(cls, {
    trees: treesFromPoints(cls, points),
    ranks: ranks === undefined || ranks === null ? null : new Map(Object.entries(ranks).map(([k, v]) => [Number(k), v])),
    hint: hint ?? null,
  })
}

describe('spec detection', () => {
  it('takes the tree with the most points', () => {
    expect(spec('MAGE', [32, 16, 3])).toBe('arcane')
    expect(spec('MAGE', [0, 31, 20])).toBe('fire')
    expect(spec('WARLOCK', [0, 21, 30])).toBe('destro')
    expect(spec('HUNTER', [0, 20, 31])).toBe('sv')
    expect(spec('SHAMAN', [30, 0, 21])).toBe('ele')
  })

  it('gives a tie to the leftmost tree and nothing without points', () => {
    expect(spec('WARRIOR', [20, 20, 11])).toBe('arms')
    expect(spec('WARRIOR', [0, 0, 0])).toBeNull()
    expect(detectSpec('WARRIOR', { trees: null })).toBeNull()
  })

  it('maps holy and discipline priests to disc', () => {
    expect(spec('PRIEST', [31, 20, 0])).toBe('disc')
    expect(spec('PRIEST', [5, 31, 15])).toBe('disc')
    expect(spec('PRIEST', [21, 0, 30])).toBe('shadow')
  })

  it('tells a bear from a cat with Thick Hide and Shredding Attacks', () => {
    expect(spec('DRUID', [0, 31, 20], { [THICK_HIDE]: 3 })).toBe('bear')
    expect(spec('DRUID', [0, 31, 20], { [THICK_HIDE]: 3, [SHREDDING_ATTACKS]: 2 })).toBe('feral')
    expect(spec('DRUID', [0, 31, 20], {})).toBe('feral')
    expect(spec('DRUID', [0, 20, 31], { [THICK_HIDE]: 3 })).toBe('rdruid')
    expect(spec('DRUID', [31, 0, 20])).toBe('balance')
  })

  it('uses the source’s own spec for bears when talents are unknown', () => {
    expect(spec('DRUID', [0, 31, 20], null, 'bear')).toBe('bear')
    expect(spec('DRUID', [0, 31, 20], null, null)).toBe('feral')
    // Known talents win over the hint.
    expect(spec('DRUID', [0, 31, 20], { [SHREDDING_ATTACKS]: 2 }, 'bear')).toBe('feral')
  })

  it('spots a Shockadin with Holy Shock and Champion of the Light', () => {
    expect(spec('PALADIN', [20, 0, 31], { [HOLY_SHOCK]: 1, [CHAMPION_OF_THE_LIGHT]: 5 })).toBe('shock')
    expect(spec('PALADIN', [20, 0, 31], { [HOLY_SHOCK]: 1 })).toBe('ret')
    expect(spec('PALADIN', [31, 20, 0])).toBe('hpal')
    expect(spec('PALADIN', [0, 31, 20])).toBe('pprot')
  })

  it('falls back to a hint of the right class only', () => {
    expect(detectSpec('MAGE', { trees: null, hint: 'frost' })).toBe('frost')
    expect(detectSpec('MAGE', { trees: null, hint: 'bear' })).toBeNull()
  })
})

describe('talent trees', () => {
  it('matches tree names in French and English, with or without accents', () => {
    expect(treeIndex('PRIEST', 'Magie de l’ombre')).toBe(2)
    expect(treeIndex('PRIEST', "Magie de l'Ombre")).toBe(2)
    expect(treeIndex('PRIEST', 'Shadow Magic')).toBe(2)
    expect(treeIndex('SHAMAN', 'Combat élémentaire')).toBe(0)
    expect(treeIndex('SHAMAN', 'Elemental Combat')).toBe(0)
    expect(treeIndex('HUNTER', 'Maîtrise des bêtes')).toBe(0)
    expect(treeIndex('HUNTER', 'beast-mastery')).toBe(0)
    expect(treeIndex('DRUID', 'Equilibre')).toBe(0)
    expect(treeIndex('DRUID', 'Feral Combat')).toBe(1)
    expect(treeIndex('PALADIN', 'Vindicte')).toBe(2)
    expect(treeIndex('PALADIN', 'SACRÉ')).toBe(0)
    expect(treeIndex('MAGE', 'Arcane')).toBe(0)
    expect(treeIndex('MAGE', 'Arcanes')).toBe(0)
    expect(treeIndex('ROGUE', 'Combat')).toBe(1)
    expect(treeIndex('ROGUE', 'Restoration')).toBeNull()
  })

  it('orders named trees the game’s way, under French names', () => {
    const { trees, unknownNames } = treesFromNamed('WARRIOR', [
      { name: 'Protection', points: 5 },
      { name: 'Arms', points: 31 },
      { name: 'Fureur', points: 15 },
    ])
    expect(trees).toEqual([
      { name: 'Armes', points: 31 },
      { name: 'Fureur', points: 15 },
      { name: 'Protection', points: 5 },
    ])
    expect(unknownNames).toEqual([])
  })

  it('puts an unknown name in the first free tree and reports it', () => {
    const { trees, unknownNames } = treesFromNamed('MAGE', [
      { name: 'Feu', points: 10 },
      { name: 'Arkane', points: 31 },
      { name: 'Givre', points: 10 },
    ])
    expect(trees?.map((t) => t.points)).toEqual([31, 10, 10])
    expect(unknownNames).toEqual(['Arkane'])
  })

  it('has no trees without points', () => {
    expect(treesFromPoints('MAGE', [0, 0, 0])).toBeNull()
    expect(treesFromPoints('MAGE', [])).toBeNull()
  })
})

describe('average item level', () => {
  const item = (slot: GearSlot, itemLevel: number | null) => ({ slot, itemLevel })

  it('leaves out shirt and tabard but keeps the ranged slot', () => {
    const items = [item('head', 60), item('chest', 70), item('shirt', 1), item('tabard', 1), item('ranged', 50)]
    expect(averageItemLevel(items, false)).toBe(60)
  })

  it('counts a two-hander twice when the off-hand slot is empty', () => {
    const items = [item('head', 60), item('mainhand', 90)]
    expect(averageItemLevel(items, true)).toBe(80)
    expect(averageItemLevel(items, false)).toBe(75)
    expect(averageItemLevel([...items, item('offhand', 60)], true)).toBe(70)
  })

  it('skips unknown levels and rounds to one decimal', () => {
    expect(averageItemLevel([item('head', 60), item('neck', null), item('back', 61), item('feet', 61)], false)).toBe(60.7)
    expect(averageItemLevel([item('head', null), item('shirt', 1)], false)).toBeNull()
    expect(averageItemLevel([], false)).toBeNull()
  })
})

describe('game text', () => {
  it('resolves |4singular:plural; from the number before it', () => {
    expect(cleanGameText('Instant Poison VI (85 |4Charge:Charges;)')).toBe('Instant Poison VI (85 Charges)')
    expect(cleanGameText('Poison instantané VI (1 |4charge:charges;)')).toBe('Poison instantané VI (1 charge)')
    expect(cleanGameText('Poison mortel (0 |4charge:charges;)')).toBe('Poison mortel (0 charge)')
    expect(cleanGameText('Reste |4une charge:des charges;')).toBe('Reste une charge')
  })

  it('drops colours and textures and keeps link text', () => {
    expect(cleanGameText('|cff1eff00+7 Endurance|r')).toBe('+7 Endurance')
    expect(cleanGameText('|cnIQ4:Épique|r et |Hitem:123::|h[Lame]|h')).toBe('Épique et [Lame]')
    expect(cleanGameText('|TInterface\\Icons\\inv_misc:0|t Huile|nde sorcier')).toBe('Huile de sorcier')
  })

  it('strips the "Enchanté :" prefix of enchant texts', () => {
    expect(enchantLabel('Enchanté : Révélation')).toBe('Révélation')
    expect(enchantLabel('Enchanted: +7 Stamina')).toBe('+7 Stamina')
    expect(enchantLabel('Puissance des sorts +24 et Armure +4')).toBe('Puissance des sorts +24 et Armure +4')
    expect(enchantLabel(null)).toBeNull()
    expect(enchantLabel('   ')).toBeNull()
  })

  it('elides "de" before a vowel', () => {
    expect(deName('Esteban Delsol')).toBe('d’Esteban Delsol')
    expect(deName('Éloïse')).toBe('d’Éloïse')
    expect(deName('Sarouelman')).toBe('de Sarouelman')
  })
})

describe('item strings and slots', () => {
  it('reads id, enchant and bonus ids (field 13 is the bonus count)', () => {
    const link = '|cnIQ2:|Hitem:9898:1505:::::::60::::2:12752:12719:::|h[Cape jazeran de la bête]|h|r'
    expect(parseItemString(link)).toEqual({ itemId: 9898, enchantId: 1505, suffixId: null, bonusIds: [12752, 12719] })
    // ForeverLevelingBiS builds suffix links as item:%d::::::::::::1:%d
    expect(parseItemString('item:9898::::::::::::1:12752')?.bonusIds).toEqual([12752])
    expect(parseItemString('22383:8217')).toEqual({ itemId: 22383, enchantId: 8217, suffixId: null, bonusIds: [] })
    expect(parseItemString('item:15226::::::-12')?.suffixId).toBe(-12)
    expect(parseItemString('item:0')).toBeNull()
    expect(parseItemString('nothing')).toBeNull()
  })

  it('maps slot names of every source', () => {
    expect(slotFromBlizzard('FINGER_2')).toBe('finger2')
    expect(slotFromBlizzard('AMMO')).toBeNull()
    expect(slotFromInventoryId(15)).toBe('back')
    expect(slotFromInventoryId(18)).toBe('ranged')
    expect(slotFromInventoryId(0)).toBeNull()
    const sorted = sortBySlot([{ slot: 'ranged' as GearSlot }, { slot: 'head' as GearSlot }, { slot: 'head' as GearSlot, dup: true }])
    expect(sorted).toEqual([{ slot: 'head' }, { slot: 'ranged' }])
  })

  it('names races in French', () => {
    expect(raceLabel('NightElf')).toBe('Elfe de la nuit')
    expect(raceLabel('Night Elf')).toBe('Elfe de la nuit')
    expect(raceLabel('HighOrderSkyborne')).toBe('Éolide de l’Ordre suprême')
    expect(raceLabel('Skyborne', { faction: 'Horde' })).toBe('Éolide sculpte-vents')
    expect(raceLabel('Skyborne', { raceId: 95 })).toBe('Éolide de l’Ordre suprême')
    expect(raceLabel('Scourge')).toBe('Mort-vivant')
    expect(raceLabel('Nain')).toBe('Nain')
    expect(raceLabel(null)).toBeNull()
  })
})
