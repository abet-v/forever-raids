// Discord bot entry point, loaded lazily by src/server/index.ts.

import type { AppConfig } from '../config.ts'
import type { Bus } from '../events.ts'
import type { Repo } from '../repo.ts'
import type { DiscordService, GearService } from '../services.ts'
import { DiscordBot } from './bot.ts'

/**
 * Starts the bot when a token is configured. Returns at once: the gateway connection is made
 * (and retried while Discord is unreachable) in the background, status().ready tells when it
 * is up.
 */
export async function startDiscord(deps: {
  config: AppConfig
  repo: Repo
  bus: Bus
  /** Armory (character autocomplete and lookup, background gear fetch); null without the gear module. */
  gear?: GearService | null
}): Promise<DiscordService | null> {
  const token = deps.config.discordToken
  if (!token) return null
  const bot = new DiscordBot({ ...deps, token })
  bot.start()
  return bot
}
