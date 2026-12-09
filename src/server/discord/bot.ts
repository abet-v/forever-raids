// The Discord bot as seen by the rest of the server (DiscordService). It owns the gateway
// connection: logs in without blocking the site, retries while Discord is unreachable, and
// keeps serving one Discord server: the one pinned by DISCORD_GUILD_ID (it leaves any other it
// is invited to), else the first one it is invited to. It never switches to another server on
// its own: a server it was not asked to serve may be a stranger's.

import {
  ChannelType,
  Events,
  PermissionFlagsBits,
  RESTEvents,
  Status,
  type Client,
  type Guild,
  type Interaction,
} from 'discord.js'
import type { DiscordChannel, PublicConfig, Raid } from '../../shared/types.ts'
import type { AppConfig } from '../config.ts'
import type { Bus } from '../events.ts'
import type { Repo } from '../repo.ts'
import type { DiscordService, GearService } from '../services.ts'
import { Announcer, type AnnounceOptions } from './announcer.ts'
import { describeError } from './api-errors.ts'
import { createClient, inviteUrl, isFatalLoginError, pickGuild } from './client.ts'
import { COMMANDS_HASH_SETTING, registerCommands } from './commands.ts'
import { log, type BotContext } from './context.ts'
import { syncClassEmojis, type ClassEmojis } from './emojis.ts'
import { createInteractionHandler } from './interactions.ts'
import { sortChannels, sortRoles, type ChannelEntry } from './listing.ts'
import { Reminders } from './reminders.ts'

/**
 * Server the bot was last removed from. The stored server id is cleared then; this keeps the next
 * start from taking the first server the bot is in, which only the very first start does.
 */
export const LEFT_GUILD_SETTING = 'discordLeftGuildId'

const RETRY_FIRST_MS = 15_000
const RETRY_MAX_MS = 5 * 60_000
/** index.ts force-exits 8 s after a shutdown signal: leave time for client.destroy(). */
const FLUSH_TIMEOUT_MS = 5_000

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms)
    promise.then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (err: unknown) => {
        clearTimeout(timer)
        reject(err)
      },
    )
  })
}

export interface DiscordBotDeps {
  config: AppConfig
  repo: Repo
  bus: Bus
  token: string
  /** Armory directory and background gear fetch for the character flows; null without the gear module. */
  gear?: GearService | null
  /** Builds a fresh gateway client for each connection attempt (replaced in tests). */
  createClient?: () => Client
}

export class DiscordBot implements DiscordService {
  private readonly repo: Repo
  private readonly bus: Bus
  private readonly token: string
  private readonly newClient: () => Client
  private readonly ctx: BotContext
  private readonly announcer: Announcer
  private readonly reminders: Reminders
  private readonly handleInteraction: (interaction: Interaction) => Promise<void>
  private client: Client | null = null
  private guildId: string | null = null
  private emojiMap: ClassEmojis = {}
  private unsubscribe: (() => void) | null = null
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private failedAttempts = 0
  private stopped = false

  constructor(deps: DiscordBotDeps) {
    this.repo = deps.repo
    this.bus = deps.bus
    this.token = deps.token
    this.newClient = deps.createClient ?? createClient
    const gear = deps.gear ?? null
    this.ctx = {
      config: deps.config,
      repo: deps.repo,
      bus: deps.bus,
      client: () => this.readyClient(),
      guild: () => this.currentGuild(),
      emojis: () => this.emojiMap,
      gear: () => gear,
    }
    this.announcer = new Announcer(this.ctx)
    this.reminders = new Reminders(this.ctx, this.announcer)
    this.handleInteraction = createInteractionHandler({ ctx: this.ctx, announcer: this.announcer })
  }

  /** Subscribes to changes and connects in the background; never waits for Discord. */
  start(): void {
    this.unsubscribe = this.bus.on((event) => this.announcer.onEvent(event))
    this.reminders.start()
    this.connect()
  }

  // -------------------------------------------------------------------------
  // connection

  private readyClient(): Client<true> | null {
    const client = this.client
    return client?.isReady() ? client : null
  }

  private currentGuild(): Guild | null {
    const client = this.readyClient()
    return client && this.guildId ? (client.guilds.cache.get(this.guildId) ?? null) : null
  }

  /** Connected to the gateway right now: discord.js keeps isReady() true while a shard reconnects. */
  private gatewayUp(): boolean {
    const shards = this.readyClient()?.ws.shards
    return shards != null && shards.size > 0 && shards.every((shard) => shard.status === Status.Ready)
  }

  private connect(): void {
    if (this.stopped) return
    const client = this.newClient()
    this.wire(client)
    this.client = client
    client.login(this.token).then(
      () => {
        this.failedAttempts = 0
      },
      (err: unknown) => {
        // login() already destroyed this client; the next attempt uses a fresh one.
        if (this.stopped || this.client !== client) return
        this.client = null
        if (isFatalLoginError(err)) {
          log.error('Discord refuses DISCORD_TOKEN: the bot stays offline until the token is fixed')
          return
        }
        this.retryLater(`cannot connect to Discord (${describeError(err)})`)
      },
    )
  }

  private retryLater(reason: string): void {
    const delay = Math.min(RETRY_MAX_MS, RETRY_FIRST_MS * 2 ** this.failedAttempts++)
    log.warn(`${reason}, next attempt in ${Math.round(delay / 1000)} s`)
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      this.connect()
    }, delay)
    this.retryTimer.unref()
  }

  /**
   * discord.js emits ShardDisconnect only for close codes it will not recover from (token reset,
   * refused intents...): the shard is dead for good. Start over with a fresh client; a token
   * Discord now refuses stops the retries in connect().
   */
  private onGatewayLost(client: Client, code: number): void {
    if (this.stopped || this.client !== client) return
    this.client = null
    client.destroy().catch((err: unknown) => log.warn(`cannot close the dead client: ${describeError(err)}`))
    this.retryLater(`the gateway closed the connection for good (code ${code})`)
    // The settings page shows the bot offline until the next connection.
    this.bus.emit({ type: 'settings' })
  }

  private wire(client: Client): void {
    client.once(Events.ClientReady, (ready) => void this.onReady(ready))
    client.on(Events.InteractionCreate, (interaction) => {
      this.handleInteraction(interaction).catch((err: unknown) => log.error(`interaction handler crashed: ${describeError(err)}`))
    })
    client.on(Events.GuildCreate, (guild) => this.onGuildJoined(guild))
    client.on(Events.GuildDelete, (guild) => this.onGuildLeft(guild))
    // Edits that failed while the connection was down are caught up on resume, or on the new
    // session opened after a long outage (the first session is handled by onReady).
    client.on(Events.ShardResume, () => this.announcer.renderActive())
    client.on(Events.ShardReady, () => {
      if (client.isReady()) this.announcer.renderActive()
    })
    client.on(Events.ShardDisconnect, (event) => this.onGatewayLost(client, event.code))
    client.on(Events.ShardReconnecting, () => log.info('reconnecting to the gateway'))
    client.on(Events.Error, (err) => log.error(`client error: ${describeError(err)}`))
    client.on(Events.Warn, (message) => log.warn(message))
    client.rest.on(RESTEvents.RateLimited, (info) => log.warn(`rate limited on ${info.route}, waiting ${info.retryAfter} ms`))
  }

  private async onReady(client: Client<true>): Promise<void> {
    try {
      log.info(`connected as ${client.user.tag}`)
      // The pinned server, else the stored one, else the one the bot was removed from: once a
      // server was served, any other server the bot is in may be a stranger's.
      const known =
        this.ctx.config.discordGuildId ?? this.repo.getSettings().discordGuildId ?? this.repo.getSetting(LEFT_GUILD_SETTING)
      const guild = pickGuild(client.guilds.cache.values(), known)
      if (guild) await this.adopt(guild)
      else {
        // Maybe removed from its server while offline: invited back, it is adopted again (this
        // client may follow one that served it) and registers its commands again (see onGuildLeft).
        this.guildId = null
        if (known) this.repo.setSetting(COMMANDS_HASH_SETTING, null)
        log.warn(
          `${known ? `the bot is not in the Discord server ${known}` : 'the bot is in no Discord server yet'}, invite it with ${inviteUrl(client.application.id)}`,
        )
      }
      this.emojiMap = await syncClassEmojis(client.application, log)
      this.announcer.renderActive()
      this.bus.emit({ type: 'settings' })
    } catch (err) {
      log.error(`setup after login failed: ${describeError(err)}`)
    }
  }

  /** Serves this Discord server from now on, and makes sure its slash commands are current. */
  private async adopt(guild: Guild): Promise<void> {
    if (this.guildId !== guild.id) log.info(`serving the Discord server "${guild.name}"`)
    this.guildId = guild.id
    if (this.repo.getSettings().discordGuildId !== guild.id) this.repo.updateSettings({ discordGuildId: guild.id })
    try {
      if (await registerCommands(guild, this.repo)) log.info('slash commands registered')
    } catch (err) {
      log.error(`cannot register the slash commands: ${describeError(err)}`)
    }
  }

  // Gateway listeners: a rejection here would be unhandled and stop the whole site.

  private onGuildJoined(guild: Guild): void {
    const pinned = this.ctx.config.discordGuildId
    if (pinned && guild.id !== pinned) {
      log.warn(`invited to the server "${guild.name}" (${guild.id}), but DISCORD_GUILD_ID pins the server ${pinned}: leaving it`)
      guild.leave().catch((err: unknown) => log.error(`cannot leave the server "${guild.name}": ${describeError(err)}`))
      return
    }
    // Without a pin, the first server the bot is invited to while it serves none.
    if (this.currentGuild()) return
    this.adopt(guild)
      .then(() => {
        this.announcer.renderActive()
        this.bus.emit({ type: 'settings' })
      })
      .catch((err: unknown) => log.error(`cannot serve the server "${guild.name}": ${describeError(err)}`))
  }

  /** Removed from the served server: serve none until the next invitation, never another server it is in. */
  private onGuildLeft(guild: Guild): void {
    if (guild.id !== this.guildId) return
    log.warn(`the bot was removed from "${guild.name}", it serves no server until it is invited to one`)
    this.guildId = null
    try {
      // Remembered so that the next start does not take any server the bot is still in.
      this.repo.setSetting(LEFT_GUILD_SETTING, guild.id)
      this.repo.updateSettings({ discordGuildId: null })
      // The server may have dropped the bot's commands with it: invited back, the bot registers
      // them again, though their hash did not change.
      this.repo.setSetting(COMMANDS_HASH_SETTING, null)
      this.bus.emit({ type: 'settings' })
    } catch (err) {
      log.error(`cannot forget the server "${guild.name}": ${describeError(err)}`)
    }
  }

  // -------------------------------------------------------------------------
  // DiscordService

  status(): PublicConfig['discord'] {
    const guild = this.currentGuild()
    const channelId = this.repo.getSettings().discordChannelId
    const channel = guild && channelId ? guild.channels.cache.get(channelId) : undefined
    const applicationId = this.client?.application?.id ?? null
    return {
      enabled: true,
      ready: this.gatewayUp(),
      guildId: guild?.id ?? this.repo.getSettings().discordGuildId,
      guildName: guild?.name ?? null,
      channelId,
      channelName: channel?.name ?? null,
      inviteUrl: applicationId ? inviteUrl(applicationId) : null,
    }
  }

  async listChannels(): Promise<DiscordChannel[]> {
    const guild = this.currentGuild()
    if (!guild) return []
    const me = guild.members.me ?? (await guild.members.fetchMe().catch(() => null))
    if (!me) return []
    const entries: ChannelEntry[] = []
    for (const channel of guild.channels.cache.values()) {
      if (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement) continue
      if (!channel.permissionsFor(me).has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages])) continue
      const parent = channel.parent
      entries.push({
        id: channel.id,
        name: channel.name,
        position: channel.rawPosition,
        parent: parent ? { id: parent.id, name: parent.name, position: parent.rawPosition } : null,
      })
    }
    return sortChannels(entries)
  }

  async listRoles(): Promise<{ id: string; name: string; mentionable: boolean }[]> {
    const guild = this.currentGuild()
    if (!guild) return []
    return sortRoles(
      [...guild.roles.cache.values()]
        .filter((role) => role.id !== guild.id && !role.managed)
        .map((role) => ({ id: role.id, name: role.name, mentionable: role.mentionable, position: role.position })),
    )
  }

  announce(raidId: number, opts?: AnnounceOptions): Promise<{ url: string | null }> {
    return this.announcer.announce(raidId, opts)
  }

  removeAnnouncement(raid: Raid): Promise<void> {
    return this.announcer.removeAnnouncement(raid)
  }

  /** Flushes pending announcement edits, then closes the gateway (destroy() drops the REST token). */
  async shutdown(): Promise<void> {
    if (this.stopped) return
    this.stopped = true
    if (this.retryTimer) clearTimeout(this.retryTimer)
    this.reminders.stop()
    this.unsubscribe?.()
    try {
      await withTimeout(this.announcer.flush(), FLUSH_TIMEOUT_MS)
    } catch (err) {
      log.warn(`pending announcement edits not flushed: ${describeError(err)}`)
    }
    this.announcer.stop()
    const client = this.client
    this.client = null
    await client?.destroy()
  }
}
