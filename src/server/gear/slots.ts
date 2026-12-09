// Equipment slots as each source names them, mapped to our GearSlot keys.

import { GEAR_SLOTS, type GearSlot } from '../../shared/types.ts'

/** Blizzard Profile API slot.type. AMMO is left out on purpose. */
const BLIZZARD_SLOTS: Record<string, GearSlot> = {
  HEAD: 'head',
  NECK: 'neck',
  SHOULDER: 'shoulder',
  BACK: 'back',
  CHEST: 'chest',
  SHIRT: 'shirt',
  TABARD: 'tabard',
  WRIST: 'wrist',
  HANDS: 'hands',
  WAIST: 'waist',
  LEGS: 'legs',
  FEET: 'feet',
  FINGER_1: 'finger1',
  FINGER_2: 'finger2',
  TRINKET_1: 'trinket1',
  TRINKET_2: 'trinket2',
  MAIN_HAND: 'mainhand',
  OFF_HAND: 'offhand',
  RANGED: 'ranged',
}

export function slotFromBlizzard(type: string | null): GearSlot | null {
  return type ? (BLIZZARD_SLOTS[type.toUpperCase()] ?? null) : null
}

/** In-game inventory slot ids (GetInventoryItemLink). 0 is ammo and is left out. */
const WOW_SLOT_IDS: Record<number, GearSlot> = {
  1: 'head',
  2: 'neck',
  3: 'shoulder',
  4: 'shirt',
  5: 'chest',
  6: 'waist',
  7: 'legs',
  8: 'feet',
  9: 'wrist',
  10: 'hands',
  11: 'finger1',
  12: 'finger2',
  13: 'trinket1',
  14: 'trinket2',
  15: 'back',
  16: 'mainhand',
  17: 'offhand',
  18: 'ranged',
  19: 'tabard',
}

export function slotFromInventoryId(id: number): GearSlot | null {
  return WOW_SLOT_IDS[id] ?? null
}

/** Order of gear.items in a WoWSims Exporter export (its EquipmentSpec layout). */
export const WOWSIMS_SLOT_ORDER: readonly GearSlot[] = [
  'head',
  'neck',
  'shoulder',
  'back',
  'chest',
  'wrist',
  'hands',
  'waist',
  'legs',
  'feet',
  'finger1',
  'finger2',
  'trinket1',
  'trinket2',
  'mainhand',
  'offhand',
  'ranged',
]

/** Raider.IO keys gear.items by our own slot names; anything else is ignored. */
export function slotFromRaiderIo(key: string): GearSlot | null {
  return (GEAR_SLOTS as readonly string[]).includes(key) ? (key as GearSlot) : null
}

const SLOT_ORDER = new Map<GearSlot, number>(GEAR_SLOTS.map((s, i) => [s, i]))

/** Sorts by the paper-doll order of GEAR_SLOTS and keeps the first item of each slot. */
export function sortBySlot<T extends { slot: GearSlot }>(items: readonly T[]): T[] {
  const seen = new Set<GearSlot>()
  return [...items]
    .sort((a, b) => (SLOT_ORDER.get(a.slot) ?? 99) - (SLOT_ORDER.get(b.slot) ?? 99))
    .filter((item) => {
      if (seen.has(item.slot)) return false
      seen.add(item.slot)
      return true
    })
}
