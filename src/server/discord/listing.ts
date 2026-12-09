// Channel and role lists for the officers' settings page, sorted like Discord shows them.

import type { DiscordChannel } from '../../shared/types.ts'

export interface ChannelEntry {
  id: string
  name: string
  /** Raw position of the channel inside its category. */
  position: number
  parent: { id: string; name: string; position: number } | null
}

function compareSnowflakes(a: string, b: string): number {
  return a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)
}

/** Channels without a category first, then category by category, each in its own order. */
export function sortChannels(entries: readonly ChannelEntry[]): DiscordChannel[] {
  return [...entries]
    .sort(
      (a, b) =>
        (a.parent?.position ?? -1) - (b.parent?.position ?? -1) ||
        compareSnowflakes(a.parent?.id ?? '', b.parent?.id ?? '') ||
        a.position - b.position ||
        compareSnowflakes(a.id, b.id),
    )
    .map((e) => ({ id: e.id, name: e.name, parent: e.parent?.name ?? null }))
}

export interface RoleEntry {
  id: string
  name: string
  mentionable: boolean
  position: number
}

/** Highest roles first, as in the server settings. */
export function sortRoles(entries: readonly RoleEntry[]): { id: string; name: string; mentionable: boolean }[] {
  return [...entries]
    .sort((a, b) => b.position - a.position || compareSnowflakes(a.id, b.id))
    .map((r) => ({ id: r.id, name: r.name, mentionable: r.mentionable }))
}
