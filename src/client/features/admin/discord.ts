// Pure helpers of the Discord settings card: bot status, channel groups, reminder options.

import type { DiscordChannel, PublicConfig } from '../../../shared/types.ts'

export type BotState = 'connected' | 'offline' | 'unconfigured'

export function botState(discord: Pick<PublicConfig['discord'], 'enabled' | 'ready'>): BotState {
  if (!discord.enabled) return 'unconfigured'
  return discord.ready ? 'connected' : 'offline'
}

export const BOT_STATE_LABELS: Record<BotState, string> = {
  connected: 'connecté',
  offline: 'hors ligne',
  unconfigured: 'non configuré',
}

export interface ChannelGroup {
  /** Category name, null for channels outside any category. */
  parent: string | null
  channels: DiscordChannel[]
}

/** Groups channels by category, keeping Discord's order; channels without a category come first. */
export function groupChannels(channels: readonly DiscordChannel[]): ChannelGroup[] {
  const groups = new Map<string | null, DiscordChannel[]>()
  groups.set(null, [])
  for (const ch of channels) {
    const key = ch.parent?.trim() || null
    const list = groups.get(key)
    if (list) list.push(ch)
    else groups.set(key, [ch])
  }
  return [...groups.entries()].filter(([, list]) => list.length > 0).map(([parent, list]) => ({ parent, channels: list }))
}

export const REMINDER_CHOICES: readonly number[] = [0, 15, 30, 60, 120]

export function reminderLabel(minutes: number): string {
  if (minutes <= 0) return 'Désactivé'
  if (minutes < 60) return `${minutes} min avant`
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  return m ? `${h} h ${String(m).padStart(2, '0')} avant` : `${h} h avant`
}

/** The usual choices, plus the current value when it was set to something else. */
export function reminderOptions(current: number | null | undefined): number[] {
  const set = new Set(REMINDER_CHOICES)
  if (current != null && current >= 0) set.add(current)
  return [...set].sort((a, b) => a - b)
}
