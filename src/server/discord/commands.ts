// Slash commands (French, guild-scoped): /raids, /perso voir|lier|créer, /raid annoncer.
// They are registered on ready only when their JSON changed, to stay far from Discord's daily
// limit on command creations. /perso créer finds the character in the armory while it is typed,
// and takes its class from there: the class option only serves characters the armory does not know.

import crypto from 'node:crypto'
import {
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
  type ApplicationCommandOptionChoiceData,
  type AutocompleteInteraction,
  type ChatInputCommandInteraction,
  type Guild,
  type RESTPostAPIChatInputApplicationCommandsJSONBody,
} from 'discord.js'
import { CLASS_LIST, isClassKey } from '../../shared/game/classes.ts'
import { SPEC_LIST } from '../../shared/game/specs.ts'
import type { ArmoryLookup, ArmorySuggestion, Character, Raid, Signup, SpecKey } from '../../shared/types.ts'
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts'
import { displayName, nameKey, parseFullName } from '../names.ts'
import type { Repo } from '../repo.ts'
import type { Announcer } from './announcer.ts'
import { armoryDirectory, AUTOCOMPLETE_BUDGET_MS, fetchGearSoon, lookupCharacter, suggestCharacters } from './armory.ts'
import type { BotContext } from './context.ts'
import { className, classSpecLabel, inlineText, instanceName, searchKey, shortDateTime, truncate } from './format.ts'
import { discordUserOf } from './member.ts'
import { answerEphemeral, charactersReply, createdCharacterReply, upcomingRaidsReply } from './replies.ts'
import {
  actorOf,
  classForNewCharacter,
  createCharacterForUser,
  existingCharacterMessage,
  findUserSignup,
  INVALID_NAME_MESSAGE,
  linkRosterCharacter,
  nameFromArmory,
  type DiscordUser,
  type ParsedName,
} from './signup.ts'

export const COMMANDS = { raids: 'raids', perso: 'perso', raid: 'raid' } as const
export const SUBCOMMANDS = { show: 'voir', link: 'lier', create: 'créer', announce: 'annoncer' } as const
export const OPTIONS = { name: 'nom', class: 'classe', spec: 'spé', raid: 'raid' } as const

/** Autocompletion answers hold at most 25 choices, names and values of at most 100 characters. */
export const CHOICES_MAX = 25
export const CHOICE_TEXT_MAX = 100

/** Setting holding the hash of the last registered command set. */
export const COMMANDS_HASH_SETTING = 'discordCommandsHash'

export function commandDefinitions(): RESTPostAPIChatInputApplicationCommandsJSONBody[] {
  const raids = new SlashCommandBuilder()
    .setName(COMMANDS.raids)
    .setDescription('Les prochains raids, avec ton inscription')
  const perso = new SlashCommandBuilder()
    .setName(COMMANDS.perso)
    .setDescription('Tes persos liés à ton compte Discord')
    .addSubcommand((sub) => sub.setName(SUBCOMMANDS.show).setDescription('Affiche tes persos liés'))
    .addSubcommand((sub) =>
      sub
        .setName(SUBCOMMANDS.link)
        .setDescription('Lie un perso du roster à ton compte')
        .addStringOption((o) =>
          o.setName(OPTIONS.name).setDescription('Ton perso dans le roster').setRequired(true).setAutocomplete(true).setMaxLength(60),
        ),
    )
    .addSubcommand((sub) =>
      sub
        .setName(SUBCOMMANDS.create)
        .setDescription('Ajoute ton perso au roster, lié à ton compte : l’armurerie donne sa classe')
        .addStringOption((o) =>
          o
            .setName(OPTIONS.name)
            .setDescription('Prénom et nom de famille du perso : tape le début, puis choisis-le dans la liste')
            .setRequired(true)
            .setAutocomplete(true)
            .setMinLength(2)
            .setMaxLength(60),
        )
        .addStringOption((o) =>
          o
            .setName(OPTIONS.class)
            .setDescription('Seulement si l’armurerie ne connaît pas le perso')
            .addChoices(...CLASS_LIST.map((c) => ({ name: c.nameFr, value: c.key }))),
        )
        .addStringOption((o) =>
          o
            .setName(OPTIONS.spec)
            .setDescription('Spé jouée en raid ; par défaut celle de ses talents dans l’armurerie')
            .setAutocomplete(true)
            .setMaxLength(40),
        ),
    )
  const raid = new SlashCommandBuilder()
    .setName(COMMANDS.raid)
    .setDescription('Outils de raid pour les officiers')
    .setDefaultMemberPermissions(PermissionFlagsBits.ManageEvents)
    .addSubcommand((sub) =>
      sub
        .setName(SUBCOMMANDS.announce)
        .setDescription('Publie ou met à jour l’annonce d’un raid')
        .addStringOption((o) => o.setName(OPTIONS.raid).setDescription('Le raid à annoncer').setRequired(true).setAutocomplete(true)),
    )
  return [raids.toJSON(), perso.toJSON(), raid.toJSON()]
}

/** Changes with the commands, the application and the server: any of them needs a new registration. */
export function commandsHash(applicationId: string, guildId: string, commands: readonly unknown[]): string {
  return crypto.createHash('sha256').update(JSON.stringify({ applicationId, guildId, commands })).digest('hex')
}

/** Bulk-overwrites the server's commands when they changed. Returns true when it registered them. */
export async function registerCommands(guild: Guild, repo: Repo): Promise<boolean> {
  const commands = commandDefinitions()
  const hash = commandsHash(guild.client.application.id, guild.id, commands)
  if (repo.getSetting(COMMANDS_HASH_SETTING) === hash) return false
  await guild.commands.set(commands)
  repo.setSetting(COMMANDS_HASH_SETTING, hash)
  return true
}

// ---------------------------------------------------------------------------
// autocompletion (at most 25 choices, names up to 100 characters)

export function characterChoices(characters: readonly Character[], userId: string): ApplicationCommandOptionChoiceData<string>[] {
  return characters.slice(0, 25).map((c) => {
    const owner = !c.discordUserId ? '' : c.discordUserId === userId ? ' · déjà à toi' : ' · lié à un autre compte'
    return { name: truncate(`${displayName(c)} · ${className(c.class)}${owner}`, 100), value: String(c.id) }
  })
}

/** Specs of the class (all of them without one); detected, the spec read in the talents, comes first. */
export function specChoices(cls: string | null, query: string, detected: SpecKey | null = null): ApplicationCommandOptionChoiceData<string>[] {
  const known = isClassKey(cls) ? cls : null
  const q = searchKey(query)
  const specs = SPEC_LIST.filter((s) => !known || s.class === known).filter(
    (s) =>
      !q ||
      searchKey(s.nameFr).includes(q) ||
      searchKey(s.nameEn).includes(q) ||
      (!known && searchKey(className(s.class)).includes(q)),
  )
  const first = known && detected ? specs.filter((s) => s.key === detected) : []
  return [...first, ...specs.filter((s) => !first.includes(s))]
    .slice(0, CHOICES_MAX)
    .map((s) => ({
      name: known ? `${s.nameFr}${first.includes(s) ? ' · d’après ses talents' : ''}` : `${s.nameFr} (${className(s.class)})`,
      value: s.key,
    }))
}

/** Where a suggestion stands in the roster, for a member about to create it. */
function rosterMark(s: ArmorySuggestion, character: Character | null, userId: string): string | null {
  if (s.characterId == null) return null
  if (s.archived || character?.archived) return 'archivé'
  if (character?.discordUserId === userId) return 'déjà à toi'
  if (character?.discordUserId) return 'lié à un autre compte'
  return 'déjà dans le roster'
}

/**
 * Choices of the character option of /perso créer: "Prénom Nom · Classe · niv. 30 · guilde", then
 * where it stands in the roster. The value is the name, read back by parseFullName.
 */
export function suggestionChoices(
  suggestions: readonly ArmorySuggestion[],
  characterById: (id: number) => Character | null,
  userId: string,
): ApplicationCommandOptionChoiceData<string>[] {
  const seen = new Set<string>()
  const choices: ApplicationCommandOptionChoiceData<string>[] = []
  for (const s of suggestions) {
    if (choices.length >= CHOICES_MAX) break
    const value = displayName(s)
    const key = nameKey(s.name, s.surname)
    if (!value.trim() || value.length > CHOICE_TEXT_MAX || seen.has(key)) continue
    seen.add(key)
    const parts = [value]
    if (s.class) parts.push(className(s.class))
    if (s.level != null) parts.push(`niv. ${s.level}`)
    if (s.inGuild) parts.push('guilde')
    const mark = rosterMark(s, s.characterId == null ? null : characterById(s.characterId), userId)
    if (mark) parts.push(mark)
    choices.push({ name: truncate(parts.join(' · '), CHOICE_TEXT_MAX), value })
  }
  return choices
}

/** Roster characters as suggestions: what the bot can offer alone, when the directory is slow or absent. */
function rosterSuggestions(repo: Repo, query: string): ArmorySuggestion[] {
  // Names are keyed "prénom-nom": "Prénom No" typed must look for "prénom-no".
  return repo.searchCharacters(query.trim().replace(/\s+/g, '-'), CHOICES_MAX).map((c) => ({
    name: c.name,
    surname: c.surname,
    class: c.class,
    level: c.level,
    inGuild: false,
    characterId: c.id,
    archived: c.archived,
    source: 'roster',
  }))
}

/** Characters for /perso créer while the member types: the directory's suggestions, else the roster's alone. */
export async function newCharacterChoices(ctx: BotContext, query: string, userId: string): Promise<ApplicationCommandOptionChoiceData<string>[]> {
  const q = query.trim()
  // The directory needs two letters; one letter would match half the region anyway.
  if (searchKey(q).length < 2) return []
  const directory = ctx.gear()?.directory
  const suggestions = directory ? await suggestCharacters(directory, q, CHOICES_MAX) : null
  // The directory lists the roster first: with nothing (or no answer in time), the roster alone is checked.
  const lines = suggestions?.length ? suggestions : rosterSuggestions(ctx.repo, q)
  return suggestionChoices(lines, (id) => ctx.repo.getCharacter(id), userId)
}

/**
 * Specs for /perso créer: those of the class option, else of the class the armory gives the
 * character typed (its talents' spec first), else all of them when the armory is slow or silent.
 */
export async function newCharacterSpecChoices(
  ctx: BotContext,
  options: { className: string | null; character: string | null },
  query: string,
): Promise<ApplicationCommandOptionChoiceData<string>[]> {
  if (isClassKey(options.className)) return specChoices(options.className, query)
  const typed = parseFullName(options.character ?? '')
  const directory = armoryDirectory(ctx)
  if (directory && typed?.surname) {
    const lookup = await lookupCharacter(directory, typed.name, typed.surname, { ms: AUTOCOMPLETE_BUDGET_MS, quiet: true })
    if (lookup.status === 'found' && isClassKey(lookup.character.class))
      return specChoices(lookup.character.class, query, lookup.character.detectedSpec)
  }
  return specChoices(null, query)
}

export function raidChoices(raids: readonly Raid[], query: string, timeZone: string): ApplicationCommandOptionChoiceData<string>[] {
  const q = searchKey(query)
  return raids
    .filter((r) => !q || searchKey(r.title).includes(q) || searchKey(instanceName(r.instance)).includes(q))
    .slice(0, 25)
    .map((r) => ({
      name: truncate(`${r.title} · ${shortDateTime(r.startsAt, timeZone)}${r.discordMessageId ? ' · déjà annoncé' : ''}`, 100),
      value: String(r.id),
    }))
}

/** Raid from an autocomplete value (its id), or an upcoming raid whose title was typed exactly. */
export function findRaidOption(repo: Repo, value: string): Raid | null {
  const v = value.trim()
  if (/^\d{1,12}$/.test(v)) return repo.getRaid(Number(v))
  const q = searchKey(v)
  const matches = repo.listRaids({ scope: 'upcoming', limit: 100 }).filter((r) => searchKey(r.title) === q)
  return matches.length === 1 ? (matches[0] ?? null) : null
}

// ---------------------------------------------------------------------------
// handlers

export interface CommandDeps {
  ctx: BotContext
  announcer: Announcer
}

const EPHEMERAL = MessageFlags.Ephemeral

/** Answers within Discord's 3 s: the armory gets AUTOCOMPLETE_BUDGET_MS of it, then fewer choices are shown. */
export async function handleAutocomplete(i: AutocompleteInteraction, { ctx }: CommandDeps): Promise<void> {
  const { repo, config } = ctx
  const focused = i.options.getFocused(true)
  const query = String(focused.value)
  const sub = i.commandName === COMMANDS.perso ? i.options.getSubcommand(false) : null
  let choices: ApplicationCommandOptionChoiceData<string>[] = []
  if (sub === SUBCOMMANDS.link && focused.name === OPTIONS.name) choices = characterChoices(repo.searchCharacters(query, 25), i.user.id)
  else if (sub === SUBCOMMANDS.create && focused.name === OPTIONS.name) choices = await newCharacterChoices(ctx, query, i.user.id)
  else if (i.commandName === COMMANDS.perso && focused.name === OPTIONS.spec)
    choices = await newCharacterSpecChoices(
      ctx,
      { className: i.options.getString(OPTIONS.class), character: i.options.getString(OPTIONS.name) },
      query,
    )
  else if (i.commandName === COMMANDS.raid && focused.name === OPTIONS.raid)
    choices = raidChoices(repo.listRaids({ scope: 'upcoming', limit: 100 }), query, config.timezone)
  await i.respond(choices.slice(0, CHOICES_MAX))
}

export async function handleCommand(i: ChatInputCommandInteraction, deps: CommandDeps): Promise<void> {
  switch (i.commandName) {
    case COMMANDS.raids:
      return raidsCommand(i, deps)
    case COMMANDS.perso:
      return persoCommand(i, deps)
    case COMMANDS.raid:
      return raidCommand(i, deps)
    default:
      await i.reply({ content: 'Commande inconnue : elle a peut-être été retirée.', flags: EPHEMERAL })
  }
}

async function raidsCommand(i: ChatInputCommandInteraction, { ctx }: CommandDeps): Promise<void> {
  const { repo, config } = ctx
  const raids = repo.listRaids({ scope: 'upcoming', limit: 10 })
  const mine = new Map<number, Signup>()
  for (const raid of raids) {
    const signup = findUserSignup(repo.listSignups(raid.id), i.user.id)
    if (signup) mine.set(raid.id, signup)
  }
  const hasCharacters = repo.findCharactersByDiscordUser(i.user.id).length > 0
  await i.reply({
    content: upcomingRaidsReply({ raids, mine, hasCharacters, publicUrl: config.publicUrl }),
    flags: EPHEMERAL | MessageFlags.SuppressEmbeds,
  })
}

async function persoCommand(i: ChatInputCommandInteraction, { ctx }: CommandDeps): Promise<void> {
  const { repo, bus, config } = ctx
  const user = discordUserOf(i)
  const sub = i.options.getSubcommand()
  if (sub === SUBCOMMANDS.show) {
    await i.reply({
      content: charactersReply(repo.findCharactersByDiscordUser(user.id), ctx.emojis(), config.publicUrl),
      flags: EPHEMERAL | MessageFlags.SuppressEmbeds,
    })
    return
  }
  if (sub === SUBCOMMANDS.link) {
    const { character, changed } = linkRosterCharacter(repo, i.options.getString(OPTIONS.name, true), user)
    if (changed) bus.emit({ type: 'character', characterId: character.id })
    const who = `**${inlineText(displayName(character), 60)}** (${classSpecLabel(character.class, character.spec)})`
    await i.reply({
      content: changed ? `${who} est maintenant lié à ton compte.` : `${who} est déjà lié à ton compte.`,
      flags: EPHEMERAL,
    })
    return
  }
  if (sub === SUBCOMMANDS.create) return persoCreate(i, ctx, user)
  await i.reply({ content: 'Sous-commande inconnue.', flags: EPHEMERAL })
}

/** Why /perso créer needs the class option: the armory was not asked, or does not give the class. */
function classNeededMessage(typed: ParsedName, lookup: ArmoryLookup | null, armory: boolean): string {
  const option = `l’option ${OPTIONS.class}`
  if (!armory) return `Indique la classe du perso avec ${option}.`
  if (!typed.surname)
    return `Sans nom de famille, l’armurerie ne peut pas retrouver ce perso : ajoute-le, ou indique sa classe avec ${option}.`
  // The directory's own explanation first (it says when to try again), then what to do.
  const lines =
    lookup?.status === 'unavailable'
      ? [lookup.message, `En attendant, indique la classe du perso avec ${option}.`]
      : [
          lookup?.status === 'not_found' ? lookup.message : 'L’armurerie ne connaît pas ce perso.',
          `Corrige le nom (accents compris), ou indique sa classe avec ${option}.`,
        ]
  return lines.filter(Boolean).join('\n')
}

/** /perso créer: the armory gives the class (and spec) when it knows the character. */
async function persoCreate(i: ChatInputCommandInteraction, ctx: BotContext, user: DiscordUser): Promise<void> {
  const { repo, bus } = ctx
  const typed = parseFullName(i.options.getString(OPTIONS.name, true))
  if (!typed) throw new ValidationError(INVALID_NAME_MESSAGE)
  const picked = i.options.getString(OPTIONS.class)
  if (picked != null && !isClassKey(picked)) throw new ValidationError('Classe inconnue.')
  // Already in the roster under that exact name: it cannot be created twice, whatever the armory
  // says, so say it before asking for anything (a class, a surname).
  const existing = repo.findCharacterByExactName(typed.name, typed.surname)
  if (existing) throw new ConflictError(existingCharacterMessage(existing, user.id))
  const directory = armoryDirectory(ctx)
  let lookup: ArmoryLookup | null = null
  if (directory && typed.surname) {
    // Discord allows 3 s for the first answer; the armory may need more.
    await i.deferReply({ flags: EPHEMERAL })
    lookup = await lookupCharacter(directory, typed.name, typed.surname)
  }
  const outcome = classForNewCharacter(lookup, picked)
  if (outcome.kind === 'refused') throw new ConflictError(outcome.message)
  if (outcome.kind === 'classNeeded') throw new ValidationError(classNeededMessage(typed, lookup, directory != null))
  const name = nameFromArmory(typed, outcome.armory)
  // The armory's spelling (accents) may be one the roster already has.
  const respelled = nameKey(name.name, name.surname) !== nameKey(typed.name, typed.surname)
  const spelled = respelled ? repo.findCharacterByExactName(name.name, name.surname) : null
  if (spelled) throw new ConflictError(existingCharacterMessage(spelled, user.id))
  const created = createCharacterForUser(
    repo,
    { name, class: outcome.class, spec: i.options.getString(OPTIONS.spec), armory: outcome.armory },
    user,
  )
  bus.emit({ type: 'character', characterId: created.character.id })
  fetchGearSoon(ctx, created.character.id)
  const notes = { replacedClass: outcome.replaced, notFound: lookup?.status === 'not_found' }
  await answerEphemeral(i, { content: createdCharacterReply(created, notes) })
}

async function raidCommand(i: ChatInputCommandInteraction, { ctx, announcer }: CommandDeps): Promise<void> {
  if (i.options.getSubcommand() !== SUBCOMMANDS.announce) {
    await i.reply({ content: 'Sous-commande inconnue.', flags: EPHEMERAL })
    return
  }
  const raid = findRaidOption(ctx.repo, i.options.getString(OPTIONS.raid, true))
  if (!raid) throw new NotFoundError('Raid introuvable : choisis-le dans la liste proposée.')
  // Posting, opening the thread and the event can take more than the 3 s allowed to answer.
  await i.deferReply({ flags: EPHEMERAL })
  const { url } = await announcer.announce(raid.id)
  const updated = raid.discordMessageId != null && ctx.repo.getRaid(raid.id)?.discordMessageId === raid.discordMessageId
  // The officers' journal on the site has a line for this action.
  ctx.repo.audit(actorOf(i.user.id), 'raid.announce', { raidId: raid.id })
  const verb = updated ? 'Annonce mise à jour' : 'Annonce publiée'
  await i.editReply({ content: url ? `${verb} : ${url}` : `${verb}.` })
}
