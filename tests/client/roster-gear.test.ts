import { describe, expect, it } from 'vitest'
import {
  detectedSpecSuggestion,
  EMPTY_SLOT_ICONS,
  enchantLabel,
  formatIlvl,
  gearFreshness,
  gearSourceLabel,
  itemName,
  layoutGear,
  PAPER_DOLL,
  promoteSpecPatch,
  SLOT_LABELS,
  summarizeTalents,
  talentTreeName,
  updatedAgo,
} from '../../src/client/features/character/gear.ts'
import { QueryClient } from '@tanstack/react-query'
import { applyCharacterDetail, applyCharacterUpdate } from '../../src/client/features/character/cache.ts'
import { qk } from '../../src/client/api.ts'
import { GEAR_SLOTS, type Character, type CharacterDetail, type GearItem, type GearSlot } from '../../src/shared/types.ts'

function item(slot: GearSlot, itemId: number, extra: Partial<GearItem> = {}): GearItem {
  return {
    slot,
    itemId,
    name: null,
    nameFr: null,
    quality: 3,
    icon: null,
    itemLevel: null,
    enchantId: null,
    enchant: null,
    suffixId: null,
    extra: [],
    ...extra,
  }
}

describe('paper doll layout', () => {
  it('places every slot exactly once, like the in-game sheet', () => {
    const all = [...PAPER_DOLL.left, ...PAPER_DOLL.right, ...PAPER_DOLL.bottom]
    expect([...all].sort()).toEqual([...GEAR_SLOTS].sort())
    expect(PAPER_DOLL.left[0]).toBe('head')
    expect(PAPER_DOLL.left.at(-1)).toBe('wrist')
    expect(PAPER_DOLL.right).toEqual(['hands', 'waist', 'legs', 'feet', 'finger1', 'finger2', 'trinket1', 'trinket2'])
    expect(PAPER_DOLL.bottom).toEqual(['mainhand', 'offhand', 'ranged'])
    for (const slot of GEAR_SLOTS) {
      expect(SLOT_LABELS[slot]).toBeTruthy()
      expect(EMPTY_SLOT_ICONS[slot]).toMatch(/^inventoryslot_/)
    }
  })

  it('fills slots from the snapshot and leaves the others empty', () => {
    const layout = layoutGear([item('head', 1), item('finger2', 2), item('ranged', 3), item('head', 99)])
    expect(layout.left[0]).toMatchObject({ slot: 'head', label: 'Tête', item: { itemId: 1 } })
    expect(layout.left[1]?.item).toBeNull()
    expect(layout.right.find((s) => s.slot === 'finger2')?.item?.itemId).toBe(2)
    expect(layout.bottom[2]?.item?.itemId).toBe(3)
    expect(layout.equipped).toBe(3)
    expect(layout.total).toBe(19)
  })

  it('handles a character without gear', () => {
    const layout = layoutGear(null)
    expect(layout.equipped).toBe(0)
    expect(layout.left.every((s) => s.item === null)).toBe(true)
  })
})

describe('item display', () => {
  it('prefers the French name', () => {
    expect(itemName(item('head', 7, { name: 'Sageblade', nameFr: 'Lame feuille-de-saule' }))).toBe('Lame feuille-de-saule')
    expect(itemName(item('head', 7, { name: 'Sageblade' }))).toBe('Sageblade')
    expect(itemName(item('head', 7))).toBe('Objet 7')
  })

  it('shows the enchant text, or a generic word when only the id is known', () => {
    expect(enchantLabel({ enchant: '+8 Intelligence', enchantId: 1883 })).toBe('+8 Intelligence')
    expect(enchantLabel({ enchant: null, enchantId: 1883 })).toBe('Enchanté')
    expect(enchantLabel({ enchant: null, enchantId: null })).toBeNull()
  })

  it('rounds item levels and hides unknown ones', () => {
    expect(formatIlvl(61.6)).toBe('62')
    expect(formatIlvl(null)).toBe('–')
    expect(formatIlvl(0)).toBe('–')
  })

  it('names the sources', () => {
    expect(gearSourceLabel('armory')).toBe('Armurerie Blizzard')
    expect(gearSourceLabel('raiderio')).toBe('Raider.IO')
    expect(gearSourceLabel('addon')).toBe('Add-on')
    expect(gearSourceLabel(null)).toBe('Aucune')
  })
})

describe('gear freshness', () => {
  const now = Date.parse('2026-12-10T20:00:00Z')
  const daysAgo = (d: number) => new Date(now - d * 86_400_000).toISOString()
  it('ages with the weekly reset in mind', () => {
    expect(gearFreshness(null, now)).toBe('none')
    expect(gearFreshness('pas une date', now)).toBe('none')
    expect(gearFreshness(daysAgo(0.1), now)).toBe('fresh')
    expect(gearFreshness(daysAgo(6.9), now)).toBe('fresh')
    expect(gearFreshness(daysAgo(8), now)).toBe('aging')
    expect(gearFreshness(daysAgo(30), now)).toBe('stale')
    expect(gearFreshness(new Date(now + 60_000).toISOString(), now)).toBe('fresh')
  })
})

describe('update age', () => {
  const now = Date.parse('2026-12-10T20:00:00Z')
  it('reads like a sentence after "mis à jour"', () => {
    expect(updatedAgo(new Date(now - 10_000).toISOString(), now)).toBe('à l’instant')
    expect(updatedAgo(new Date(now + 120_000).toISOString(), now)).toBe('à l’instant')
    expect(updatedAgo(new Date(now - 3 * 3_600_000).toISOString(), now)).toBe('il y a 3 heures')
    expect(updatedAgo(new Date(now - 86_400_000).toISOString(), now)).toBe('hier')
    expect(updatedAgo(new Date(now - 5 * 86_400_000).toISOString(), now)).toBe('il y a 5 jours')
    expect(updatedAgo('n’importe quoi', now)).toBe('à une date inconnue')
  })
})

describe('talents', () => {
  it('translates English names and armory slugs, keeps French ones', () => {
    expect(talentTreeName('SHAMAN', 0, 'Elemental Combat')).toBe('Combat élémentaire')
    expect(talentTreeName('DRUID', 1, 'feral-combat')).toBe('Combat farouche')
    expect(talentTreeName('PRIEST', 2, 'Shadow')).toBe('Magie de l’ombre')
    expect(talentTreeName('MAGE', 1, 'Feu')).toBe('Feu')
    expect(talentTreeName('PALADIN', 2, '')).toBe('Vindicte')
    expect(talentTreeName('PALADIN', 5, null)).toBe('Arbre 6')
  })

  it('summarises points per tree', () => {
    const s = summarizeTalents(
      [
        { name: 'Arcane', points: 31 },
        { name: '', points: 20 },
        { name: 'Givre', points: 0 },
      ],
      'MAGE',
    )
    expect(s).toEqual({
      points: '31/20/0',
      total: 51,
      trees: [
        { name: 'Arcanes', points: 31 },
        { name: 'Feu', points: 20 },
        { name: 'Givre', points: 0 },
      ],
    })
    expect(summarizeTalents(null, 'MAGE')).toBeNull()
    expect(summarizeTalents([], 'MAGE')).toBeNull()
  })
})

describe('detected spec', () => {
  const shaman = { class: 'SHAMAN' as const, spec: 'rsham', offspec: 'enh' }
  it('suggests the spec read from the talents only when it differs and fits the class', () => {
    expect(detectedSpecSuggestion(shaman, { detectedSpec: 'ele' })).toBe('ele')
    expect(detectedSpecSuggestion(shaman, { detectedSpec: 'rsham' })).toBeNull()
    expect(detectedSpecSuggestion(shaman, { detectedSpec: 'frost' })).toBeNull()
    expect(detectedSpecSuggestion(shaman, { detectedSpec: null })).toBeNull()
    expect(detectedSpecSuggestion(shaman, null)).toBeNull()
  })

  it('swaps main spec and offspec when the offspec is promoted', () => {
    expect(promoteSpecPatch(shaman, 'enh')).toEqual({ spec: 'enh', offspec: 'rsham' })
    expect(promoteSpecPatch(shaman, 'ele')).toEqual({ spec: 'ele' })
  })
})

describe('character cache after a change', () => {
  const character: Character = {
    id: 7,
    name: 'Ysolde',
    surname: 'Brisegivre',
    class: 'MAGE',
    spec: 'fire',
    offspec: 'frost',
    race: 'Gnome',
    level: 60,
    discordUserId: null,
    discordName: null,
    note: null,
    ilvl: 61,
    gearSource: 'addon',
    gearUpdatedAt: '2026-12-01T20:00:00.000Z',
    archived: false,
    createdAt: '2026-11-01T20:00:00.000Z',
    updatedAt: '2026-12-01T20:00:00.000Z',
  }
  const detail: CharacterDetail = {
    ...character,
    gear: null,
    raids: [],
    attendance: { eligible: 2, attended: 1, signedUp: 2, rate: 0.5 },
  }

  it('merges the PATCH result into the cached sheet at once and marks the lists stale', () => {
    const qc = new QueryClient()
    qc.setQueryData(qk.character(7), detail)
    qc.setQueryData(qk.characters(false), [])
    applyCharacterUpdate(qc, { ...character, spec: 'frost', offspec: 'fire', updatedAt: '2026-12-02T20:00:00.000Z' })
    const cached = qc.getQueryData<CharacterDetail>(qk.character(7))
    expect(cached).toMatchObject({ spec: 'frost', offspec: 'fire', updatedAt: '2026-12-02T20:00:00.000Z' })
    // What a PATCH does not return stays: history and attendance.
    expect(cached?.attendance.rate).toBe(0.5)
    expect(qc.getQueryState(qk.characters(false))?.isInvalidated).toBe(true)
    qc.clear()
  })

  it('does not invent a sheet that was never loaded', () => {
    const qc = new QueryClient()
    applyCharacterUpdate(qc, character)
    expect(qc.getQueryData(qk.character(7))).toBeUndefined()
    qc.clear()
  })

  it('stores the sheet returned by a gear import or refresh', () => {
    const qc = new QueryClient()
    qc.setQueryData(qk.characters(true), [])
    applyCharacterDetail(qc, { ...detail, ilvl: 63 })
    expect(qc.getQueryData<CharacterDetail>(qk.character(7))?.ilvl).toBe(63)
    expect(qc.getQueryState(qk.characters(true))?.isInvalidated).toBe(true)
    qc.clear()
  })
})
