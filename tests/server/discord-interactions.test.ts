import {
  ComponentType,
  MessageFlags,
  type APIModalInteractionResponseCallbackData,
  type ApplicationCommandOptionChoiceData,
  type Guild,
  type Interaction,
} from 'discord.js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { loadConfig } from '../../src/server/config.ts'
import { openDb } from '../../src/server/db.ts'
import { Announcer } from '../../src/server/discord/announcer.ts'
import { AUTOCOMPLETE_BUDGET_MS, LOOKUP_TIMEOUT_MS } from '../../src/server/discord/armory.ts'
import { COMMANDS, OPTIONS, SUBCOMMANDS } from '../../src/server/discord/commands.ts'
import type { BotContext } from '../../src/server/discord/context.ts'
import { decodeCustomId, encodeCustomId, type CustomId } from '../../src/server/discord/ids.ts'
import { createInteractionHandler, OTHER_SERVER_MESSAGE } from '../../src/server/discord/interactions.ts'
import { MODAL_FIELDS } from '../../src/server/discord/modals.ts'
import { createBus } from '../../src/server/events.ts'
import { Repo } from '../../src/server/repo.ts'
import type { ArmoryDirectory, GearService } from '../../src/server/services.ts'
import type { ArmoryCharacter, ArmoryLookup, ArmorySuggestion, GearSnapshot, LiveEvent } from '../../src/shared/types.ts'

const USER = { id: '111111111111111111', globalName: 'Vince', username: 'vince' }
/** The Discord server the bot serves in these tests; interactions come from it unless told otherwise. */
const GUILD_ID = '700000000000000001'

interface Reply {
  content?: string
  flags?: number
  components?: { components: { custom_id: string; label?: string; options?: { value: string }[] }[] }[]
}

/** Calls in the order they happened: "defer" (deferReply), "lookup" and "search" (armory). */
type Timeline = string[]

/** Message id of the test raid's announcement (see setup). */
const ANNOUNCEMENT_ID = '900000000000000001'

/** Just enough of a discord.js interaction for the router: type guards, ids and the answer methods. */
function fakeInteraction(
  kind: 'button' | 'select' | 'modal',
  id: CustomId,
  extra: {
    values?: string[]
    fields?: Record<string, string | string[]>
    messageId?: string
    guildId?: string | null
    timeline?: Timeline
  } = {},
) {
  const answers: { reply?: Reply; modal?: APIModalInteractionResponseCallbackData; update?: Reply; deferred?: unknown; edited?: Reply } = {}
  const fields = extra.fields ?? {}
  const interaction = {
    customId: encodeCustomId(id),
    guildId: extra.guildId === undefined ? GUILD_ID : extra.guildId,
    // The message the component was clicked on: the announcement, unless told otherwise.
    message: { id: extra.messageId ?? ANNOUNCEMENT_ID },
    user: USER,
    member: { displayName: 'Vince le Tank' },
    deferred: false,
    replied: false,
    values: extra.values ?? [],
    fields: {
      getTextInputValue: (name: string) => {
        const v = fields[name]
        if (typeof v !== 'string') throw new Error(`no field ${name}`)
        return v
      },
      getStringSelectValues: (name: string) => {
        const v = fields[name]
        if (!Array.isArray(v)) throw new Error(`no select ${name}`)
        return v
      },
    },
    isChatInputCommand: () => false,
    isAutocomplete: () => false,
    isCommand: () => false,
    isButton: () => kind === 'button',
    isStringSelectMenu: () => kind === 'select',
    isMessageComponent: () => kind !== 'modal',
    isModalSubmit: () => kind === 'modal',
    isRepliable: () => true,
    reply: async (options: Reply) => {
      answers.reply = options
      interaction.replied = true
    },
    followUp: async (options: Reply) => {
      answers.reply = options
    },
    deferReply: async (options: unknown) => {
      extra.timeline?.push('defer')
      answers.deferred = options
      interaction.deferred = true
    },
    editReply: async (options: Reply) => {
      answers.edited = options
      interaction.replied = true
    },
    showModal: async (modal: APIModalInteractionResponseCallbackData) => {
      answers.modal = modal
      interaction.replied = true
    },
    update: async (options: Reply) => {
      answers.update = options
      interaction.replied = true
    },
  }
  return { interaction: interaction as unknown as Interaction, answers }
}

function setup(opts: { gear?: GearService | null } = {}) {
  const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const bus = createBus()
  const events: LiveEvent[] = []
  bus.on((e) => events.push(e))
  /** The served server; null when the bot serves none. */
  const served: { guild: Guild | null } = { guild: { id: GUILD_ID } as unknown as Guild }
  const ctx: BotContext = {
    config: { ...loadConfig({}), publicUrl: 'https://raids.example.fr' },
    repo,
    bus,
    client: () => null,
    guild: () => served.guild,
    emojis: () => ({}),
    gear: () => opts.gear ?? null,
  }
  const announcer = new Announcer(ctx)
  const handle = createInteractionHandler({ ctx, announcer })
  const raid = repo.createRaid({ title: 'Onyxia', instance: 'ony', startsAt: new Date(Date.now() + 86_400_000).toISOString() })
  repo.setRaidDiscordMessage(raid.id, '800000000000000001', ANNOUNCEMENT_ID)
  stops.push(() => announcer.stop())
  return { repo, raid, handle, events, announcer, served }
}

/** A slash command with string options, answered through reply, or deferReply then editReply. */
function fakeCommand(
  commandName: string,
  subcommand: string,
  strings: Record<string, string>,
  guildId: string | null = GUILD_ID,
  timeline?: Timeline,
) {
  const answers: { deferred?: unknown; edited?: Reply; reply?: Reply } = {}
  const interaction = {
    commandName,
    guildId,
    user: USER,
    member: { displayName: 'Vince le Tank' },
    deferred: false,
    replied: false,
    options: {
      getSubcommand: () => subcommand,
      getString: (name: string) => strings[name] ?? null,
    },
    isChatInputCommand: () => true,
    isAutocomplete: () => false,
    isCommand: () => true,
    isButton: () => false,
    isStringSelectMenu: () => false,
    isMessageComponent: () => false,
    isModalSubmit: () => false,
    isRepliable: () => true,
    deferReply: async (options: unknown) => {
      timeline?.push('defer')
      answers.deferred = options
      interaction.deferred = true
    },
    editReply: async (options: Reply) => {
      answers.edited = options
      interaction.replied = true
    },
    reply: async (options: Reply) => {
      answers.reply = options
      interaction.replied = true
    },
    followUp: async (options: Reply) => {
      answers.reply = options
    },
  }
  return { interaction: interaction as unknown as Interaction, answers }
}

/** Autocompletion of a slash command option, answered with respond(); strings are the other options typed. */
function fakeAutocomplete(
  commandName: string,
  subcommand: string,
  focused: { name: string; value: string },
  guildId: string | null = GUILD_ID,
  strings: Record<string, string> = {},
) {
  const answers: { choices?: ApplicationCommandOptionChoiceData[] } = {}
  const interaction = {
    commandName,
    guildId,
    user: USER,
    responded: false,
    options: {
      getFocused: () => focused,
      getSubcommand: () => subcommand,
      getString: (name: string) => strings[name] ?? null,
    },
    isChatInputCommand: () => false,
    isAutocomplete: () => true,
    isCommand: () => false,
    isButton: () => false,
    isStringSelectMenu: () => false,
    isMessageComponent: () => false,
    isModalSubmit: () => false,
    isRepliable: () => false,
    respond: async (choices: ApplicationCommandOptionChoiceData[]) => {
      answers.choices = choices
      interaction.responded = true
    },
  }
  return { interaction: interaction as unknown as Interaction, answers }
}

const stops: (() => void)[] = []
afterEach(() => {
  for (const stop of stops.splice(0)) stop()
})

/** A character as the armory knows it (invented names). */
function armoryCharacter(patch: Partial<ArmoryCharacter> = {}): ArmoryCharacter {
  return {
    name: 'Ysolde',
    surname: 'Brisetempête',
    class: 'MAGE',
    level: 30,
    race: 'Humaine',
    faction: 'Alliance',
    guild: { name: 'Les Veilleurs du Gué', slug: 'les-veilleurs-du-gué' },
    inGuild: true,
    detectedSpec: 'fire',
    avatarUrl: null,
    characterId: null,
    source: 'battlenet',
    problem: null,
    problemMessage: null,
    ...patch,
  }
}

const found = (patch: Partial<ArmoryCharacter> = {}): ArmoryLookup => ({ status: 'found', character: armoryCharacter(patch) })
const NOT_FOUND: ArmoryLookup = { status: 'not_found', message: 'L’armurerie ne connaît pas ce perso.' }
const UNAVAILABLE: ArmoryLookup = { status: 'unavailable', message: 'L’armurerie ne répond pas pour l’instant. Réessaie dans quelques minutes.' }
/** A promise that never settles: an armory that does not answer. */
const never = <T,>() => new Promise<T>(() => {})

/**
 * The gear module as the bot sees it: a directory answering with the functions given (records
 * every call in the timeline), and the background gear fetches asked for.
 */
function fakeArmory(
  opts: {
    enabled?: boolean
    lookup?: (name: string, surname: string) => ArmoryLookup | Promise<ArmoryLookup>
    search?: (query: string) => ArmorySuggestion[] | Promise<ArmorySuggestion[]>
    timeline?: Timeline
  } = {},
) {
  const refreshed: number[] = []
  const lookups: string[] = []
  const searches: string[] = []
  const directory: ArmoryDirectory = {
    enabled: opts.enabled ?? true,
    search: async (query) => {
      searches.push(query)
      opts.timeline?.push('search')
      return (await opts.search?.(query)) ?? []
    },
    lookup: async (name, surname) => {
      lookups.push(`${name} ${surname}`)
      opts.timeline?.push('lookup')
      return (await opts.lookup?.(name, surname)) ?? NOT_FOUND
    },
    resolveGuild: async () => null,
  }
  const gear: GearService = {
    armoryEnabled: true,
    armorySource: 'battlenet',
    fetchFromArmory: () => Promise.reject(new Error('no armory in tests')),
    parseImport: () => Promise.reject(new Error('no import in tests')),
    directory,
    refreshSoon: (characterId) => {
      refreshed.push(characterId)
    },
    shutdown: () => {},
  }
  return { gear, refreshed, lookups, searches }
}

/** The new-character modal submitted with these names and class (none: left empty). */
function submitNewCharacter(
  raidId: number,
  status: 'confirmed' | 'late' | null,
  fields: { first: string; last?: string; cls?: string; comment?: string },
  timeline?: Timeline,
) {
  return fakeInteraction(
    'modal',
    { kind: 'newCharacter', raidId, status },
    {
      timeline,
      fields: {
        [MODAL_FIELDS.firstName]: fields.first,
        [MODAL_FIELDS.surname]: fields.last ?? '',
        [MODAL_FIELDS.class]: fields.cls ? [fields.cls] : [],
        ...(fields.comment !== undefined ? { [MODAL_FIELDS.comment]: fields.comment } : {}),
      },
    },
  )
}

/** The class select of a modal shown. */
function classSelect(modal: APIModalInteractionResponseCallbackData | undefined) {
  const label = modal?.components.find((c) => c.type === ComponentType.Label && c.component.custom_id === MODAL_FIELDS.class)
  if (label?.type !== ComponentType.Label) throw new Error('class select expected')
  return label
}

describe('discord interactions', () => {
  it('asks a newcomer who they play, then signs them up from the modal', async () => {
    const { repo, raid, handle, events } = setup()
    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'late' })
    await handle(click.interaction)
    expect(click.answers.reply).toBeUndefined()
    expect(click.answers.modal?.custom_id).toBe(encodeCustomId({ kind: 'newCharacter', raidId: raid.id, status: 'late' }))

    const submit = fakeInteraction(
      'modal',
      { kind: 'newCharacter', raidId: raid.id, status: 'late' },
      {
        fields: {
          [MODAL_FIELDS.firstName]: 'thrall',
          [MODAL_FIELDS.surname]: 'durotan',
          [MODAL_FIELDS.class]: ['SHAMAN'],
          [MODAL_FIELDS.comment]: ' vers 21h ',
        },
      },
    )
    await handle(submit.interaction)
    const reply = submit.answers.reply!
    expect(reply.flags).toBe(MessageFlags.Ephemeral)
    expect(reply.content).toContain('Inscrit : **Thrall Durotan** (Chaman Restauration) — En retard')
    expect(reply.content).toContain('Arrivée : vers 21h')
    const character = repo.findCharacterByName('Thrall', 'Durotan')!
    expect(character).toMatchObject({ discordUserId: USER.id, discordName: 'Vince le Tank', spec: 'rsham' })
    expect(repo.findSignup(raid.id, character.id)).toMatchObject({ status: 'late', comment: 'vers 21h', source: 'discord' })
    expect(events).toContainEqual({ type: 'raid', raidId: raid.id })
    expect(events).toContainEqual({ type: 'character', characterId: character.id })
  })

  it('signs a known member up in one click, with selects to change character or spec', async () => {
    const { repo, raid, handle, events } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'DRUID', spec: 'rdruid', discordUserId: USER.id })
    const b = repo.createCharacter({ name: 'Beta', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' })
    await handle(click.interaction)
    expect(click.answers.modal).toBeUndefined()
    const signed = repo.listSignups(raid.id)[0]!
    expect(signed.status).toBe('confirmed')
    const rows = click.answers.reply!.components!
    expect(rows.map((r) => r.components[0]!.custom_id)).toEqual([
      encodeCustomId({ kind: 'switchCharacter', raidId: raid.id }),
      encodeCustomId({ kind: 'raidSpec', raidId: raid.id }),
    ])

    const other = signed.characterId === a.id ? b : a
    const pick = fakeInteraction('select', { kind: 'switchCharacter', raidId: raid.id }, { values: [String(other.id)] })
    const before = events.length
    await handle(pick.interaction)
    expect(pick.answers.update?.content).toContain(`Inscrit : **${other.name}**`)
    expect(repo.listSignups(raid.id).map((s) => s.characterId)).toEqual([other.id])
    // Both characters' pages change on the site: the new one and the one it replaced.
    expect(events.slice(before)).toEqual(
      expect.arrayContaining([
        { type: 'character', characterId: other.id },
        { type: 'character', characterId: signed.characterId },
      ]),
    )

    const spec = other.class === 'DRUID' ? 'bear' : 'fire'
    const specPick = fakeInteraction('select', { kind: 'raidSpec', raidId: raid.id }, { values: [spec] })
    await handle(specPick.interaction)
    expect(repo.findSignup(raid.id, other.id)?.spec).toBe(spec)
  })

  it('asks the arrival time first when a known member is late', async () => {
    const { repo, raid, handle } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'late', comment: '21h30', source: 'web' })
    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'late' })
    await handle(click.interaction)
    expect(click.answers.modal?.components[0]).toMatchObject({ type: ComponentType.Label, component: { value: '21h30' } })
    const submit = fakeInteraction('modal', { kind: 'late', raidId: raid.id }, { fields: { [MODAL_FIELDS.comment]: '22h' } })
    await handle(submit.interaction)
    expect(repo.findSignup(raid.id, a.id)?.comment).toBe('22h')
  })

  it('answers closed raids and unknown ids with an ephemeral message', async () => {
    const { repo, raid, handle } = setup()
    repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    repo.updateRaid(raid.id, { signupsLocked: true })
    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' })
    await handle(click.interaction)
    expect(click.answers.reply).toEqual({ content: 'Les inscriptions de ce raid sont fermées.', flags: MessageFlags.Ephemeral })
    expect(repo.listSignups(raid.id)).toEqual([])

    const gone = fakeInteraction('button', { kind: 'manage', raidId: 999 })
    await handle(gone.interaction)
    expect(gone.answers.reply?.content).toBe('Ce raid n’existe plus.')
  })

  it('ignores the buttons of an announcement whose raid was deleted', async () => {
    const { repo, raid, handle } = setup()
    repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    repo.deleteRaid(raid.id)
    // Raid ids are AUTOINCREMENT: the next raid never takes the deleted one's id.
    const next = repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: new Date(Date.now() + 86_400_000).toISOString() })
    expect(next.id).not.toBe(raid.id)
    for (const id of [{ kind: 'status', raidId: raid.id, status: 'confirmed' }, { kind: 'manage', raidId: raid.id }] as const) {
      const click = fakeInteraction('button', id)
      await handle(click.interaction)
      expect(click.answers.reply?.content).toBe('Ce raid n’existe plus.')
      expect(click.answers.modal).toBeUndefined()
    }
    expect(repo.listSignups(next.id)).toEqual([])
  })

  it('explains the "Perso / spé" button to a member who has not chosen a status', async () => {
    const { repo, raid, handle } = setup()
    repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    const click = fakeInteraction('button', { kind: 'manage', raidId: raid.id })
    await handle(click.interaction)
    expect(click.answers.reply?.content).toMatch(/^Tu n’es pas encore inscrit à \*\*Onyxia\*\*/)
  })

  it('lets an officer announce a raid with /raid annoncer, logged in the journal', async () => {
    const { repo, raid, handle, announcer } = setup()
    const spy = vi.spyOn(announcer, 'announce').mockResolvedValue({ url: 'https://discord.com/channels/1/2/3' })
    const cmd = fakeCommand(COMMANDS.raid, SUBCOMMANDS.announce, { [OPTIONS.raid]: String(raid.id) })
    await handle(cmd.interaction)
    expect(cmd.answers.deferred).toEqual({ flags: MessageFlags.Ephemeral })
    expect(cmd.answers.edited?.content).toBe('Annonce mise à jour : https://discord.com/channels/1/2/3')
    expect(repo.listAudit({ raidId: raid.id })[0]).toMatchObject({ actor: `discord:${USER.id}`, action: 'raid.announce' })

    repo.setRaidDiscordMessage(raid.id, null, null)
    const first = fakeCommand(COMMANDS.raid, SUBCOMMANDS.announce, { [OPTIONS.raid]: String(raid.id) })
    await handle(first.interaction)
    expect(first.answers.edited?.content).toBe('Annonce publiée : https://discord.com/channels/1/2/3')

    // The bot cannot post (here: offline): the officer reads why in place of "thinking…".
    spy.mockRestore()
    const offline = fakeCommand(COMMANDS.raid, SUBCOMMANDS.announce, { [OPTIONS.raid]: String(raid.id) })
    await handle(offline.interaction)
    expect(offline.answers.edited?.content).toBe('Le bot Discord n’est pas connecté, réessaie dans un instant')
    expect(repo.listAudit({ raidId: raid.id }).filter((e) => e.action === 'raid.announce')).toHaveLength(2)
  })

  it('refuses every interaction coming from another server', async () => {
    const { repo, raid, handle, events, served } = setup()
    repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    const refused = { content: OTHER_SERVER_MESSAGE, flags: MessageFlags.Ephemeral }
    const STRANGER = '700000000000000002'

    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' }, { guildId: STRANGER })
    await handle(click.interaction)
    expect(click.answers.reply).toEqual(refused)
    const submit = fakeInteraction(
      'modal',
      { kind: 'newCharacter', raidId: raid.id, status: 'confirmed' },
      { guildId: STRANGER, fields: { [MODAL_FIELDS.firstName]: 'Thrall', [MODAL_FIELDS.surname]: '', [MODAL_FIELDS.class]: ['SHAMAN'] } },
    )
    await handle(submit.interaction)
    expect(submit.answers.reply).toEqual(refused)
    const pick = fakeInteraction('select', { kind: 'raidSpec', raidId: raid.id }, { guildId: STRANGER, values: ['fire'] })
    await handle(pick.interaction)
    expect(pick.answers.reply).toEqual(refused)
    const cmd = fakeCommand(COMMANDS.raids, '', {}, STRANGER)
    await handle(cmd.interaction)
    expect(cmd.answers.reply).toEqual(refused)
    // Not even the roster's names through autocompletion.
    const complete = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.link, { name: OPTIONS.name, value: 'al' }, STRANGER)
    await handle(complete.interaction)
    expect(complete.answers.choices).toEqual([])
    // A direct message, or any server while the bot serves none: refused too.
    const dm = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' }, { guildId: null })
    await handle(dm.interaction)
    expect(dm.answers.reply).toEqual(refused)
    served.guild = null
    const orphan = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' })
    await handle(orphan.interaction)
    expect(orphan.answers.reply).toEqual(refused)

    expect(repo.listSignups(raid.id)).toEqual([])
    expect(repo.findCharacterByName('Thrall')).toBeNull()
    expect(events).toEqual([])
  })

  it('completes options for members of the served server', async () => {
    const { repo, handle } = setup()
    const alpha = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost' })
    const complete = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.link, { name: OPTIONS.name, value: 'alp' })
    await handle(complete.interaction)
    expect(complete.answers.choices).toEqual([{ name: 'Alpha · Mage', value: String(alpha.id) }])
  })

  it('uses the character of the member’s latest sign-up, not the last one a gear refresh touched', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() })
    stops.push(() => vi.useRealTimers())
    const { repo, raid, handle } = setup()
    const main = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    const alt = repo.createCharacter({ name: 'Beta', class: 'PRIEST', spec: 'disc', discordUserId: USER.id })
    const other = repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: new Date(Date.now() + 2 * 86_400_000).toISOString() })
    repo.upsertSignup({ raidId: other.id, characterId: main.id, status: 'confirmed', source: 'discord' })
    // The nightly gear refresh makes the alt the most recently updated character.
    vi.setSystemTime(Date.now() + 60_000)
    const gear: GearSnapshot = {
      source: 'armory',
      capturedAt: new Date().toISOString(),
      items: [],
      level: 60,
      race: null,
      guild: null,
      talents: null,
      detectedSpec: null,
      averageItemLevel: null,
    }
    repo.setGear(alt.id, gear, 'armory:auto')
    expect(repo.findCharactersByDiscordUser(USER.id).map((c) => c.id)).toEqual([alt.id, main.id])

    const manage = fakeInteraction('button', { kind: 'manage', raidId: raid.id })
    await handle(manage.interaction)
    expect(manage.answers.reply?.content).toContain('Perso utilisé : **Alpha**')
    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' })
    await handle(click.interaction)
    expect(repo.listSignups(raid.id).map((s) => s.characterId)).toEqual([main.id])
  })

  it('never carries an absence reason to another status', async () => {
    const { repo, raid, handle } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'frost', discordUserId: USER.id })
    repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'absent', comment: 'rendez-vous médical', source: 'web' })
    // "En retard" asks the arrival time without pre-filling the reason.
    const late = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'late' })
    await handle(late.interaction)
    expect(late.answers.modal).toBeDefined()
    expect(JSON.stringify(late.answers.modal)).not.toContain('rendez-vous')
    // "Je viens" drops it.
    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' })
    await handle(click.interaction)
    expect(repo.findSignup(raid.id, a.id)).toMatchObject({ status: 'confirmed', comment: null })
    expect(click.answers.reply?.content).not.toContain('rendez-vous')
  })
})

describe('discord interactions: the armory gives new characters their class', () => {
  it('reads the class in the armory when it is left empty, answering after "thinking…"', async () => {
    const timeline: Timeline = []
    const armory = fakeArmory({ timeline, lookup: () => found() })
    const { repo, raid, handle, events } = setup({ gear: armory.gear })
    const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'late' })
    await handle(click.interaction)
    expect(classSelect(click.answers.modal)).toMatchObject({ label: 'Classe (facultative)', component: { required: false, min_values: 0 } })

    const submit = submitNewCharacter(raid.id, 'late', { first: 'ysolde', last: 'brisetempête', comment: ' vers 21h ' }, timeline)
    await handle(submit.interaction)
    // Deferred before the armory is asked: Discord allows 3 s for the first answer.
    expect(timeline).toEqual(['defer', 'lookup'])
    expect(armory.lookups).toEqual(['Ysolde Brisetempête'])
    expect(submit.answers.deferred).toEqual({ flags: MessageFlags.Ephemeral })
    expect(submit.answers.reply).toBeUndefined()
    const content = submit.answers.edited!.content!
    expect(content).toContain('Perso créé et lié à ton compte, en Feu d’après ses talents')
    expect(content).toContain('Inscrit : **Ysolde Brisetempête** (Mage Feu) — En retard')
    expect(content).toContain('Arrivée : vers 21h')
    expect(content).not.toContain('tu avais choisi')
    const character = repo.findCharacterByName('Ysolde', 'Brisetempête')!
    // Level and race come with its gear (fetched in the background), not from the lookup.
    expect(character).toMatchObject({ class: 'MAGE', spec: 'fire', level: null, race: null, discordUserId: USER.id })
    expect(repo.findSignup(raid.id, character.id)).toMatchObject({ status: 'late', comment: 'vers 21h', source: 'discord' })
    // Its gear is fetched in the background; the site hears about the character and the raid.
    expect(armory.refreshed).toEqual([character.id])
    expect(events).toContainEqual({ type: 'character', characterId: character.id })
    expect(events).toContainEqual({ type: 'raid', raidId: raid.id })
  })

  it('keeps the armory’s class over the one picked, and says so', async () => {
    const armory = fakeArmory({ lookup: () => found({ detectedSpec: null }) })
    const { repo, raid, handle } = setup({ gear: armory.gear })
    const submit = submitNewCharacter(raid.id, null, { first: 'Ysolde', last: 'Brisetempête', cls: 'WARRIOR' })
    await handle(submit.interaction)
    expect(submit.answers.edited?.content).toBe(
      [
        'Perso créé et lié à ton compte : **Ysolde Brisetempête** (Mage Givre).',
        '-# Classe lue dans l’armurerie : Mage (tu avais choisi Guerrier).',
        '-# Spé choisie par défaut : tu peux la changer sur le site.',
        'Choisis maintenant ton statut avec les boutons de l’annonce.',
      ].join('\n'),
    )
    expect(repo.findCharacterByName('Ysolde', 'Brisetempête')).toMatchObject({ class: 'MAGE', spec: 'frost' })
  })

  it('refuses a character the armory places in the other faction, with its explanation', async () => {
    const problemMessage = 'Ce perso est de la Horde : la guilde est de l’Alliance.'
    const armory = fakeArmory({ lookup: () => found({ faction: 'Horde', problem: 'wrong_faction', problemMessage }) })
    const { repo, raid, handle, events } = setup({ gear: armory.gear })
    const submit = submitNewCharacter(raid.id, 'confirmed', { first: 'Ysolde', last: 'Brisetempête', cls: 'MAGE' })
    await handle(submit.interaction)
    // The error replaces "thinking…".
    expect(submit.answers.edited).toEqual({ content: problemMessage })
    expect(repo.findCharacterByName('Ysolde', 'Brisetempête')).toBeNull()
    expect(repo.listSignups(raid.id)).toEqual([])
    expect(armory.refreshed).toEqual([])
    expect(events).toEqual([])
  })

  it('keeps the class picked when the armory does not know the character', async () => {
    const armory = fakeArmory({ lookup: () => NOT_FOUND })
    const { repo, raid, handle } = setup({ gear: armory.gear })
    const submit = submitNewCharacter(raid.id, 'confirmed', { first: 'Gaspard', last: 'Lamebrune', cls: 'PRIEST' })
    await handle(submit.interaction)
    const content = submit.answers.edited!.content!
    expect(content).toContain('Inscrit : **Gaspard Lamebrune** (Prêtre Sacré / Discipline) — Je viens')
    expect(content).toContain('-# L’armurerie ne connaît pas encore ce perso : vérifie l’orthographe de son nom (accents compris).')
    const character = repo.findCharacterByName('Gaspard', 'Lamebrune')!
    expect(character).toMatchObject({ class: 'PRIEST', spec: 'disc', level: null, race: null })
    expect(armory.refreshed).toEqual([character.id])
  })

  it('asks for the class the armory does not know, with a button back to the modal filled in', async () => {
    const armory = fakeArmory({ lookup: () => NOT_FOUND })
    const { repo, raid, handle } = setup({ gear: armory.gear })
    const submit = submitNewCharacter(raid.id, 'late', { first: 'gaspard', last: 'lamebrune', comment: '21h' })
    await handle(submit.interaction)
    const answer = submit.answers.edited!
    expect(answer.content).toBe(`${NOT_FOUND.message}\nCorrige le nom (accents compris) ou choisis ta classe avec le bouton ci-dessous.`)
    expect(repo.findCharacterByName('Gaspard', 'Lamebrune')).toBeNull()
    expect(repo.listSignups(raid.id)).toEqual([])
    const retry = decodeCustomId(answer.components![0]!.components[0]!.custom_id)
    expect(retry).toEqual({ kind: 'newCharacterRetry', raidId: raid.id, status: 'late', name: 'Gaspard', surname: 'Lamebrune' })

    // The button opens the modal again, names filled in, for the same sign-up.
    const click = fakeInteraction('button', retry!, { messageId: '900000000000000099' })
    await handle(click.interaction)
    const modal = click.answers.modal!
    expect(decodeCustomId(modal.custom_id)).toEqual({ kind: 'newCharacter', raidId: raid.id, status: 'late' })
    expect(modal.components[0]).toMatchObject({ component: { custom_id: MODAL_FIELDS.firstName, value: 'Gaspard' } })
    expect(modal.components[1]).toMatchObject({ component: { custom_id: MODAL_FIELDS.surname, value: 'Lamebrune' } })
    expect(classSelect(modal).component).toMatchObject({ required: false })

    const again = submitNewCharacter(raid.id, 'late', { first: 'Gaspard', last: 'Lamebrune', cls: 'ROGUE', comment: '21h' })
    await handle(again.interaction)
    const character = repo.findCharacterByName('Gaspard', 'Lamebrune')!
    expect(character).toMatchObject({ class: 'ROGUE', spec: 'combat' })
    expect(repo.findSignup(raid.id, character.id)).toMatchObject({ status: 'late', comment: '21h' })
    expect(armory.lookups).toEqual(['Gaspard Lamebrune', 'Gaspard Lamebrune'])

    // Once the member has a character, the button no longer opens the modal.
    const late = fakeInteraction('button', retry!)
    await handle(late.interaction)
    expect(late.answers.modal).toBeUndefined()
    expect(late.answers.reply?.content).toBe('Un perso est déjà lié à ton compte : choisis ton statut avec les boutons de l’annonce.')
  })

  it('gives a late member back the arrival time typed, when the modal comes back for the class', async () => {
    const armory = fakeArmory({ lookup: () => NOT_FOUND })
    const { repo, raid, handle } = setup({ gear: armory.gear })
    const arrival = 'vers 21 h 30, après le boulot'
    const submit = submitNewCharacter(raid.id, 'late', { first: 'Gaspard', last: 'Lamebrune', comment: arrival })
    await handle(submit.interaction)
    const retry = decodeCustomId(submit.answers.edited!.components![0]!.components[0]!.custom_id)!
    // The retry button: the comment field is filled in again.
    const click = fakeInteraction('button', retry)
    await handle(click.interaction)
    const field = click.answers.modal!.components.find((c) => c.type === ComponentType.Label && c.component.custom_id === MODAL_FIELDS.comment)
    expect(field).toMatchObject({ component: { value: arrival } })
    // The announcement's "En retard" button too (when the names did not fit in the retry button).
    const status = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'late' })
    await handle(status.interaction)
    expect(status.answers.modal!.components.at(-1)).toMatchObject({ component: { custom_id: MODAL_FIELDS.comment, value: arrival } })

    const again = submitNewCharacter(raid.id, 'late', { first: 'Gaspard', last: 'Lamebrune', cls: 'ROGUE', comment: arrival })
    await handle(again.interaction)
    const character = repo.findCharacterByName('Gaspard', 'Lamebrune')!
    expect(repo.findSignup(raid.id, character.id)).toMatchObject({ status: 'late', comment: arrival })
    expect(again.answers.edited?.content).toContain(`Arrivée : ${arrival}`)
    // Kept for this member and raid only, and forgotten once signed up.
    const other = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'late' })
    ;(other.interaction as unknown as { user: typeof USER }).user = { ...USER, id: '222222222222222222' }
    await handle(other.interaction)
    expect(other.answers.modal!.components.at(-1)).toMatchObject({ component: { custom_id: MODAL_FIELDS.comment } })
    expect(other.answers.modal!.components.at(-1)).not.toMatchObject({ component: { value: arrival } })
  })

  it('reopens the character-only modal after the raid closed: it does not sign up to that raid', async () => {
    const armory = fakeArmory({ lookup: () => NOT_FOUND })
    const { repo, raid, handle } = setup({ gear: armory.gear })
    const submit = submitNewCharacter(raid.id, null, { first: 'Ombeline', last: 'Fendroc' })
    await handle(submit.interaction)
    const retry = decodeCustomId(submit.answers.edited!.components![0]!.components[0]!.custom_id)!
    expect(retry).toMatchObject({ kind: 'newCharacterRetry', status: null })
    repo.updateRaid(raid.id, { signupsLocked: true })
    const click = fakeInteraction('button', retry)
    await handle(click.interaction)
    expect(click.answers.reply).toBeUndefined()
    expect(click.answers.modal?.title).toBe('Ton perso')
    expect(decodeCustomId(click.answers.modal!.custom_id)).toEqual({ kind: 'newCharacter', raidId: raid.id, status: null })
    // Even once the raid is gone.
    repo.deleteRaid(raid.id)
    const gone = fakeInteraction('button', retry)
    await handle(gone.interaction)
    expect(gone.answers.modal?.title).toBe('Ton perso')
    const withClass = submitNewCharacter(raid.id, null, { first: 'Ombeline', last: 'Fendroc', cls: 'PRIEST' })
    await handle(withClass.interaction)
    expect(repo.findCharacterByName('Ombeline', 'Fendroc')).toMatchObject({ class: 'PRIEST', discordUserId: USER.id })
    // A sign-up still needs the raid open.
    const late = fakeInteraction('button', { kind: 'newCharacterRetry', raidId: raid.id, status: 'late', name: 'Gaspard', surname: 'Lamebrune' })
    ;(late.interaction as unknown as { user: typeof USER }).user = { ...USER, id: '222222222222222222' }
    await handle(late.interaction)
    expect(late.answers.modal).toBeUndefined()
    expect(late.answers.reply?.content).toBe('Ce raid n’existe plus.')
  })

  it('uses the class picked when the armory fails or is too slow, and asks for it otherwise', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    stops.push(() => vi.useRealTimers())
    vi.spyOn(console, 'warn').mockImplementation(() => {})
    stops.push(() => vi.restoreAllMocks())
    const outcomes: (() => Promise<ArmoryLookup>)[] = [
      async () => UNAVAILABLE,
      async () => {
        throw new Error('connect ECONNREFUSED')
      },
      () => never(),
    ]
    let next = 0
    const armory = fakeArmory({ lookup: () => outcomes[next++ % outcomes.length]!() })
    const { repo, raid, handle } = setup({ gear: armory.gear })
    const names = [
      ['Ombeline', 'Fendroc'],
      ['Ludovic', 'Cendrelame'],
      ['Aurore', 'Valcendre'],
    ] as const
    for (const [first, last] of names) {
      const submit = submitNewCharacter(raid.id, null, { first, last, cls: 'WARLOCK' })
      const pending = handle(submit.interaction)
      await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS)
      await pending
      expect(submit.answers.edited?.content).toContain(`Perso créé et lié à ton compte : **${first} ${last}** (Démoniste`)
      expect(repo.findCharacterByName(first, last)).toMatchObject({ class: 'WARLOCK' })
    }
    // No class this time: the member is told the armory cannot answer.
    const submit = submitNewCharacter(raid.id, null, { first: 'Bastien', last: 'Grisebise' })
    await handle(submit.interaction)
    expect(submit.answers.edited?.content).toBe(`${UNAVAILABLE.message}\nEn attendant, choisis ta classe avec le bouton ci-dessous.`)
    expect(repo.findCharacterByName('Bastien', 'Grisebise')).toBeNull()
  })

  it('asks for the class without a surname, and links a roster character without asking the armory', async () => {
    const timeline: Timeline = []
    const armory = fakeArmory({ timeline, lookup: () => found() })
    const { repo, raid, handle } = setup({ gear: armory.gear })
    const bare = submitNewCharacter(raid.id, 'confirmed', { first: 'Ombeline' }, timeline)
    await handle(bare.interaction)
    expect(bare.answers.deferred).toBeUndefined()
    expect(bare.answers.reply?.content).toBe(
      'Sans nom de famille, l’armurerie ne peut pas retrouver **Ombeline** : ajoute-le, ou choisis ta classe avec le bouton ci-dessous.',
    )
    expect(bare.answers.reply?.flags).toBe(MessageFlags.Ephemeral)
    expect(decodeCustomId(bare.answers.reply!.components![0]!.components[0]!.custom_id)).toMatchObject({ name: 'Ombeline', surname: null })
    const withClass = submitNewCharacter(raid.id, 'confirmed', { first: 'Ombeline', cls: 'PALADIN' }, timeline)
    await handle(withClass.interaction)
    expect(repo.findCharacterByName('Ombeline')).toMatchObject({ class: 'PALADIN', surname: null })

    const roster = repo.createCharacter({ name: 'Gaspard', surname: 'Lamebrune', class: 'HUNTER', spec: 'mm' })
    const other = fakeInteraction('modal', { kind: 'newCharacter', raidId: raid.id, status: null }, {
      timeline,
      fields: { [MODAL_FIELDS.firstName]: 'Gaspard', [MODAL_FIELDS.surname]: 'Lamebrune', [MODAL_FIELDS.class]: [] },
    })
    // Another member: the first one now has a character, the modal is shown to newcomers only.
    ;(other.interaction as unknown as { user: typeof USER }).user = { ...USER, id: '222222222222222222' }
    await handle(other.interaction)
    expect(other.answers.reply?.content).toContain('Perso lié à ton compte : **Gaspard Lamebrune** (Chasseur Précision).')
    expect(repo.getCharacter(roster.id)?.discordUserId).toBe('222222222222222222')
    // The armory was never asked; only the character created gets its gear fetched, not the one linked.
    expect(timeline).toEqual([])
    expect(armory.refreshed).toEqual([repo.findCharacterByName('Ombeline')!.id])
  })

  it('keeps the class required without an armory', async () => {
    for (const gear of [null, fakeArmory({ enabled: false }).gear]) {
      const { repo, raid, handle } = setup({ gear })
      const click = fakeInteraction('button', { kind: 'status', raidId: raid.id, status: 'confirmed' })
      await handle(click.interaction)
      expect(classSelect(click.answers.modal)).toMatchObject({ label: 'Classe', component: { required: true, min_values: 1 } })
      const missing = submitNewCharacter(raid.id, 'confirmed', { first: 'Ysolde', last: 'Brisetempête' })
      await handle(missing.interaction)
      expect(missing.answers.deferred).toBeUndefined()
      expect(missing.answers.reply).toEqual({ content: 'Choisis ta classe dans la liste.', flags: MessageFlags.Ephemeral })
      const submit = submitNewCharacter(raid.id, 'confirmed', { first: 'Ysolde', last: 'Brisetempête', cls: 'MAGE' })
      await handle(submit.interaction)
      expect(submit.answers.deferred).toBeUndefined()
      expect(submit.answers.reply?.content).toContain('Inscrit : **Ysolde Brisetempête** (Mage Givre) — Je viens')
      expect(repo.findCharacterByName('Ysolde', 'Brisetempête')).toMatchObject({ spec: 'frost', level: null })
    }
  })
})

describe('discord interactions: /perso créer with the armory', () => {
  it('suggests characters while the name is typed', async () => {
    const timeline: Timeline = []
    const suggestions: ArmorySuggestion[] = Array.from({ length: 30 }, (_, i) => ({
      name: 'Ysolde',
      surname: `Brisetempête${String.fromCharCode(97 + (i % 26))}${i >= 26 ? 'x' : ''}`,
      class: 'MAGE',
      level: 30,
      inGuild: i === 0,
      characterId: null,
      archived: false,
      source: i === 0 ? 'guild' : 'raiderio',
    }))
    const armory = fakeArmory({ timeline, search: () => suggestions })
    const { handle } = setup({ gear: armory.gear })
    const complete = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.name, value: ' ysolde bri ' })
    await handle(complete.interaction)
    expect(armory.searches).toEqual(['ysolde bri'])
    const choices = complete.answers.choices!
    expect(choices).toHaveLength(25)
    expect(choices[0]).toEqual({ name: 'Ysolde Brisetempêtea · Mage · niv. 30 · guilde', value: 'Ysolde Brisetempêtea' })
    for (const c of choices) {
      expect(c.name.length).toBeLessThanOrEqual(100)
      expect(String(c.value).length).toBeLessThanOrEqual(100)
    }
    // One letter: nothing asked yet.
    const short = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.name, value: 'y' })
    await handle(short.interaction)
    expect(short.answers.choices).toEqual([])
    expect(armory.searches).toHaveLength(1)
  })

  it('answers within Discord’s 3 seconds when the armory is slow, with the roster alone', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    stops.push(() => vi.useRealTimers())
    const armory = fakeArmory({ search: () => never(), lookup: () => never() })
    const { repo, handle } = setup({ gear: armory.gear })
    repo.createCharacter({ name: 'Ysolde', surname: 'Brisetempête', class: 'MAGE', spec: 'frost' })
    const complete = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.name, value: 'Ysolde Bri' })
    const pending = handle(complete.interaction)
    await vi.advanceTimersByTimeAsync(AUTOCOMPLETE_BUDGET_MS - 1)
    expect(complete.answers.choices).toBeUndefined()
    await vi.advanceTimersByTimeAsync(1)
    await pending
    expect(complete.answers.choices).toEqual([
      { name: 'Ysolde Brisetempête · Mage · déjà dans le roster', value: 'Ysolde Brisetempête' },
    ])

    // The spec, without a class: every spec once the lookup takes too long.
    const spec = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.spec, value: '' }, GUILD_ID, {
      [OPTIONS.name]: 'Gaspard Lamebrune',
    })
    const specPending = handle(spec.interaction)
    await vi.advanceTimersByTimeAsync(AUTOCOMPLETE_BUDGET_MS)
    await specPending
    expect(spec.answers.choices).toHaveLength(25)
    expect(spec.answers.choices?.[0]).toEqual({ name: 'Armes (Guerrier)', value: 'arms' })
  })

  it('completes the spec from the class option, else from the armory’s class of the character typed', async () => {
    const armory = fakeArmory({ lookup: () => found({ class: 'DRUID', detectedSpec: 'bear' }) })
    const { handle } = setup({ gear: armory.gear })
    const withClass = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.spec, value: '' }, GUILD_ID, {
      [OPTIONS.class]: 'WARRIOR',
      [OPTIONS.name]: 'Ysolde Brisetempête',
    })
    await handle(withClass.interaction)
    expect(withClass.answers.choices?.map((c) => c.value)).toEqual(['arms', 'fury', 'prot'])
    expect(armory.lookups).toEqual([])

    const fromArmory = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.spec, value: '' }, GUILD_ID, {
      [OPTIONS.name]: 'Ysolde Brisetempête',
    })
    await handle(fromArmory.interaction)
    expect(armory.lookups).toEqual(['Ysolde Brisetempête'])
    expect(fromArmory.answers.choices).toEqual([
      { name: 'Farouche (ours) · d’après ses talents', value: 'bear' },
      { name: 'Équilibre', value: 'balance' },
      { name: 'Farouche (félin)', value: 'feral' },
      { name: 'Restauration', value: 'rdruid' },
    ])
    // Without a surname the armory cannot be asked: every spec, as before.
    const bare = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.spec, value: 'prot' }, GUILD_ID, {
      [OPTIONS.name]: 'Ysolde',
    })
    await handle(bare.interaction)
    expect(bare.answers.choices?.map((c) => c.value)).toEqual(['prot', 'pprot'])
    expect(armory.lookups).toHaveLength(1)
  })

  it('creates the character with the armory’s class and spec', async () => {
    const timeline: Timeline = []
    const armory = fakeArmory({ timeline, lookup: () => found() })
    const { repo, handle, events } = setup({ gear: armory.gear })
    const cmd = fakeCommand(
      COMMANDS.perso,
      SUBCOMMANDS.create,
      { [OPTIONS.name]: 'Ysolde Brisetempête', [OPTIONS.class]: 'WARRIOR' },
      GUILD_ID,
      timeline,
    )
    await handle(cmd.interaction)
    expect(timeline).toEqual(['defer', 'lookup'])
    expect(cmd.answers.deferred).toEqual({ flags: MessageFlags.Ephemeral })
    expect(cmd.answers.edited?.content).toBe(
      [
        'Perso créé et lié à ton compte : **Ysolde Brisetempête** (Mage Feu).',
        '-# Classe lue dans l’armurerie : Mage (tu avais choisi Guerrier).',
        '-# Spé lue dans ses talents : tu peux la changer sur le site.',
      ].join('\n'),
    )
    const character = repo.findCharacterByName('Ysolde', 'Brisetempête')!
    // Level and race come with its gear, fetched in the background.
    expect(character).toMatchObject({ class: 'MAGE', spec: 'fire', level: null, race: null, discordUserId: USER.id, discordName: 'Vince le Tank' })
    expect(armory.refreshed).toEqual([character.id])
    expect(events).toContainEqual({ type: 'character', characterId: character.id })

    // A spec given for the class the member had in mind is replaced; one of the armory's class is kept.
    const other = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Gaspard Lamebrune', [OPTIONS.spec]: 'prot' })
    armory.gear.directory.lookup = async () => found({ name: 'Gaspard', surname: 'Lamebrune', detectedSpec: null })
    await handle(other.interaction)
    expect(other.answers.edited?.content).toContain('-# La spé choisie n’existe pas pour cette classe : elle a été remplacée.')
    expect(repo.findCharacterByName('Gaspard', 'Lamebrune')).toMatchObject({ class: 'MAGE', spec: 'frost' })
    const kept = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Ombeline Fendroc', [OPTIONS.spec]: 'arcane' })
    armory.gear.directory.lookup = async () => found({ name: 'Ombeline', surname: 'Fendroc' })
    await handle(kept.interaction)
    expect(repo.findCharacterByName('Ombeline', 'Fendroc')).toMatchObject({ class: 'MAGE', spec: 'arcane' })
  })

  it('needs the class only when the armory does not give it', async () => {
    const lookups: ArmoryLookup[] = [NOT_FOUND, NOT_FOUND, UNAVAILABLE]
    const armory = fakeArmory({ lookup: () => lookups.shift() ?? NOT_FOUND })
    const { repo, handle } = setup({ gear: armory.gear })
    const unknown = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Gaspard Lamebrune' })
    await handle(unknown.interaction)
    expect(unknown.answers.edited?.content).toBe(
      `${NOT_FOUND.message}\nCorrige le nom (accents compris), ou indique sa classe avec l’option classe.`,
    )
    expect(repo.findCharacterByName('Gaspard', 'Lamebrune')).toBeNull()

    const picked = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, {
      [OPTIONS.name]: 'Gaspard Lamebrune',
      [OPTIONS.class]: 'HUNTER',
      [OPTIONS.spec]: 'Survie',
    })
    await handle(picked.interaction)
    expect(picked.answers.edited?.content).toBe(
      [
        'Perso créé et lié à ton compte : **Gaspard Lamebrune** (Chasseur Survie).',
        '-# L’armurerie ne connaît pas encore ce perso : vérifie l’orthographe de son nom (accents compris).',
      ].join('\n'),
    )
    const down = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Ombeline Fendroc' })
    await handle(down.interaction)
    expect(down.answers.edited?.content).toBe(`${UNAVAILABLE.message}\nEn attendant, indique la classe du perso avec l’option classe.`)

    // Without a surname: today's rule, the class is needed, and nothing is deferred.
    const bare = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Ludovic' })
    await handle(bare.interaction)
    expect(bare.answers.deferred).toBeUndefined()
    expect(bare.answers.reply?.content).toBe(
      'Sans nom de famille, l’armurerie ne peut pas retrouver ce perso : ajoute-le, ou indique sa classe avec l’option classe.',
    )
    const bareWithClass = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Ludovic', [OPTIONS.class]: 'WARLOCK' })
    await handle(bareWithClass.interaction)
    expect(bareWithClass.answers.reply?.content).toContain('Perso créé et lié à ton compte : **Ludovic** (Démoniste Destruction).')
    expect(bareWithClass.answers.reply?.content).toContain('Ajoute son nom de famille sur le site')
    expect(armory.lookups).toEqual(['Gaspard Lamebrune', 'Gaspard Lamebrune', 'Ombeline Fendroc'])
  })

  it('refuses a character of the other faction, or one already in the roster, before creating anything', async () => {
    const armory = fakeArmory({
      lookup: () => found({ problem: 'wrong_ruleset', problemMessage: 'Ce perso joue sur un royaume JcJ, la guilde sur un royaume Normal.' }),
    })
    const { repo, handle } = setup({ gear: armory.gear })
    const pvp = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Ysolde Brisetempête', [OPTIONS.class]: 'MAGE' })
    await handle(pvp.interaction)
    expect(pvp.answers.edited?.content).toBe('Ce perso joue sur un royaume JcJ, la guilde sur un royaume Normal.')
    expect(repo.findCharacterByName('Ysolde', 'Brisetempête')).toBeNull()

    repo.createCharacter({ name: 'Gaspard', surname: 'Lamebrune', class: 'ROGUE', spec: 'combat' })
    const twice = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'gaspard lamebrune' })
    await handle(twice.interaction)
    expect(twice.answers.deferred).toBeUndefined()
    expect(twice.answers.reply?.content).toBe('Gaspard Lamebrune existe déjà dans le roster. Si c’est ton perso, utilise /perso lier.')
    expect(armory.lookups).toEqual(['Ysolde Brisetempête'])
    expect(armory.refreshed).toEqual([])
  })

  it('says a name is already in the roster first, with what to do given whose it is', async () => {
    for (const gear of [fakeArmory().gear, null]) {
      const { repo, handle } = setup({ gear })
      const answer = async (name: string) => {
        const cmd = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: name })
        await handle(cmd.interaction)
        expect(cmd.answers.deferred).toBeUndefined()
        return cmd.answers.reply?.content
      }
      repo.createCharacter({ name: 'Ombeline', class: 'PRIEST', spec: 'disc' })
      repo.createCharacter({ name: 'Gaspard', surname: 'Lamebrune', class: 'ROGUE', spec: 'combat', discordUserId: USER.id })
      repo.createCharacter({ name: 'Ludovic', surname: 'Cendrelame', class: 'MAGE', spec: 'fire', discordUserId: '222222222222222222' })
      const archived = repo.createCharacter({ name: 'Aurore', surname: 'Valcendre', class: 'DRUID', spec: 'feral' })
      repo.updateCharacter(archived.id, { archived: true })
      // A first name alone, without asking for a class or a surname first.
      expect(await answer('Ombeline')).toBe('Ombeline existe déjà dans le roster. Si c’est ton perso, utilise /perso lier.')
      expect(await answer('gaspard lamebrune')).toBe('Gaspard Lamebrune est déjà lié à ton compte : rien à créer.')
      expect(await answer('Ludovic Cendrelame')).toBe(
        'Ludovic Cendrelame est déjà lié à un autre compte Discord. Si c’est bien ton perso, vois avec un officier.',
      )
      expect(await answer('Aurore Valcendre')).toBe('Aurore Valcendre est archivé : demande à un officier de le réactiver.')
      // Only the exact name: another character with the same first name does not stand in the way.
      expect(await answer('Ludovic')).not.toContain('Cendrelame')
    }
  })

  it('checks the roster again under the armory’s spelling of the name', async () => {
    const armory = fakeArmory({ lookup: () => found({ name: 'Évangéline', surname: 'Lumebrune', class: 'PRIEST' }) })
    const { repo, handle } = setup({ gear: armory.gear })
    repo.createCharacter({ name: 'Évangéline', surname: 'Lumebrune', class: 'PRIEST', spec: 'disc' })
    const cmd = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Evangeline Lumebrune' })
    await handle(cmd.interaction)
    expect(cmd.answers.edited?.content).toBe('Évangéline Lumebrune existe déjà dans le roster. Si c’est ton perso, utilise /perso lier.')
    expect(repo.findCharacterByName('Evangeline', 'Lumebrune')).toBeNull()
  })

  it('keeps the class required without an armory', async () => {
    const { repo, handle } = setup()
    const missing = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, { [OPTIONS.name]: 'Ysolde Brisetempête' })
    await handle(missing.interaction)
    expect(missing.answers.reply?.content).toBe('Indique la classe du perso avec l’option classe.')
    const cmd = fakeCommand(COMMANDS.perso, SUBCOMMANDS.create, {
      [OPTIONS.name]: 'Ysolde Brisetempête',
      [OPTIONS.class]: 'MAGE',
      [OPTIONS.spec]: 'fire',
    })
    await handle(cmd.interaction)
    expect(cmd.answers.deferred).toBeUndefined()
    expect(cmd.answers.reply?.content).toBe('Perso créé et lié à ton compte : **Ysolde Brisetempête** (Mage Feu).')
    // Suggestions come from the roster alone.
    const complete = fakeAutocomplete(COMMANDS.perso, SUBCOMMANDS.create, { name: OPTIONS.name, value: 'brise' })
    await handle(complete.interaction)
    expect(complete.answers.choices).toEqual([{ name: 'Ysolde Brisetempête · Mage · déjà à toi', value: 'Ysolde Brisetempête' }])
  })
})
