// Raid announcements on Discord: posting, re-rendering after every change (site or Discord),
// the discussion thread and the optional scheduled event. All work on a raid goes through one
// RenderQueue, so a post, its edits and its deletion never race.

import {
  ChannelType,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventStatus,
  MessageFlags,
  PermissionFlagsBits,
  RESTJSONErrorCodes,
  ThreadAutoArchiveDuration,
  type Client,
  type Guild,
  type GuildScheduledEventCreateOptions,
} from 'discord.js'
import type { LiveEvent, Raid, RaidDetail } from '../../shared/types.ts'
import { HttpError, NotFoundError } from '../errors.ts'
import { UPCOMING_GRACE_MS } from '../repo.ts'
import { describeError, isDiscordError, toHttpError } from './api-errors.ts'
import { log, type BotContext } from './context.ts'
import { instanceName, truncate } from './format.ts'
import { buildAnnouncement, type Announcement, type RenderContext } from './render.ts'
import { RenderQueue } from './render-queue.ts'

export const RENDER_THROTTLE_MS = 1500
/** Announced raids that started this recently are re-rendered on boot (their buttons may need closing). */
const RECENT_PAST_MS = 2 * 24 * 60 * 60 * 1000
const DEFAULT_DURATION_MINUTES = 180
const EVENT_LOCATION = 'En jeu · WoW Forever'

export type RenderOutcome = 'edited' | 'unchanged' | 'missing' | 'no-message' | 'offline'

export interface AnnounceOptions {
  /**
   * False for background updates (raid edited or closed on the site): when the message was deleted
   * on Discord, no new one is posted, since posting pings the role again. Defaults to true.
   */
  repost?: boolean
}

async function guildTextChannel(client: Client<true>, channelId: string) {
  const channel = await client.channels.fetch(channelId)
  if (!channel?.isTextBased() || channel.isDMBased()) throw new Error(`channel ${channelId} is not a server text channel`)
  return channel
}

function messageUrl(guildId: string, channelId: string, messageId: string): string {
  return `https://discord.com/channels/${guildId}/${channelId}/${messageId}`
}

function eventOptions(raid: Raid, link: string | null): GuildScheduledEventCreateOptions {
  const start = new Date(raid.startsAt)
  const end = new Date(start.getTime() + (raid.durationMinutes ?? DEFAULT_DURATION_MINUTES) * 60_000)
  const parts = [`${instanceName(raid.instance)} · ${raid.size} joueurs`]
  if (link) parts.push(`Inscriptions : ${link}`)
  if (raid.description?.trim()) parts.push(raid.description.trim())
  return {
    name: truncate(raid.title, 100),
    scheduledStartTime: start,
    scheduledEndTime: end,
    privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
    entityType: GuildScheduledEventEntityType.External,
    entityMetadata: { location: EVENT_LOCATION },
    description: truncate(parts.join('\n\n'), 1000),
  }
}

export class Announcer {
  private readonly ctx: BotContext
  private readonly queue: RenderQueue
  /** Last components sent per raid, to skip edits that would change nothing. */
  private readonly lastPayload = new Map<number, string>()
  /** Characters shown by each raid's last render: a deleted character must disappear from it. */
  private readonly shownCharacters = new Map<number, ReadonlySet<number>>()
  /** When the buttons of an open announcement must close (start + 12 h). */
  private readonly closesAt = new Map<number, number>()
  private lastRoleId: string | null

  constructor(ctx: BotContext) {
    this.ctx = ctx
    this.lastRoleId = ctx.repo.getSettings().announceRoleId
    this.queue = new RenderQueue({
      delayMs: RENDER_THROTTLE_MS,
      render: (raidId) => this.renderScheduled(raidId),
      onError: (raidId, err) => log.error(`render of raid ${raidId} failed: ${describeError(err)}`),
    })
  }

  // -------------------------------------------------------------------------
  // rendering

  schedule(raidId: number, delayMs?: number): void {
    this.queue.schedule(raidId, delayMs)
  }

  /**
   * Re-renders the announced raids that may be out of date: upcoming ones and those of the last
   * two days. Called from gateway listeners: never throws.
   */
  renderActive(): void {
    try {
      const since = Date.now() - RECENT_PAST_MS
      const raids = this.ctx.repo
        .listRaids({ scope: 'all', limit: 300 })
        .filter((r) => r.discordMessageId && Date.parse(r.startsAt) >= since)
      // Spread the edits a little: they share the channel's rate limit.
      raids.forEach((r, i) => this.queue.schedule(r.id, i * 300))
    } catch (err) {
      log.error(`cannot list the announced raids: ${describeError(err)}`)
    }
  }

  /** Closes the buttons of announcements whose raid started more than 12 hours ago. */
  sweep(now = Date.now()): void {
    for (const [raidId, at] of this.closesAt) {
      if (at > now) continue
      this.closesAt.delete(raidId)
      this.queue.schedule(raidId, 0)
    }
  }

  /** Bus listener. Runs inside the emitter's caller (often an HTTP route): never throws. */
  onEvent(event: LiveEvent): void {
    try {
      const { repo } = this.ctx
      switch (event.type) {
        case 'raid':
          if (repo.getRaid(event.raidId)?.discordMessageId) this.queue.schedule(event.raidId)
          break
        case 'raid-deleted':
          this.queue.cancel(event.raidId)
          this.forget(event.raidId)
          break
        case 'character': {
          const ids = new Set<number>()
          for (const [raidId, shown] of this.shownCharacters) if (shown.has(event.characterId)) ids.add(raidId)
          for (const r of repo.listRaids({ scope: 'upcoming' }))
            if (r.discordMessageId && repo.findSignup(r.id, event.characterId)) ids.add(r.id)
          for (const raidId of ids) this.queue.schedule(raidId)
          break
        }
        case 'settings': {
          const roleId = repo.getSettings().announceRoleId
          if (roleId !== this.lastRoleId) {
            this.lastRoleId = roleId
            this.renderActive()
          }
          break
        }
      }
    } catch (err) {
      log.error(`cannot react to ${event.type} event: ${describeError(err)}`)
    }
  }

  private renderContext(): RenderContext {
    const settings = this.ctx.repo.getSettings()
    const guild = this.ctx.guild()
    const roleId = settings.announceRoleId && guild?.roles.cache.has(settings.announceRoleId) ? settings.announceRoleId : null
    return { publicUrl: this.ctx.config.publicUrl, emojis: this.ctx.emojis(), now: new Date(), roleId }
  }

  private remember(raid: RaidDetail, announcement: Announcement, payload: string): void {
    this.lastPayload.set(raid.id, payload)
    this.shownCharacters.set(raid.id, new Set(raid.signups.map((s) => s.characterId)))
    if (announcement.closed) this.closesAt.delete(raid.id)
    else this.closesAt.set(raid.id, Date.parse(raid.startsAt) + UPCOMING_GRACE_MS + 1000)
  }

  private forget(raidId: number): void {
    this.lastPayload.delete(raidId)
    this.shownCharacters.delete(raidId)
    this.closesAt.delete(raidId)
  }

  /** Edits the announcement from the database. force skips the "nothing changed" shortcut. */
  private async render(raidId: number, force: boolean): Promise<RenderOutcome> {
    const { repo } = this.ctx
    const raid = repo.getRaidDetail(raidId)
    if (!raid?.discordChannelId || !raid.discordMessageId) {
      this.forget(raidId)
      return 'no-message'
    }
    const client = this.ctx.client()
    if (!client) {
      // Renders resume on reconnection (see renderActive). The raid changed meanwhile, maybe only
      // where the message does not show it (its duration): that render edits whatever the
      // payload, so that the scheduled event catches up too (see renderScheduled).
      this.lastPayload.delete(raidId)
      return 'offline'
    }
    const announcement = buildAnnouncement(raid, this.renderContext())
    const payload = JSON.stringify(announcement.components)
    if (!force && this.lastPayload.get(raidId) === payload) return 'unchanged'
    try {
      const channel = await guildTextChannel(client, raid.discordChannelId)
      await channel.messages.edit(raid.discordMessageId, { components: announcement.components, allowedMentions: { parse: [] } })
    } catch (err) {
      if (isDiscordError(err, RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel)) {
        log.warn(`the announcement of raid ${raidId} no longer exists on Discord`)
        repo.setRaidDiscordMessage(raidId, null, null)
        this.forget(raidId)
        this.ctx.bus.emit({ type: 'raid', raidId })
        return 'missing'
      }
      throw err
    }
    this.remember(raid, announcement, payload)
    return 'edited'
  }

  /**
   * Render of the queue. An edited message means the raid changed, maybe while the bot was
   * offline (a cancellation, a new time): the scheduled event follows. So does it when the
   * message turns out deleted on Discord: the event drops the dead link, or goes with a cancelled
   * raid. syncEvent leaves an unchanged event alone, and unchanged messages skip it altogether.
   */
  private async renderScheduled(raidId: number): Promise<RenderOutcome> {
    const outcome = await this.render(raidId, false)
    if (outcome === 'edited' || outcome === 'missing') await this.syncEvent(raidId)
    return outcome
  }

  // -------------------------------------------------------------------------
  // posting and removal

  /**
   * Posts the announcement, or re-renders it when it exists. Returns the message URL, null when a
   * background update (repost: false) found no message to edit.
   */
  announce(raidId: number, opts: AnnounceOptions = {}): Promise<{ url: string | null }> {
    const repost = opts.repost ?? true
    return this.queue.exclusive(raidId, async () => {
      try {
        return await this.announceNow(raidId, repost)
      } catch (err) {
        if (!(err instanceof HttpError)) log.warn(`announcement of raid ${raidId} failed: ${describeError(err)}`)
        throw toHttpError(err)
      }
    })
  }

  private async announceNow(raidId: number, repost: boolean): Promise<{ url: string | null }> {
    const raid = this.ctx.repo.requireRaid(raidId)
    if (!this.ctx.client()) throw new HttpError(503, 'discord_offline', 'Le bot Discord n’est pas connecté, réessaie dans un instant')
    const guild = this.ctx.guild()
    if (!guild) throw new HttpError(409, 'discord_no_guild', 'Le bot n’est sur aucun serveur Discord : invite-le d’abord')
    if (raid.discordChannelId && raid.discordMessageId) {
      const outcome = await this.render(raidId, true)
      if (outcome !== 'missing') {
        await this.syncEvent(raidId)
        const channel = guild.client.channels.cache.get(raid.discordChannelId)
        const guildId = channel && !channel.isDMBased() ? channel.guildId : guild.id
        return { url: messageUrl(guildId, raid.discordChannelId, raid.discordMessageId) }
      }
      // Deleted on Discord: an officer's announce posts a new one below.
    }
    if (!repost) {
      // A background update never posts: a new message would ping the role again for a mere
      // edit. The scheduled event still follows the raid (moved, or deleted when cancelled).
      await this.syncEvent(raidId)
      return { url: null }
    }
    return this.post(raidId, guild)
  }

  private async post(raidId: number, guild: Guild): Promise<{ url: string }> {
    const { repo } = this.ctx
    const settings = repo.getSettings()
    if (!settings.discordChannelId) throw new HttpError(409, 'no_channel', 'Choisis un salon Discord dans les réglages')
    const channel = guild.channels.cache.get(settings.discordChannelId)
    if (!channel || (channel.type !== ChannelType.GuildText && channel.type !== ChannelType.GuildAnnouncement))
      throw new HttpError(409, 'bad_channel', 'Le salon Discord choisi n’existe plus : choisis-en un autre dans les réglages')
    const me = guild.members.me ?? (await guild.members.fetchMe())
    const permissions = channel.permissionsFor(me)
    if (!permissions.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]))
      throw new HttpError(
        409,
        'channel_forbidden',
        `Le bot ne peut pas écrire dans #${channel.name} : donne-lui les droits Voir le salon et Envoyer des messages`,
      )
    const raid = repo.getRaidDetail(raidId)
    if (!raid) throw new NotFoundError('Raid introuvable')
    const ctx = this.renderContext()
    const announcement = buildAnnouncement(raid, ctx)
    const message = await channel.send({
      flags: MessageFlags.IsComponentsV2,
      components: announcement.components,
      // The role is pinged once, here; later edits never ping.
      allowedMentions: ctx.roleId ? { roles: [ctx.roleId] } : { parse: [] },
    })
    if (!repo.getRaid(raidId)) {
      // Deleted while the message was on its way: removeAnnouncement, queued behind this post,
      // only knows the ids the raid had before, so the message is ours to delete.
      await message.delete().catch((err: unknown) => log.warn(`cannot delete the announcement of deleted raid ${raidId}: ${describeError(err)}`))
      throw new NotFoundError('Raid introuvable')
    }
    repo.setRaidDiscordMessage(raidId, channel.id, message.id)
    this.remember(raid, announcement, JSON.stringify(announcement.components))
    log.info(`announced raid ${raidId} in #${channel.name}`)
    if (permissions.has(PermissionFlagsBits.CreatePublicThreads)) {
      try {
        await message.startThread({
          name: truncate(`Raid · ${raid.title}`, 100),
          autoArchiveDuration: ThreadAutoArchiveDuration.OneWeek,
        })
      } catch (err) {
        log.warn(`cannot open the thread of raid ${raidId}: ${describeError(err)}`)
      }
    } else {
      log.warn(`no thread for raid ${raidId}: the bot cannot create threads in #${channel.name}`)
    }
    await this.syncEvent(raidId)
    this.ctx.bus.emit({ type: 'raid', raidId })
    return { url: message.url }
  }

  /**
   * Mirrors the raid as a Discord scheduled event. An event is only created for a raid whose
   * announcement exists: a background update of a raid whose message is gone moves or deletes
   * its event, never brings one back. Failures are logged, never thrown.
   */
  private async syncEvent(raidId: number): Promise<void> {
    try {
      await this.syncEventUnsafe(raidId)
    } catch (err) {
      log.warn(`scheduled event of raid ${raidId}: ${describeError(err)}`)
    }
  }

  private async syncEventUnsafe(raidId: number): Promise<void> {
    const { repo } = this.ctx
    const raid = repo.getRaid(raidId)
    const guild = this.ctx.guild()
    if (!raid || !guild) return
    const link = raid.discordChannelId && raid.discordMessageId ? messageUrl(guild.id, raid.discordChannelId, raid.discordMessageId) : null
    const upcoming = raid.status === 'planned' && Date.parse(raid.startsAt) > Date.now() + 60_000
    if (raid.discordEventId) {
      if (raid.status === 'cancelled') {
        try {
          await guild.scheduledEvents.delete(raid.discordEventId)
        } catch (err) {
          if (!isDiscordError(err, RESTJSONErrorCodes.UnknownGuildScheduledEvent)) throw err
        }
        repo.setRaidDiscordEvent(raidId, null)
        return
      }
      // Started, finished or past events cannot be moved; Discord closes them on its own.
      if (!upcoming) return
      try {
        // Without the scheduled-events intent the cache is never updated: always ask Discord.
        const event = await guild.scheduledEvents.fetch({ guildScheduledEvent: raid.discordEventId, force: true })
        const wanted = eventOptions(raid, link)
        const same =
          event.name === wanted.name &&
          event.description === (wanted.description ?? null) &&
          event.scheduledStartTimestamp === new Date(wanted.scheduledStartTime).getTime() &&
          event.scheduledEndTimestamp === (wanted.scheduledEndTime ? new Date(wanted.scheduledEndTime).getTime() : null) &&
          event.entityMetadata?.location === EVENT_LOCATION
        if (event.status === GuildScheduledEventStatus.Scheduled && !same) await guild.scheduledEvents.edit(event, wanted)
        return
      } catch (err) {
        if (!isDiscordError(err, RESTJSONErrorCodes.UnknownGuildScheduledEvent)) throw err
        // Deleted by hand on Discord: forget it, and recreate it below when events are on.
        repo.setRaidDiscordEvent(raidId, null)
      }
    }
    if (!upcoming || !link || !repo.getSettings().discordEvents) return
    const event = await guild.scheduledEvents.create(eventOptions(raid, link))
    repo.setRaidDiscordEvent(raidId, event.id)
  }

  /** Deletes the message and the scheduled event of a raid; already-deleted ones are fine. */
  removeAnnouncement(raid: Raid): Promise<void> {
    return this.queue.exclusive(raid.id, async () => {
      const client = this.ctx.client()
      if (!client) throw new HttpError(503, 'discord_offline', 'Le bot Discord n’est pas connecté, réessaie dans un instant')
      const { repo } = this.ctx
      const stillExists = repo.getRaid(raid.id) != null
      const errors: unknown[] = []
      if (raid.discordChannelId && raid.discordMessageId) {
        try {
          const channel = await guildTextChannel(client, raid.discordChannelId)
          await channel.messages.delete(raid.discordMessageId)
        } catch (err) {
          if (!isDiscordError(err, RESTJSONErrorCodes.UnknownMessage, RESTJSONErrorCodes.UnknownChannel)) errors.push(err)
        }
        if (stillExists && errors.length === 0) repo.setRaidDiscordMessage(raid.id, null, null)
      }
      if (raid.discordEventId) {
        const before = errors.length
        try {
          const guild = this.ctx.guild()
          if (guild) await guild.scheduledEvents.delete(raid.discordEventId)
        } catch (err) {
          if (!isDiscordError(err, RESTJSONErrorCodes.UnknownGuildScheduledEvent)) errors.push(err)
        }
        if (stillExists && errors.length === before) repo.setRaidDiscordEvent(raid.id, null)
      }
      this.forget(raid.id)
      if (errors.length > 0) {
        log.warn(`removal of raid ${raid.id}'s announcement failed: ${errors.map(describeError).join('; ')}`)
        throw toHttpError(errors[0])
      }
    })
  }

  // -------------------------------------------------------------------------
  // lifecycle

  /** Runs the pending renders now (before the client is destroyed). */
  flush(): Promise<void> {
    return this.queue.flush()
  }

  stop(): void {
    this.queue.stop()
  }
}
