// Tabs of the raid page and their URLs: /raids/:id, /raids/:id/compo, /groupes, /strat, /bilan,
// /butin.

import { RAIDS } from '../../../shared/game/raids.ts'
import type { Raid } from '../../../shared/types.ts'

export const RAID_TABS = ['inscriptions', 'compo', 'groupes', 'strat', 'bilan', 'butin'] as const
export type RaidTab = (typeof RAID_TABS)[number]

/** The report is public once the raid is done; officers see it all along to fill it in. */
export function canSeeReport(raid: Pick<Raid, 'status'>, officer: boolean): boolean {
  return officer || raid.status === 'done'
}

/** The strategy tab exists for instances with bosses (not for a free-form outing). */
export function hasStrat(raid: Pick<Raid, 'instance'>): boolean {
  return (Object.hasOwn(RAIDS, raid.instance) ? (RAIDS[raid.instance]?.bosses.length ?? 0) : 0) > 0
}

/**
 * Tab named in the URL, falling back to the sign-ups for unknown or hidden tabs. The loot tab
 * shows for officers (to import it) and, for members, once the raid has loot.
 */
export function resolveTab(param: string | undefined, reportVisible: boolean, lootVisible = false, stratVisible = true): RaidTab {
  const tab = RAID_TABS.find((t) => t === param) ?? 'inscriptions'
  if (tab === 'bilan' && !reportVisible) return 'inscriptions'
  if (tab === 'strat' && !stratVisible) return 'inscriptions'
  return tab === 'butin' && !lootVisible ? 'inscriptions' : tab
}

export function tabHref(raidId: number, tab: RaidTab): string {
  return tab === 'inscriptions' ? `/raids/${raidId}` : `/raids/${raidId}/${tab}`
}
