// State shared by the bot's modules. The client and the Discord server can change while the
// process runs (reconnection, bot invited elsewhere), so modules read them through getters.

import type { Client, Guild } from 'discord.js'
import type { AppConfig } from '../config.ts'
import type { Bus } from '../events.ts'
import type { Repo } from '../repo.ts'
import type { GearService } from '../services.ts'
import type { ClassEmojis } from './emojis.ts'

export interface Logger {
  info(message: string, ...details: unknown[]): void
  warn(message: string, ...details: unknown[]): void
  error(message: string, ...details: unknown[]): void
}

export const log: Logger = {
  info: (message, ...details) => console.log(`[discord] ${message}`, ...details),
  warn: (message, ...details) => console.warn(`[discord] ${message}`, ...details),
  error: (message, ...details) => console.error(`[discord] ${message}`, ...details),
}

export interface BotContext {
  readonly config: AppConfig
  readonly repo: Repo
  readonly bus: Bus
  /** The gateway client when it is ready, else null. */
  client(): Client<true> | null
  /** The one Discord server the bot serves, null until it is known. */
  guild(): Guild | null
  /** Application emojis of the classes; missing entries fall back to text. */
  emojis(): ClassEmojis
  /**
   * Gear module: the armory directory (character suggestions and lookup) and the background gear
   * fetch of new characters. Null when the module is not loaded.
   */
  gear(): GearService | null
}
