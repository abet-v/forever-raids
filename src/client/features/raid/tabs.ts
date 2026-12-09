// Tabs of the raid page and their URLs: /raids/:id, /raids/:id/compo, /groupes, /bilan.

import type { Raid } from '../../../shared/types.ts'

export const RAID_TABS = ['inscriptions', 'compo', 'groupes', 'bilan'] as const
export type RaidTab = (typeof RAID_TABS)[number]

/** The report is public once the raid is done; officers see it all along to fill it in. */
export function canSeeReport(raid: Pick<Raid, 'status'>, officer: boolean): boolean {
  return officer || raid.status === 'done'
}

/** Tab named in the URL, falling back to the sign-ups for unknown or hidden tabs. */
export function resolveTab(param: string | undefined, reportVisible: boolean): RaidTab {
  const tab = RAID_TABS.find((t) => t === param) ?? 'inscriptions'
  return tab === 'bilan' && !reportVisible ? 'inscriptions' : tab
}

export function tabHref(raidId: number, tab: RaidTab): string {
  return tab === 'inscriptions' ? `/raids/${raidId}` : `/raids/${raidId}/${tab}`
}
