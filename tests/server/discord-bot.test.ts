import { EventEmitter } from 'node:events'
import { Client, Collection, Events, Status } from 'discord.js'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../../src/server/config.ts'
import { openDb } from '../../src/server/db.ts'
import { DiscordBot, LEFT_GUILD_SETTING } from '../../src/server/discord/bot.ts'
import { inviteUrl } from '../../src/server/discord/client.ts'
import { COMMANDS, COMMANDS_HASH_SETTING, OPTIONS, SUBCOMMANDS } from '../../src/server/discord/commands.ts'
import { CLASS_EMOJI_NAMES } from '../../src/server/discord/emojis.ts'
import { createBus } from '../../src/server/events.ts'
import { Repo } from '../../src/server/repo.ts'
import type { GearService } from '../../src/server/services.ts'
import type { LiveEvent } from '../../src/shared/types.ts'

type Login = (client: FakeClient) => Promise<string>

/** A Discord server the bot is in: what adopting it (slash commands) and leaving it need. */
class FakeGuild {
  readonly id: string
  readonly name: string
  readonly client: FakeClient
  readonly channels = { cache: new Collection<string, never>() }
  /** Registrations of the slash commands in this server (bulk overwrites). */
  commandSets = 0
  readonly commands = {
    set: async (commands: unknown[]) => {
      this.commandSets++
      return commands
    },
  }
  left = false

  constructor(id: string, client: FakeClient) {
    this.id = id
    this.name = `Serveur ${id}`
    this.client = client
  }

  async leave(): Promise<FakeGuild> {
    this.left = true
    this.client.removeGuild(this.id)
    return this
  }
}

/** Just enough of a discord.js Client for the connection logic: login, events, shards, servers, destroy. */
class FakeClient extends EventEmitter {
  readonly rest = new EventEmitter()
  readonly ws = { shards: new Collection<number, { status: Status }>([[0, { status: Status.Ready }]]) }
  readonly user = { id: '7', tag: 'Raids#0001' }
  readonly guilds = { cache: new Collection<string, FakeGuild>() }
  application: { id: string; emojis?: { fetch: () => Promise<{ id: string; name: string }[]> } } | null = null
  ready = false
  destroyed = false
  private readonly doLogin: Login

  constructor(login: Login) {
    super()
    this.doLogin = login
  }

  /** Invited to a server once connected: discord.js caches it, then emits GuildCreate. */
  addGuild(id: string): FakeGuild {
    const guild = new FakeGuild(id, this)
    this.guilds.cache.set(id, guild)
    this.emit(Events.GuildCreate, guild)
    return guild
  }

  /** Kicked from a server, or left it: discord.js drops it from the cache, then emits GuildDelete. */
  removeGuild(id: string): void {
    const guild = this.guilds.cache.get(id)
    if (!guild) return
    this.guilds.cache.delete(id)
    this.emit(Events.GuildDelete, guild)
  }

  isReady(): boolean {
    return this.ready && !this.destroyed
  }

  login(): Promise<string> {
    return this.doLogin(this)
  }

  async destroy(): Promise<void> {
    this.destroyed = true
  }
}

const succeed: Login = async (client) => {
  client.application = { id: '42' }
  client.ready = true
  return 'token'
}
/** Connects as a bot already in these servers, then emits ClientReady like discord.js. */
const readyIn =
  (...guildIds: string[]): Login =>
  async (client) => {
    const emojis = Object.values(CLASS_EMOJI_NAMES).map((name, i) => ({ id: String(i + 1), name }))
    client.application = { id: '42', emojis: { fetch: async () => emojis } }
    for (const id of guildIds) client.guilds.cache.set(id, new FakeGuild(id, client))
    client.ready = true
    client.emit(Events.ClientReady, client)
    return 'token'
  }
const networkDown: Login = () => Promise.reject(Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' }))

/** A genuine TokenInvalid error: discord.js refuses an empty token before any network call. */
async function tokenInvalidError(): Promise<unknown> {
  const client = new Client({ intents: [] })
  try {
    await client.login('')
    return new Error('login unexpectedly accepted an empty token')
  } catch (err) {
    return err
  } finally {
    await client.destroy()
  }
}
const badToken: Login = async () => {
  throw await tokenInvalidError()
}

let bots: DiscordBot[] = []

function setup(logins: Login[], opts: { pinnedGuildId?: string; repo?: Repo; gear?: GearService } = {}) {
  const clients: FakeClient[] = []
  const repo = opts.repo ?? new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const bus = createBus()
  const events: LiveEvent[] = []
  bus.on((e) => events.push(e))
  const bot = new DiscordBot({
    config: { ...loadConfig({}), discordGuildId: opts.pinnedGuildId ?? null },
    repo,
    bus,
    token: 'token',
    gear: opts.gear ?? null,
    createClient: () => {
      const client = new FakeClient(logins[clients.length] ?? networkDown)
      clients.push(client)
      return client as unknown as Client
    },
  })
  bots.push(bot)
  return { bot, clients, events, repo }
}

beforeEach(() => {
  vi.useFakeTimers()
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(async () => {
  for (const bot of bots) await bot.shutdown()
  bots = []
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('discord bot connection', () => {
  it('retries with a fresh client while Discord is unreachable, and stops on a refused token', async () => {
    const { bot, clients } = setup([networkDown, networkDown, badToken])
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(clients).toHaveLength(1)
    expect(bot.status()).toMatchObject({ enabled: true, ready: false, inviteUrl: null })
    await vi.advanceTimersByTimeAsync(14_999)
    expect(clients).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(clients).toHaveLength(2)
    // The delay doubles.
    await vi.advanceTimersByTimeAsync(29_999)
    expect(clients).toHaveLength(2)
    await vi.advanceTimersByTimeAsync(1)
    expect(clients).toHaveLength(3)
    await vi.advanceTimersByTimeAsync(60 * 60_000)
    expect(clients).toHaveLength(3)
    expect(console.error).toHaveBeenCalledWith(expect.stringMatching(/^\[discord\] Discord refuses DISCORD_TOKEN/))
  })

  it('reports the gateway as down while a shard reconnects', async () => {
    const { bot, clients } = setup([succeed])
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(bot.status()).toMatchObject({ ready: true, inviteUrl: inviteUrl('42') })
    clients[0]!.ws.shards.get(0)!.status = Status.Resuming
    expect(bot.status().ready).toBe(false)
    clients[0]!.ws.shards.get(0)!.status = Status.Ready
    expect(bot.status().ready).toBe(true)
  })

  it('starts over when the gateway closes for good', async () => {
    const { bot, clients, events } = setup([succeed, succeed])
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    const first = clients[0]!
    // discord.js emits shardDisconnect only for codes it will not recover from (4004: token reset).
    first.emit(Events.ShardDisconnect, { code: 4004 }, 0)
    expect(first.destroyed).toBe(true)
    expect(bot.status().ready).toBe(false)
    // The settings page hears that the bot went offline.
    expect(events).toContainEqual({ type: 'settings' })
    await vi.advanceTimersByTimeAsync(15_000)
    expect(clients).toHaveLength(2)
    expect(bot.status().ready).toBe(true)
  })

  it('stays down after shutdown', async () => {
    const { bot, clients } = setup([networkDown, succeed])
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    await bot.shutdown()
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(clients).toHaveLength(1)

    const other = setup([succeed])
    other.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    await other.bot.shutdown()
    expect(other.clients[0]!.destroyed).toBe(true)
    other.clients[0]!.emit(Events.ShardDisconnect, { code: 4004 }, 0)
    await vi.advanceTimersByTimeAsync(10 * 60_000)
    expect(other.clients).toHaveLength(1)
  })
})

describe('discord bot server', () => {
  /** The server served right now (its name, as the settings page shows it) and the id stored. */
  const served = (bot: DiscordBot, repo: Repo) => ({ now: bot.status().guildName, stored: repo.getSettings().discordGuildId })

  it('takes the first server only at the very first start, and never switches on its own', async () => {
    const { bot, clients, repo } = setup([readyIn('A', 'B')])
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo)).toEqual({ now: 'Serveur A', stored: 'A' })
    const client = clients[0]!
    // Invited elsewhere while serving: ignored.
    client.addGuild('C')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo).now).toBe('Serveur A')
    // Removed from its server: it serves none, not B or C that it is still in.
    client.removeGuild('A')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo)).toEqual({ now: null, stored: null })
    // The next invitation is adopted.
    client.addGuild('D')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo)).toEqual({ now: 'Serveur D', stored: 'D' })
  })

  it('does not take another server at a restart after losing its own', async () => {
    const first = setup([readyIn('A', 'B')])
    first.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    first.clients[0]!.removeGuild('A')
    await first.bot.shutdown()
    expect(first.repo.getSetting(LEFT_GUILD_SETTING)).toBe('A')

    const restart = setup([readyIn('B')], { repo: first.repo })
    restart.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(served(restart.bot, restart.repo)).toEqual({ now: null, stored: null })
    restart.clients[0]!.addGuild('C')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(restart.bot, restart.repo)).toEqual({ now: 'Serveur C', stored: 'C' })

    // Same when the server was lost while the bot was offline: the stored one is not replaced.
    const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
    repo.updateSettings({ discordGuildId: 'A' })
    const offline = setup([readyIn('B')], { repo })
    offline.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(served(offline.bot, repo)).toEqual({ now: null, stored: 'A' })
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('the bot is not in the Discord server A'))

    // Invited back to the server it lost while it was offline: served again.
    const back = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
    back.setSetting(LEFT_GUILD_SETTING, 'A')
    const again = setup([readyIn('B', 'A')], { repo: back })
    again.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(served(again.bot, back)).toEqual({ now: 'Serveur A', stored: 'A' })
  })

  it('serves only the pinned server and leaves any other it is invited to', async () => {
    const { bot, clients, repo } = setup([readyIn('A', 'P')], { pinnedGuildId: 'P' })
    repo.updateSettings({ discordGuildId: 'A' })
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo)).toEqual({ now: 'Serveur P', stored: 'P' })
    const client = clients[0]!
    const stranger = client.addGuild('X')
    await vi.advanceTimersByTimeAsync(0)
    expect(stranger.left).toBe(true)
    expect(client.guilds.cache.has('X')).toBe(false)
    expect(served(bot, repo).now).toBe('Serveur P')
    // Removed from the pinned server: A, still there, is not adopted.
    client.removeGuild('P')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo)).toEqual({ now: null, stored: null })
    client.addGuild('P')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo)).toEqual({ now: 'Serveur P', stored: 'P' })
  })

  it('serves nothing when the pinned server is not among its servers, and leaves none at start', async () => {
    const { bot, clients, repo } = setup([readyIn('A')], { pinnedGuildId: 'P' })
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(served(bot, repo)).toEqual({ now: null, stored: null })
    // A wrong DISCORD_GUILD_ID must not make the bot leave the real server on boot.
    expect(clients[0]!.guilds.cache.get('A')?.left).toBe(false)
  })

  it('registers its commands again when invited back to the server it was removed from', async () => {
    // Same commands, same server: only the removal tells that they may be gone.
    const online = setup([readyIn('A')])
    online.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    const client = online.clients[0]!
    expect(client.guilds.cache.get('A')?.commandSets).toBe(1)
    client.removeGuild('A')
    const back = client.addGuild('A')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(online.bot, online.repo)).toEqual({ now: 'Serveur A', stored: 'A' })
    expect(back.commandSets).toBe(1)
    await online.bot.shutdown()

    // Removed while the site was down: the restart finds the bot out of its server.
    const restart = setup([readyIn('B')], { repo: online.repo })
    restart.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(served(restart.bot, restart.repo)).toEqual({ now: null, stored: 'A' })
    const again = restart.clients[0]!.addGuild('A')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(restart.bot, restart.repo)).toEqual({ now: 'Serveur A', stored: 'A' })
    expect(again.commandSets).toBe(1)

    // Removed while the gateway was lost for good: the next client no longer sees the server.
    const lost = setup([readyIn('A'), readyIn('B')])
    lost.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    lost.clients[0]!.emit(Events.ShardDisconnect, { code: 4004 }, 0)
    await vi.advanceTimersByTimeAsync(15_000)
    expect(lost.clients).toHaveLength(2)
    expect(served(lost.bot, lost.repo)).toEqual({ now: null, stored: 'A' })
    const returned = lost.clients[1]!.addGuild('A')
    await vi.advanceTimersByTimeAsync(0)
    expect(served(lost.bot, lost.repo)).toEqual({ now: 'Serveur A', stored: 'A' })
    expect(returned.commandSets).toBe(1)
  })
})

describe('discord bot armory', () => {
  it('registers the commands again once their shape changed', async () => {
    const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
    // Hash of the commands registered by a previous version (before /perso créer used the armory).
    repo.setSetting(COMMANDS_HASH_SETTING, 'hash of the previous commands')
    const first = setup([readyIn('A')], { repo })
    first.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(first.clients[0]!.guilds.cache.get('A')?.commandSets).toBe(1)
    await first.bot.shutdown()
    const restart = setup([readyIn('A')], { repo })
    restart.bot.start()
    await vi.advanceTimersByTimeAsync(0)
    expect(restart.clients[0]!.guilds.cache.get('A')?.commandSets).toBe(0)
  })

  it('hands the gear module to the interactions: suggestions, lookup and the gear fetch of a new character', async () => {
    const searches: string[] = []
    const refreshed: number[] = []
    const gear: GearService = {
      armoryEnabled: true,
      armorySource: 'raiderio',
      fetchFromArmory: () => Promise.reject(new Error('unused')),
      parseImport: () => Promise.reject(new Error('unused')),
      directory: {
        enabled: true,
        search: async (query) => {
          searches.push(query)
          return [
            { name: 'Ysolde', surname: 'Brisetempête', class: 'MAGE', level: 30, inGuild: false, characterId: null, archived: false, source: 'raiderio' },
          ]
        },
        lookup: async (name, surname) => ({
          status: 'found',
          character: {
            name,
            surname,
            class: 'MAGE',
            level: 30,
            race: 'Humaine',
            faction: 'Alliance',
            guild: null,
            inGuild: false,
            detectedSpec: null,
            avatarUrl: null,
            characterId: null,
            source: 'raiderio',
            problem: null,
            problemMessage: null,
          },
        }),
        resolveGuild: async () => null,
      },
      refreshSoon: (characterId) => {
        refreshed.push(characterId)
      },
      shutdown: () => {},
    }
    const { bot, clients, repo } = setup([readyIn('A')], { gear })
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    const user = { id: '111111111111111111', globalName: 'Vince', username: 'vince' }
    const kinds = { isButton: () => false, isStringSelectMenu: () => false, isMessageComponent: () => false, isModalSubmit: () => false }

    const answers: { choices?: unknown; edited?: { content?: string } } = {}
    const autocomplete = {
      ...kinds,
      commandName: COMMANDS.perso,
      guildId: 'A',
      user,
      responded: false,
      options: { getFocused: () => ({ name: OPTIONS.name, value: 'ysol' }), getSubcommand: () => SUBCOMMANDS.create, getString: () => null },
      isChatInputCommand: () => false,
      isAutocomplete: () => true,
      isCommand: () => false,
      isRepliable: () => false,
      respond: async (choices: unknown) => {
        answers.choices = choices
      },
    }
    clients[0]!.emit(Events.InteractionCreate, autocomplete)
    await vi.advanceTimersByTimeAsync(0)
    expect(searches).toEqual(['ysol'])
    expect(answers.choices).toEqual([{ name: 'Ysolde Brisetempête · Mage · niv. 30', value: 'Ysolde Brisetempête' }])

    const command = {
      ...kinds,
      commandName: COMMANDS.perso,
      guildId: 'A',
      user,
      member: null,
      deferred: false,
      replied: false,
      options: {
        getSubcommand: () => SUBCOMMANDS.create,
        getString: (name: string) => (name === OPTIONS.name ? 'Ysolde Brisetempête' : null),
      },
      isChatInputCommand: () => true,
      isAutocomplete: () => false,
      isCommand: () => true,
      isRepliable: () => true,
      deferReply: async () => {
        command.deferred = true
      },
      editReply: async (options: { content?: string }) => {
        answers.edited = options
        command.replied = true
      },
    }
    clients[0]!.emit(Events.InteractionCreate, command)
    await vi.advanceTimersByTimeAsync(0)
    const created = repo.findCharacterByName('Ysolde', 'Brisetempête')
    expect(created).toMatchObject({ class: 'MAGE', spec: 'frost', discordUserId: user.id, discordName: 'Vince' })
    expect(answers.edited?.content).toContain('Perso créé et lié à ton compte : **Ysolde Brisetempête** (Mage Givre).')
    expect(refreshed).toEqual([created!.id])
  })
})

describe('discord bot announcements', () => {
  it('hands the repost option of a background update to the announcer', async () => {
    const { bot, repo } = setup([readyIn('A')])
    bot.start()
    await vi.advanceTimersByTimeAsync(0)
    const raid = repo.createRaid({ title: 'Onyxia', instance: 'ony', startsAt: new Date(Date.now() + 86_400_000).toISOString() })
    // No message to edit: a background update stops there...
    await expect(bot.announce(raid.id, { repost: false })).resolves.toEqual({ url: null })
    // ...while an officer's announce posts one (here it cannot: no channel is chosen yet).
    await expect(bot.announce(raid.id)).rejects.toMatchObject({ status: 409, code: 'no_channel' })
  })
})
