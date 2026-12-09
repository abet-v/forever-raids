import {
  ChannelType,
  DiscordAPIError,
  GuildScheduledEventEntityType,
  GuildScheduledEventPrivacyLevel,
  GuildScheduledEventStatus,
  MessageFlags,
  RESTJSONErrorCodes,
  type Client,
  type Guild,
  type GuildScheduledEventCreateOptions,
} from 'discord.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../../src/server/config.ts'
import { openDb } from '../../src/server/db.ts'
import { Announcer, RENDER_THROTTLE_MS } from '../../src/server/discord/announcer.ts'
import type { BotContext } from '../../src/server/discord/context.ts'
import { Reminders } from '../../src/server/discord/reminders.ts'
import { NotFoundError } from '../../src/server/errors.ts'
import { createBus } from '../../src/server/events.ts'
import { Repo } from '../../src/server/repo.ts'
import type { LiveEvent, SignupStatus } from '../../src/shared/types.ts'

const HOUR = 60 * 60 * 1000
const ROLE_ID = '123456789012345678'

function apiError(code: number, status: number, method: string): DiscordAPIError {
  return new DiscordAPIError({ code, message: `error ${code}` }, code, status, method, 'https://discord.com/api/v10/test', {
    body: undefined,
    files: undefined,
  })
}

interface Payload {
  flags?: number
  content?: string
  components?: unknown[]
  allowedMentions?: unknown
}

interface FakeEvent {
  id: string
  name: string
  description: string | null
  scheduledStartTimestamp: number
  scheduledEndTimestamp: number | null
  entityMetadata: { location: string } | null
  status: GuildScheduledEventStatus
}

/** What Discord keeps of the options of a created or edited event. */
function eventFields(options: GuildScheduledEventCreateOptions): Omit<FakeEvent, 'id' | 'status'> {
  return {
    name: options.name,
    description: options.description ?? null,
    scheduledStartTimestamp: new Date(options.scheduledStartTime).getTime(),
    scheduledEndTimestamp: options.scheduledEndTime ? new Date(options.scheduledEndTime).getTime() : null,
    entityMetadata: options.entityMetadata?.location ? { location: options.entityMetadata.location } : null,
  }
}

/** The few discord.js objects the announcer and the reminders touch, recording every call. */
function fakeDiscord() {
  let nextId = 100
  const calls = {
    edits: [] as { channelId: string; messageId: string; payload: Payload }[],
    sends: [] as { channelId: string; id: string; payload: Payload }[],
    deletes: [] as string[],
    threads: [] as string[],
    eventsCreated: [] as GuildScheduledEventCreateOptions[],
    eventsEdited: [] as GuildScheduledEventCreateOptions[],
    eventsDeleted: [] as string[],
    /** GET of a scheduled event: syncEvent asks Discord each time. */
    eventFetches: 0,
  }
  const failures: { edit?: unknown; send?: unknown; delete?: unknown } = {}
  const hooks: { beforeSend?: () => void } = {}

  function textChannel(id: string, kind: 'channel' | 'thread') {
    return {
      id,
      name: kind === 'thread' ? 'fil' : 'raids',
      guildId: 'G1',
      type: kind === 'thread' ? ChannelType.PublicThread : ChannelType.GuildText,
      locked: false,
      isTextBased: () => true,
      isDMBased: () => false,
      isThread: () => kind === 'thread',
      isSendable: () => true,
      permissionsFor: () => ({ has: () => true }),
      messages: {
        edit: async (messageId: string, payload: Payload) => {
          if (failures.edit) throw failures.edit
          calls.edits.push({ channelId: id, messageId, payload })
        },
        delete: async (messageId: string) => {
          if (failures.delete) throw failures.delete
          calls.deletes.push(messageId)
        },
      },
      send: async (payload: Payload) => {
        hooks.beforeSend?.()
        if (failures.send) throw failures.send
        const messageId = String(nextId++)
        calls.sends.push({ channelId: id, id: messageId, payload })
        return {
          id: messageId,
          url: `https://discord.com/channels/G1/${id}/${messageId}`,
          startThread: async (options: { name: string }) => {
            calls.threads.push(options.name)
          },
          delete: async () => {
            calls.deletes.push(messageId)
          },
        }
      },
    }
  }

  const channels = new Map<string, ReturnType<typeof textChannel>>([['C1', textChannel('C1', 'channel')]])
  const events = new Map<string, FakeEvent>()
  const client = {
    channels: {
      cache: { get: (id: string) => channels.get(id) },
      fetch: async (id: string) => {
        const channel = channels.get(id)
        if (!channel) throw apiError(RESTJSONErrorCodes.UnknownChannel, 404, 'GET')
        return channel
      },
    },
  }
  const guild = {
    id: 'G1',
    client,
    roles: { cache: { has: (id: string) => id === ROLE_ID } },
    channels: { cache: { get: (id: string) => channels.get(id) } },
    members: { me: { id: 'BOT' }, fetchMe: async () => ({ id: 'BOT' }) },
    scheduledEvents: {
      create: async (options: GuildScheduledEventCreateOptions) => {
        calls.eventsCreated.push(options)
        const event: FakeEvent = { id: `E${nextId++}`, ...eventFields(options), status: GuildScheduledEventStatus.Scheduled }
        events.set(event.id, event)
        return event
      },
      fetch: async ({ guildScheduledEvent }: { guildScheduledEvent: string }) => {
        calls.eventFetches++
        const event = events.get(guildScheduledEvent)
        if (!event) throw apiError(RESTJSONErrorCodes.UnknownGuildScheduledEvent, 404, 'GET')
        return event
      },
      edit: async (event: FakeEvent, options: GuildScheduledEventCreateOptions) => {
        calls.eventsEdited.push(options)
        Object.assign(event, eventFields(options))
      },
      delete: async (id: string) => {
        if (!events.delete(id)) throw apiError(RESTJSONErrorCodes.UnknownGuildScheduledEvent, 404, 'DELETE')
        calls.eventsDeleted.push(id)
      },
    },
  }
  return {
    client: client as unknown as Client<true>,
    guild: guild as unknown as Guild,
    calls,
    failures,
    hooks,
    addThread: (id: string) => channels.set(id, textChannel(id, 'thread')),
  }
}

const stops: (() => void)[] = []

function setup(startsInMs = 48 * HOUR) {
  const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const bus = createBus()
  const events: LiveEvent[] = []
  bus.on((e) => events.push(e))
  const discord = fakeDiscord()
  const state = { online: true }
  const ctx: BotContext = {
    config: { ...loadConfig({}), publicUrl: 'https://raids.example.fr' },
    repo,
    bus,
    client: () => (state.online ? discord.client : null),
    guild: () => (state.online ? discord.guild : null),
    emojis: () => ({}),
    gear: () => null,
  }
  const announcer = new Announcer(ctx)
  // As in bot.ts: the announcer follows every change.
  const off = bus.on((e) => announcer.onEvent(e))
  stops.push(() => {
    off()
    announcer.stop()
  })
  const raid = repo.createRaid({ title: 'Onyxia', instance: 'ony', startsAt: new Date(Date.now() + startsInMs).toISOString() })
  const signUp = (name: string, status: SignupStatus, discordUserId: string | null = null) => {
    const c = repo.createCharacter({ name, class: 'WARRIOR', spec: 'prot', discordUserId })
    repo.upsertSignup({ raidId: raid.id, characterId: c.id, status, source: 'web' })
    return c
  }
  return { repo, bus, events, discord, state, ctx, announcer, raid, signUp }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('discord announcer: rendering', () => {
  it('edits the announcement once per burst and skips edits that change nothing', async () => {
    const { repo, bus, discord, raid, signUp } = setup()
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    const c = signUp('Varian', 'confirmed')
    bus.emit({ type: 'raid', raidId: raid.id })
    bus.emit({ type: 'character', characterId: c.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(discord.calls.edits).toHaveLength(1)
    const edit = discord.calls.edits[0]!
    expect(edit).toMatchObject({ channelId: 'C1', messageId: 'M1', payload: { allowedMentions: { parse: [] } } })
    // Edits keep the Components V2 flag the message already has: they never send flags or content.
    expect(edit.payload.flags).toBeUndefined()
    expect(edit.payload.content).toBeUndefined()
    expect(JSON.stringify(edit.payload.components)).toContain('Varian')

    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(discord.calls.edits).toHaveLength(1)

    signUp('Bolvar', 'late')
    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(discord.calls.edits).toHaveLength(2)
  })

  it('forgets an announcement deleted on Discord and tells the site', async () => {
    const { repo, bus, events, discord, raid } = setup()
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    discord.failures.edit = apiError(RESTJSONErrorCodes.UnknownMessage, 404, 'PATCH')
    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(repo.getRaid(raid.id)).toMatchObject({ discordChannelId: null, discordMessageId: null })
    expect(events.filter((e) => e.type === 'raid')).toHaveLength(2)
  })

  it('removes a deleted character from the announcements that showed it', async () => {
    const { repo, bus, discord, raid, signUp } = setup()
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    const c = signUp('Varian', 'confirmed')
    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(JSON.stringify(discord.calls.edits.at(-1)?.payload.components)).toContain('Varian')
    repo.deleteCharacter(c.id)
    bus.emit({ type: 'character', characterId: c.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(discord.calls.edits).toHaveLength(2)
    expect(JSON.stringify(discord.calls.edits.at(-1)?.payload.components)).not.toContain('Varian')
  })

  it('brings the scheduled event up to date when a render edits the message', async () => {
    const { repo, bus, discord, state, announcer, raid, signUp } = setup()
    repo.updateSettings({ discordChannelId: 'C1', discordEvents: true })
    await announcer.announce(raid.id)
    const eventId = repo.getRaid(raid.id)!.discordEventId!
    const fetches = discord.calls.eventFetches
    // A sign-up edits the message; the event is checked and left alone, it did not change.
    signUp('Varian', 'confirmed')
    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(discord.calls.edits).toHaveLength(1)
    expect(discord.calls.eventFetches).toBe(fetches + 1)
    expect(discord.calls.eventsEdited).toEqual([])
    // An unchanged message: the event is not even fetched.
    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    expect(discord.calls.edits).toHaveLength(1)
    expect(discord.calls.eventFetches).toBe(fetches + 1)

    // Moved, then cancelled while the bot was offline: the renders on reconnection catch up.
    const offline = async (patch: Parameters<Repo['updateRaid']>[1]) => {
      state.online = false
      repo.updateRaid(raid.id, patch)
      bus.emit({ type: 'raid', raidId: raid.id })
      await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
      state.online = true
      announcer.renderActive()
      await vi.advanceTimersByTimeAsync(0)
    }
    const startsAt = new Date(Date.parse(raid.startsAt) + HOUR).toISOString()
    await offline({ startsAt })
    expect(discord.calls.edits).toHaveLength(2)
    expect(discord.calls.eventsEdited).toHaveLength(1)
    expect(new Date(discord.calls.eventsEdited[0]!.scheduledStartTime).toISOString()).toBe(startsAt)
    await offline({ status: 'cancelled' })
    expect(discord.calls.edits).toHaveLength(3)
    expect(discord.calls.eventsDeleted).toEqual([eventId])
    expect(repo.getRaid(raid.id)?.discordEventId).toBeNull()
  })

  it('catches up the event after a change made offline that the message does not show', async () => {
    const { repo, bus, discord, state, announcer, raid } = setup()
    repo.updateSettings({ discordChannelId: 'C1', discordEvents: true })
    await announcer.announce(raid.id)
    state.online = false
    repo.updateRaid(raid.id, { durationMinutes: 240 })
    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    state.online = true
    announcer.renderActive()
    await vi.advanceTimersByTimeAsync(0)
    expect(discord.calls.eventsEdited).toHaveLength(1)
    const edited = discord.calls.eventsEdited[0]!
    expect(new Date(edited.scheduledEndTime!).getTime() - new Date(edited.scheduledStartTime).getTime()).toBe(240 * 60_000)
  })

  it('deletes the event of a raid cancelled offline whose message was deleted meanwhile', async () => {
    const { repo, bus, discord, state, announcer, raid } = setup()
    repo.updateSettings({ discordChannelId: 'C1', discordEvents: true })
    await announcer.announce(raid.id)
    const eventId = repo.getRaid(raid.id)!.discordEventId!
    state.online = false
    repo.updateRaid(raid.id, { status: 'cancelled' })
    bus.emit({ type: 'raid', raidId: raid.id })
    await vi.advanceTimersByTimeAsync(RENDER_THROTTLE_MS)
    discord.failures.edit = apiError(RESTJSONErrorCodes.UnknownMessage, 404, 'PATCH')
    state.online = true
    announcer.renderActive()
    await vi.advanceTimersByTimeAsync(0)
    expect(repo.getRaid(raid.id)).toMatchObject({ discordMessageId: null, discordEventId: null })
    expect(discord.calls.eventsDeleted).toEqual([eventId])
    expect(discord.calls.sends).toHaveLength(1)
  })

  it('closes the buttons 12 hours after the start', async () => {
    const { repo, discord, announcer, raid, ctx } = setup(HOUR)
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    announcer.renderActive()
    await vi.advanceTimersByTimeAsync(0)
    expect(JSON.stringify(discord.calls.edits.at(-1)?.payload.components)).toContain('"disabled":false')
    vi.setSystemTime(Date.now() + 14 * HOUR)
    await new Reminders(ctx, announcer).tick()
    await vi.advanceTimersByTimeAsync(0)
    expect(discord.calls.edits).toHaveLength(2)
    const last = JSON.stringify(discord.calls.edits.at(-1)?.payload.components)
    expect(last).not.toContain('"disabled":false')
    expect(last).toContain('Inscriptions closes')
  })
})

describe('discord announcer: posting and removal', () => {
  it('posts once, pings the role, opens the thread and mirrors the raid as an event', async () => {
    const { repo, discord, announcer, raid } = setup()
    repo.updateSettings({ discordChannelId: 'C1', announceRoleId: ROLE_ID, discordEvents: true })
    const { url } = await announcer.announce(raid.id)
    expect(discord.calls.sends).toHaveLength(1)
    const sent = discord.calls.sends[0]!
    expect(sent.payload.flags).toBe(MessageFlags.IsComponentsV2)
    expect(sent.payload.allowedMentions).toEqual({ roles: [ROLE_ID] })
    expect(JSON.stringify(sent.payload.components)).toContain(`<@&${ROLE_ID}>`)
    expect(discord.calls.threads).toEqual(['Raid · Onyxia'])
    expect(url).toBe(`https://discord.com/channels/G1/C1/${sent.id}`)

    const stored = repo.getRaid(raid.id)!
    expect(stored).toMatchObject({ discordChannelId: 'C1', discordMessageId: sent.id })
    const created = discord.calls.eventsCreated[0]!
    expect(stored.discordEventId).toMatch(/^E\d+$/)
    expect(created).toMatchObject({
      name: 'Onyxia',
      entityType: GuildScheduledEventEntityType.External,
      privacyLevel: GuildScheduledEventPrivacyLevel.GuildOnly,
      entityMetadata: { location: 'En jeu · WoW Forever' },
    })
    const start = new Date(created.scheduledStartTime).getTime()
    expect(new Date(created.scheduledEndTime!).getTime() - start).toBe(180 * 60_000)
    expect(created.description).toContain(url)

    // Announcing again edits the same message; an event that did not change is left alone.
    const again = await announcer.announce(raid.id)
    expect(again.url).toBe(url)
    expect(discord.calls.sends).toHaveLength(1)
    expect(discord.calls.edits).toHaveLength(1)
    expect(discord.calls.eventsEdited).toEqual([])

    // A new time moves the event; a cancellation deletes it.
    repo.updateRaid(raid.id, { startsAt: new Date(start + HOUR).toISOString() })
    await announcer.announce(raid.id)
    expect(discord.calls.eventsEdited).toHaveLength(1)
    repo.updateRaid(raid.id, { status: 'cancelled' })
    await announcer.announce(raid.id)
    expect(discord.calls.eventsDeleted).toEqual([stored.discordEventId])
    expect(repo.getRaid(raid.id)?.discordEventId).toBeNull()
    expect(JSON.stringify(discord.calls.edits.at(-1)?.payload.components)).toContain('~~Onyxia~~')
  })

  it('tells the officer what is missing', async () => {
    const { repo, discord, state, announcer, raid } = setup()
    await expect(announcer.announce(raid.id)).rejects.toMatchObject({ status: 409, code: 'no_channel' })
    state.online = false
    await expect(announcer.announce(raid.id)).rejects.toMatchObject({ status: 503, code: 'discord_offline' })
    state.online = true
    repo.updateSettings({ discordChannelId: 'gone' })
    await expect(announcer.announce(raid.id)).rejects.toMatchObject({ status: 409, code: 'bad_channel' })
    repo.updateSettings({ discordChannelId: 'C1' })
    discord.failures.send = apiError(RESTJSONErrorCodes.MissingPermissions, 403, 'POST')
    await expect(announcer.announce(raid.id)).rejects.toMatchObject({ status: 409, code: 'discord_forbidden' })
    expect(repo.getRaid(raid.id)?.discordMessageId).toBeNull()
  })

  it('posts a new message when the old one was deleted on Discord', async () => {
    const { repo, discord, announcer, raid } = setup()
    repo.updateSettings({ discordChannelId: 'C1' })
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    discord.failures.edit = apiError(RESTJSONErrorCodes.UnknownMessage, 404, 'PATCH')
    const { url } = await announcer.announce(raid.id)
    expect(discord.calls.sends).toHaveLength(1)
    expect(url).toBe(`https://discord.com/channels/G1/C1/${discord.calls.sends[0]!.id}`)
  })

  it('never posts again for a background update: only an officer’s announce posts and pings', async () => {
    const { repo, discord, announcer, raid } = setup()
    repo.updateSettings({ discordChannelId: 'C1', announceRoleId: ROLE_ID, discordEvents: true })
    await announcer.announce(raid.id)
    const eventId = repo.getRaid(raid.id)!.discordEventId!
    // The message is deleted by hand on Discord, then the raid is moved on the site.
    discord.failures.edit = apiError(RESTJSONErrorCodes.UnknownMessage, 404, 'PATCH')
    repo.updateRaid(raid.id, { startsAt: new Date(Date.parse(raid.startsAt) + HOUR).toISOString() })
    await expect(announcer.announce(raid.id, { repost: false })).resolves.toEqual({ url: null })
    expect(discord.calls.sends).toHaveLength(1)
    expect(repo.getRaid(raid.id)).toMatchObject({ discordMessageId: null, discordEventId: eventId })
    // The event follows the raid, without the link to the deleted message.
    expect(discord.calls.eventsEdited).toHaveLength(1)
    expect(discord.calls.eventsEdited[0]!.description).not.toContain('Inscriptions')
    // No message at all now: still no post.
    await expect(announcer.announce(raid.id, { repost: false })).resolves.toEqual({ url: null })
    expect(discord.calls.sends).toHaveLength(1)

    const { url } = await announcer.announce(raid.id)
    expect(discord.calls.sends).toHaveLength(2)
    const sent = discord.calls.sends[1]!
    expect(sent.payload.allowedMentions).toEqual({ roles: [ROLE_ID] })
    expect(url).toBe(`https://discord.com/channels/G1/C1/${sent.id}`)
  })

  it('creates no event for a raid whose announcement is gone', async () => {
    const { repo, discord, announcer, raid } = setup()
    repo.updateSettings({ discordChannelId: 'C1', discordEvents: true })
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    discord.failures.edit = apiError(RESTJSONErrorCodes.UnknownMessage, 404, 'PATCH')
    await expect(announcer.announce(raid.id, { repost: false })).resolves.toEqual({ url: null })
    expect(discord.calls.sends).toEqual([])
    expect(discord.calls.eventsCreated).toEqual([])
    expect(repo.getRaid(raid.id)?.discordEventId).toBeNull()
  })

  it('deletes the message of a raid deleted while it was being posted', async () => {
    const { repo, discord, announcer, raid } = setup()
    repo.updateSettings({ discordChannelId: 'C1' })
    discord.hooks.beforeSend = () => repo.deleteRaid(raid.id)
    await expect(announcer.announce(raid.id)).rejects.toBeInstanceOf(NotFoundError)
    expect(discord.calls.deletes).toEqual([discord.calls.sends[0]!.id])
    expect(discord.calls.threads).toEqual([])
  })

  it('removes the message and the event, those already gone included', async () => {
    const { repo, discord, announcer, raid } = setup()
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    repo.setRaidDiscordEvent(raid.id, 'E-gone')
    discord.failures.delete = apiError(RESTJSONErrorCodes.UnknownMessage, 404, 'DELETE')
    await expect(announcer.removeAnnouncement(repo.deleteRaid(raid.id))).resolves.toBeUndefined()

    const other = setup()
    other.repo.setRaidDiscordMessage(other.raid.id, 'C1', 'M2')
    other.discord.failures.delete = apiError(RESTJSONErrorCodes.MissingAccess, 403, 'DELETE')
    await expect(other.announcer.removeAnnouncement(other.repo.requireRaid(other.raid.id))).rejects.toMatchObject({
      code: 'discord_forbidden',
    })
    // Still on Discord: the site keeps the link.
    expect(other.repo.getRaid(other.raid.id)?.discordMessageId).toBe('M2')
  })
})

describe('discord reminders', () => {
  it('posts in the raid thread, mentioning confirmed and late players, once', async () => {
    const { repo, discord, ctx, announcer, raid, signUp } = setup(20 * 60_000)
    repo.updateSettings({ reminderMinutes: 30 })
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    discord.addThread('M1')
    signUp('Alpha', 'confirmed', '101')
    signUp('Beta', 'late', '102')
    signUp('Gamma', 'tentative', '103')
    const reminders = new Reminders(ctx, announcer)
    await reminders.tick()
    expect(discord.calls.sends).toHaveLength(1)
    const sent = discord.calls.sends[0]!
    expect(sent.channelId).toBe('M1')
    expect(sent.payload.content).toMatch(/^Le raid \*\*Onyxia\*\* commence <t:\d+:R> !\n<@10[12]> <@10[12]>$/)
    expect(sent.payload.allowedMentions).toEqual({ users: expect.arrayContaining(['101', '102']) })
    await reminders.tick()
    expect(discord.calls.sends).toHaveLength(1)
  })

  it('falls back to the channel, retries network failures and gives up on refusals', async () => {
    const { repo, discord, ctx, announcer, raid } = setup(20 * 60_000)
    repo.updateSettings({ reminderMinutes: 30 })
    repo.setRaidDiscordMessage(raid.id, 'C1', 'M1')
    const reminders = new Reminders(ctx, announcer)
    discord.failures.send = new Error('socket hang up')
    await reminders.tick()
    expect(repo.raidsNeedingReminder(30)).toHaveLength(1)
    discord.failures.send = undefined
    await reminders.tick()
    expect(discord.calls.sends.map((s) => s.channelId)).toEqual(['C1'])
    expect(repo.raidsNeedingReminder(30)).toEqual([])

    const refused = setup(20 * 60_000)
    refused.repo.updateSettings({ reminderMinutes: 30 })
    refused.repo.setRaidDiscordMessage(refused.raid.id, 'C1', 'M1')
    refused.discord.failures.send = apiError(RESTJSONErrorCodes.MissingPermissions, 403, 'POST')
    await new Reminders(refused.ctx, refused.announcer).tick()
    expect(refused.repo.raidsNeedingReminder(30)).toEqual([])
  })
})
