// Tabs of the raid page and their URLs: /raids/:id/<tab>, the raid's default tab at /raids/:id
// (the sign-ups, or the recap once the raid is done). Old /bilan links open the recap.

import { RAIDS } from '../../../shared/game/raids.ts'
import type { Raid } from '../../../shared/types.ts'

export const RAID_TABS = ['inscriptions', 'compo', 'groupes', 'strat', 'recap', 'butin'] as const
export type RaidTab = (typeof RAID_TABS)[number]

/** Tabs renamed since: links shared before still land on the right one. */
const TAB_ALIASES: Readonly<Record<string, RaidTab>> = { bilan: 'recap' }

/**
 * The recap (and the report around it) is public once the raid is done, or as soon as a recap
 * is published; officers see it all along to close the raid.
 */
export function canSeeReport(raid: Pick<Raid, 'status'> & { recapAt?: string | null }, officer: boolean): boolean {
  return officer || raid.status === 'done' || raid.recapAt != null
}

/** The strategy tab exists for instances with bosses (not for a free-form outing). */
export function hasStrat(raid: Pick<Raid, 'instance'>): boolean {
  return (Object.hasOwn(RAIDS, raid.instance) ? (RAIDS[raid.instance]?.bosses.length ?? 0) : 0) > 0
}

/** Tab shown at /raids/:id: the recap once the raid is done, the sign-ups before. */
export function defaultTab(raid: Pick<Raid, 'status'>, reportVisible: boolean): RaidTab {
  return raid.status === 'done' && reportVisible ? 'recap' : 'inscriptions'
}

/**
 * Tab named in the URL, falling back to the default tab for unknown or hidden tabs. The loot tab
 * shows for officers (to import it) and, for members, once the raid has loot.
 */
export function resolveTab(
  param: string | undefined,
  reportVisible: boolean,
  lootVisible = false,
  stratVisible = true,
  fallback: RaidTab = 'inscriptions',
): RaidTab {
  const named = param == null ? undefined : Object.hasOwn(TAB_ALIASES, param) ? TAB_ALIASES[param] : RAID_TABS.find((t) => t === param)
  const tab = named ?? fallback
  if (tab === 'recap' && !reportVisible) return fallback === 'recap' ? 'inscriptions' : fallback
  if (tab === 'strat' && !stratVisible) return fallback
  return tab === 'butin' && !lootVisible ? fallback : tab
}

export function tabHref(raidId: number, tab: RaidTab, fallback: RaidTab = 'inscriptions'): string {
  return tab === fallback ? `/raids/${raidId}` : `/raids/${raidId}/${tab}`
}
