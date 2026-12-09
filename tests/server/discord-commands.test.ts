import { ApplicationCommandOptionType, PermissionFlagsBits } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { openDb } from '../../src/server/db.ts'
import { INVITE_PERMISSIONS, inviteUrl, pickGuild } from '../../src/server/discord/client.ts'
import {
  CHOICE_TEXT_MAX,
  CHOICES_MAX,
  COMMANDS,
  OPTIONS,
  SUBCOMMANDS,
  characterChoices,
  commandDefinitions,
  commandsHash,
  findRaidOption,
  raidChoices,
  specChoices,
  suggestionChoices,
} from '../../src/server/discord/commands.ts'
import { sortChannels, sortRoles } from '../../src/server/discord/listing.ts'
import { parseFullName } from '../../src/server/names.ts'
import { Repo } from '../../src/server/repo.ts'
import type { ArmorySuggestion, Character } from '../../src/shared/types.ts'

// Discord's rule for command and option names (lower case, letters, digits, - and _).
const NAME_RE = /^[-_\p{Ll}\p{Lm}\p{Lo}\p{N}]{1,32}$/u

interface Option {
  type: number
  name: string
  description: string
  required?: boolean
  autocomplete?: boolean
  min_length?: number
  max_length?: number
  choices?: { name: string; value: string | number }[]
  options?: Option[]
}

function walkOptions(options: readonly Option[] | undefined, visit: (o: Option) => void): void {
  for (const o of options ?? []) {
    visit(o)
    walkOptions(o.options, visit)
  }
}

describe('discord slash commands', () => {
  const defs = commandDefinitions()

  it('defines /raids, /perso voir|lier|créer and /raid annoncer in French', () => {
    expect(defs.map((d) => d.name)).toEqual([COMMANDS.raids, COMMANDS.perso, COMMANDS.raid])
    const perso = defs[1]!
    expect((perso.options ?? []).map((o) => o.name)).toEqual(['voir', 'lier', 'créer'])
    const raid = defs[2]!
    expect((raid.options ?? []).map((o) => o.name)).toEqual([SUBCOMMANDS.announce])
    expect(raid.default_member_permissions).toBe(String(PermissionFlagsBits.ManageEvents))
    expect(defs[0]!.default_member_permissions).toBeUndefined()
    for (const d of defs) {
      expect(d.name).toMatch(NAME_RE)
      expect(d.description.length).toBeGreaterThan(0)
      expect(d.description.length).toBeLessThanOrEqual(100)
      expect(JSON.stringify(d).length).toBeLessThan(8000)
      walkOptions(d.options as Option[] | undefined, (o) => {
        expect(o.name).toMatch(NAME_RE)
        expect(o.description.length).toBeLessThanOrEqual(100)
        expect(o.autocomplete && o.choices).toBeFalsy()
      })
    }
  })

  it('completes the character of /perso créer from the armory; class (9 French names) and spec are optional', () => {
    const create = (defs[1]!.options as Option[]).find((o) => o.name === SUBCOMMANDS.create)!
    const options = create.options ?? []
    expect(options.map((o) => o.name)).toEqual([OPTIONS.name, OPTIONS.class, OPTIONS.spec])
    expect(options.map((o) => o.required ?? false)).toEqual([true, false, false])
    const character = options[0]!
    expect(character).toMatchObject({ type: ApplicationCommandOptionType.String, autocomplete: true, min_length: 2 })
    // "Prénom Nom", 24 letters each, fits.
    expect(character.max_length).toBeGreaterThanOrEqual(24 + 1 + 24)
    const cls = options.find((o) => o.name === OPTIONS.class)!
    expect(cls.choices?.map((c) => c.name)).toEqual([
      'Guerrier',
      'Paladin',
      'Chasseur',
      'Voleur',
      'Prêtre',
      'Chaman',
      'Mage',
      'Démoniste',
      'Druide',
    ])
    expect(options.find((o) => o.name === OPTIONS.spec)?.autocomplete).toBe(true)
    const link = (defs[1]!.options as Option[]).find((o) => o.name === SUBCOMMANDS.link)!
    expect(link.options?.[0]).toMatchObject({ name: OPTIONS.name, type: ApplicationCommandOptionType.String, autocomplete: true })
  })

  it('re-registers only when the commands, the application or the server change', () => {
    // The shape before the armory: first name, class and spec required, surname optional.
    const before = commandDefinitions().map((d) =>
      d.name !== COMMANDS.perso
        ? d
        : {
            ...d,
            options: (d.options as Option[]).map((o) =>
              o.name !== SUBCOMMANDS.create
                ? o
                : {
                    ...o,
                    options: [
                      { type: 3, name: 'prénom', description: 'Prénom du perso, comme en jeu', required: true },
                      ...(o.options ?? []).map((x) => ({ ...x, required: true })),
                    ],
                  },
            ),
          },
    )
    expect(commandsHash('app', 'guild', before)).not.toBe(commandsHash('app', 'guild', defs))
    const a = commandsHash('app', 'guild', defs)
    expect(commandsHash('app', 'guild', commandDefinitions())).toBe(a)
    expect(commandsHash('app', 'other', defs)).not.toBe(a)
    expect(commandsHash('dev-app', 'guild', defs)).not.toBe(a)
    expect(commandsHash('app', 'guild', defs.slice(0, 2))).not.toBe(a)
  })
})

/** A line of the armory directory's suggestions. */
function suggestion(patch: Partial<ArmorySuggestion> = {}): ArmorySuggestion {
  return {
    name: 'Ysolde',
    surname: 'Brisetempête',
    class: 'MAGE',
    level: 30,
    inGuild: true,
    characterId: null,
    archived: false,
    source: 'guild',
    ...patch,
  }
}

describe('discord autocompletion', () => {
  it('shows the armory’s suggestions as "Prénom Nom · Classe · niv. 30 · guilde", valued by the name', () => {
    const none = () => null
    expect(suggestionChoices([suggestion()], none, '1')).toEqual([
      { name: 'Ysolde Brisetempête · Mage · niv. 30 · guilde', value: 'Ysolde Brisetempête' },
    ])
    // Raider.IO may not tell the class or the level; outside the guild, no marker.
    expect(
      suggestionChoices([suggestion({ class: null, level: null, inGuild: false, source: 'raiderio' })], none, '1'),
    ).toEqual([{ name: 'Ysolde Brisetempête', value: 'Ysolde Brisetempête' }])
    // The value is read back as the character's name.
    expect(parseFullName(suggestionChoices([suggestion()], none, '1')[0]!.value)).toEqual({ name: 'Ysolde', surname: 'Brisetempête' })
  })

  it('tells which suggestions are already in the roster, and whose', () => {
    const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
    const mine = repo.createCharacter({ name: 'Gaspard', surname: 'Lamebrune', class: 'ROGUE', spec: 'combat', discordUserId: '1' })
    const theirs = repo.createCharacter({ name: 'Ombeline', surname: 'Fendroc', class: 'PRIEST', spec: 'disc', discordUserId: '2' })
    const free = repo.createCharacter({ name: 'Ysolde', surname: 'Brisetempête', class: 'MAGE', spec: 'frost' })
    const lines = [mine, theirs, free].map((c: Character) =>
      suggestion({ name: c.name, surname: c.surname, class: c.class, level: null, inGuild: false, characterId: c.id, source: 'roster' }),
    )
    lines.push(suggestion({ name: 'Ludovic', surname: 'Cendrelame', class: 'WARLOCK', characterId: 999, archived: true, source: 'roster' }))
    expect(suggestionChoices(lines, (id) => repo.getCharacter(id), '1').map((c) => c.name)).toEqual([
      'Gaspard Lamebrune · Voleur · déjà à toi',
      'Ombeline Fendroc · Prêtre · lié à un autre compte',
      'Ysolde Brisetempête · Mage · déjà dans le roster',
      'Ludovic Cendrelame · Démoniste · niv. 30 · guilde · archivé',
    ])
  })

  it('answers at most 25 choices of at most 100 characters, without duplicates', () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      suggestion({ name: `Ysolde${String.fromCharCode(97 + (i % 26))}`, surname: `Brisetempête${String.fromCharCode(97 + Math.floor(i / 26))}` }),
    )
    const choices = suggestionChoices([suggestion(), suggestion({ source: 'raiderio' }), ...many], () => null, '1')
    expect(choices).toHaveLength(CHOICES_MAX)
    expect(choices.filter((c) => c.value === 'Ysolde Brisetempête')).toHaveLength(1)
    // Two names of 24 letters and every marker: the name is cut, never the value.
    const long = suggestion({ name: 'Aaaaaaaaaaaaaaaaaaaaaaaa', surname: 'Bbbbbbbbbbbbbbbbbbbbbbbb', class: 'WARLOCK', level: 60, characterId: 1 })
    const roster = { ...({} as Character), id: 1, discordUserId: '2', archived: false }
    const [cut] = suggestionChoices([long], () => roster, '1')
    expect(cut!.name.length).toBeLessThanOrEqual(CHOICE_TEXT_MAX)
    expect(cut!.value).toBe('Aaaaaaaaaaaaaaaaaaaaaaaa Bbbbbbbbbbbbbbbbbbbbbbbb')
    for (const c of [...choices, cut!]) {
      expect(c.name.length).toBeGreaterThan(0)
      expect(c.name.length).toBeLessThanOrEqual(CHOICE_TEXT_MAX)
      expect(String(c.value).length).toBeLessThanOrEqual(CHOICE_TEXT_MAX)
    }
  })

  it('puts the spec read in the talents first', () => {
    expect(specChoices('DRUID', '', 'bear')).toEqual([
      { name: 'Farouche (ours) · d’après ses talents', value: 'bear' },
      { name: 'Équilibre', value: 'balance' },
      { name: 'Farouche (félin)', value: 'feral' },
      { name: 'Restauration', value: 'rdruid' },
    ])
    // A spec of another class, or filtered out by the query, is not added.
    expect(specChoices('DRUID', 'resto', 'frost').map((c) => c.value)).toEqual(['rdruid'])
    expect(specChoices('DRUID', 'resto', 'bear').map((c) => c.value)).toEqual(['rdruid'])
  })

  it('filters specs by the chosen class', () => {
    expect(specChoices('WARRIOR', '').map((c) => c.value)).toEqual(['arms', 'fury', 'prot'])
    expect(specChoices('DRUID', 'our')).toEqual([{ name: 'Farouche (ours)', value: 'bear' }])
    const any = specChoices(null, 'prot')
    expect(any.map((c) => c.value)).toEqual(['prot', 'pprot'])
    expect(any[0]?.name).toBe('Protection (Guerrier)')
    expect(specChoices(null, '').length).toBe(25)
    expect(specChoices('NOPE', 'sacre').map((c) => c.value)).toEqual(['hpal', 'disc'])
  })

  it('lists upcoming raids and roster characters', () => {
    const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
    const ony = repo.createRaid({ title: 'Onyxia du mercredi', instance: 'ony', startsAt: '2026-12-09T19:30:00.000Z' })
    repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: '2026-12-10T19:30:00.000Z' })
    repo.setRaidDiscordMessage(ony.id, '1', '2')
    const raids = repo.listRaids({ scope: 'upcoming', now: new Date('2026-12-01T00:00:00Z') })
    const choices = raidChoices(raids, 'onyx', 'Europe/Paris')
    expect(choices).toEqual([{ name: 'Onyxia du mercredi · mer. 9 déc., 20:30 · déjà annoncé', value: String(ony.id) }])
    expect(raidChoices(raids, 'sommet', 'Europe/Paris').map((c) => c.name)).toEqual([expect.stringMatching(/^Hyjal · jeu\. 10 déc\./)])
    expect(findRaidOption(repo, String(ony.id))?.id).toBe(ony.id)

    const mine = repo.createCharacter({ name: 'Jaina', surname: 'Portvaillant', class: 'MAGE', spec: 'frost', discordUserId: '1' })
    const theirs = repo.createCharacter({ name: 'Thrall', class: 'SHAMAN', spec: 'ele', discordUserId: '2' })
    const free = repo.createCharacter({ name: 'Uther', class: 'PALADIN', spec: 'hpal' })
    expect(characterChoices([mine, theirs, free], '1')).toEqual([
      { name: 'Jaina Portvaillant · Mage · déjà à toi', value: String(mine.id) },
      { name: 'Thrall · Chaman · lié à un autre compte', value: String(theirs.id) },
      { name: 'Uther · Paladin', value: String(free.id) },
    ])
  })
})

describe('discord server setup', () => {
  it('asks exactly for the permissions the bot uses', () => {
    expect(INVITE_PERMISSIONS).toBe(17901423774720n)
    expect(INVITE_PERMISSIONS & PermissionFlagsBits.MentionEveryone).toBe(0n)
    expect(inviteUrl('123')).toBe(
      'https://discord.com/oauth2/authorize?client_id=123&scope=bot+applications.commands&permissions=17901423774720',
    )
  })

  it('serves the known server only, and the first one only when none is known', () => {
    const guilds = [{ id: 'a' }, { id: 'b' }]
    expect(pickGuild(guilds, 'b')?.id).toBe('b')
    // Gone from the known server: no replacement, the others may be strangers'.
    expect(pickGuild(guilds, 'gone')).toBeNull()
    expect(pickGuild(guilds, null)?.id).toBe('a')
    expect(pickGuild([], 'a')).toBeNull()
    expect(pickGuild([], null)).toBeNull()
  })

  it('sorts channels by category then position, and roles from the top', () => {
    const cat = (id: string, name: string, position: number) => ({ id, name, position })
    const raids = cat('10', 'Raids', 1)
    const general = cat('11', 'Général', 0)
    expect(
      sortChannels([
        { id: '5', name: 'inscriptions', position: 1, parent: raids },
        { id: '4', name: 'annonces', position: 0, parent: raids },
        { id: '3', name: 'discussion', position: 0, parent: general },
        { id: '2', name: 'bienvenue', position: 0, parent: null },
      ]),
    ).toEqual([
      { id: '2', name: 'bienvenue', parent: null },
      { id: '3', name: 'discussion', parent: 'Général' },
      { id: '4', name: 'annonces', parent: 'Raids' },
      { id: '5', name: 'inscriptions', parent: 'Raids' },
    ])
    expect(
      sortRoles([
        { id: '1', name: 'Membre', mentionable: false, position: 1 },
        { id: '2', name: 'Raideurs', mentionable: true, position: 3 },
        { id: '3', name: 'Officier', mentionable: false, position: 5 },
      ]).map((r) => r.name),
    ).toEqual(['Officier', 'Raideurs', 'Membre'])
  })
})
