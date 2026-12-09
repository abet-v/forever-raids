import type { GearSlot } from '../../shared/types.ts'

const EXCLUDED: ReadonlySet<GearSlot> = new Set(['shirt', 'tabard'])

/**
 * Average item level of the equipped items:
 * - every equipped item whose level is known counts once, ranged slot included;
 * - shirt and tabard never count;
 * - a two-handed main hand with an empty off-hand slot counts twice (it fills both hands).
 * Unlike the game's own figure, empty slots and items with an unknown level are left out of
 * both the sum and the count, so a missing level never drags the average down. Rounded to
 * one decimal; null when no level is known at all.
 */
export function averageItemLevel(
  items: readonly { slot: GearSlot; itemLevel: number | null }[],
  mainHandIsTwoHand: boolean,
): number | null {
  let total = 0
  let count = 0
  const hasOffHand = items.some((i) => i.slot === 'offhand')
  for (const item of items) {
    if (EXCLUDED.has(item.slot) || item.itemLevel == null || !(item.itemLevel > 0)) continue
    const weight = item.slot === 'mainhand' && mainHandIsTwoHand && !hasOffHand ? 2 : 1
    total += item.itemLevel * weight
    count += weight
  }
  return count > 0 ? Math.round((total / count) * 10) / 10 : null
}
