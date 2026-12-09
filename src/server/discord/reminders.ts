// Reminder before each announced raid, as a NEW message (edits do not notify anyone) in the
// raid's thread, or in the announcement channel when there is no thread. Confirmed and late
// players are mentioned. The same 60-second tick closes the buttons of raids started 12 h ago.

import { DiscordAPIError, RESTJSONErrorCodes, type Client, type SendableChannels } from 'discord.js'
import { PRESENT_STATUSES, type Raid, type Signup } from '../../shared/types.ts'
import type { Announcer } from './announcer.ts'
import { describeError, isDiscordError } from './api-errors.ts'
import { log, type BotContext } from './context.ts'
import { discordTime, inlineText } from './format.ts'
import { CONTENT_MAX } from './replies.ts'

export const REMINDER_INTERVAL_MS = 60_000
/** Discord accepts at most 100 ids in allowed_mentions.users. */
export const MAX_REMINDER_MENTIONS = 100

/** Discord accounts of the confirmed and late players, each once. */
export function reminderRecipients(signups: readonly Signup[]): string[] {
  const ids = new Set<string>()
  for (const s of signups) {
    const id = s.character.discordUserId
    if (id && /^\d{1,25}$/.test(id) && PRESENT_STATUSES.includes(s.status)) ids.add(id)
  }
  return [...ids]
}

/** "Le raid **X** commence <t:…:R> !" followed by the mentions that fit in one message. */
export function buildReminder(raid: Pick<Raid, 'title' | 'startsAt'>, signups: readonly Signup[]): { content: string; userIds: string[] } {
  let content = `Le raid **${inlineText(raid.title, 120)}** commence ${discordTime(raid.startsAt, 'R')} !`
  const userIds: string[] = []
  for (const id of reminderRecipients(signups)) {
    if (userIds.length >= MAX_REMINDER_MENTIONS) break
    const next = `${content}${userIds.length === 0 ? '\n' : ' '}<@${id}>`
    if (next.length > CONTENT_MAX) break
    content = next
    userIds.push(id)
  }
  return { content, userIds }
}

export class Reminders {
  private readonly ctx: BotContext
  private readonly announcer: Announcer
  private timer: ReturnType<typeof setInterval> | null = null
  private running = false

  constructor(ctx: BotContext, announcer: Announcer) {
    this.ctx = ctx
    this.announcer = announcer
  }

  start(intervalMs = REMINDER_INTERVAL_MS): void {
    if (this.timer) return
    this.timer = setInterval(() => void this.tick(), intervalMs)
    this.timer.unref()
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer)
    this.timer = null
  }

  async tick(now = new Date()): Promise<void> {
    if (this.running) return
    this.running = true
    try {
      this.announcer.sweep(now.getTime())
      const client = this.ctx.client()
      if (!client) return
      const { repo } = this.ctx
      for (const raid of repo.raidsNeedingReminder(repo.getSettings().reminderMinutes, now)) await this.remind(client, raid)
    } catch (err) {
      log.error(`reminder tick failed: ${describeError(err)}`)
    } finally {
      this.running = false
    }
  }

  private async remind(client: Client<true>, raid: Raid): Promise<void> {
    const { repo } = this.ctx
    const detail = repo.getRaidDetail(raid.id)
    if (!detail) return
    const { content, userIds } = buildReminder(detail, detail.signups)
    const payload = { content, allowedMentions: { users: userIds } }
    let lastError: unknown = null
    try {
      for await (const target of this.targets(client, detail)) {
        try {
          await target.send(payload)
          repo.markReminderSent(raid.id)
          log.info(`reminder sent for raid ${raid.id} (${userIds.length} mentions)`)
          return
        } catch (err) {
          lastError = err
        }
      }
    } catch (err) {
      lastError = err
    }
    if (lastError instanceof DiscordAPIError || lastError == null) {
      // Refused by Discord (permissions, deleted channel): retrying every minute would not help.
      repo.markReminderSent(raid.id)
      log.warn(`reminder of raid ${raid.id} not sent: ${lastError ? describeError(lastError) : 'no channel to post in'}`)
    } else {
      log.warn(`reminder of raid ${raid.id} failed, next try in a minute: ${describeError(lastError)}`)
    }
  }

  /** The raid's thread (its id is the announcement's id), then the announcement channel. */
  private async *targets(client: Client<true>, raid: Raid): AsyncGenerator<SendableChannels> {
    if (raid.discordMessageId) {
      try {
        const thread = await client.channels.fetch(raid.discordMessageId)
        if (thread?.isThread() && !thread.locked && thread.isSendable()) yield thread
      } catch (err) {
        if (!isDiscordError(err, RESTJSONErrorCodes.UnknownChannel, RESTJSONErrorCodes.MissingAccess)) throw err
      }
    }
    if (raid.discordChannelId) {
      const channel = await client.channels.fetch(raid.discordChannelId)
      if (channel?.isSendable()) yield channel
    }
  }
}
