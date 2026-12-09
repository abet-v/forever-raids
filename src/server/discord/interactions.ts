// Every interaction goes through one listener, routed by custom_id: buttons of announcements
// survive restarts. Each handler answers within Discord's 3 seconds (database work is
// synchronous and fast); a modal is always the first answer, never deferred. Only an armory
// lookup (new-character modal, /perso créer) defers: its answer then replaces "thinking…".

import {
  MessageFlags,
  type ButtonInteraction,
  type Interaction,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
} from 'discord.js'
import { isClassKey } from '../../shared/game/classes.ts'
import type { ArmoryLookup, Raid, SignupStatus } from '../../shared/types.ts'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts'
import { TtlCache } from '../gear/cache.ts'
import { systemClock } from '../gear/types.ts'
import type { UpsertSignupResult } from '../repo.ts'
import type { Announcer } from './announcer.ts'
import { describeError, userMessage } from './api-errors.ts'
import { armoryDirectory, fetchGearSoon, lookupCharacter } from './armory.ts'
import { handleAutocomplete, handleCommand } from './commands.ts'
import { log, type BotContext } from './context.ts'
import { decodeCustomId, type CustomId } from './ids.ts'
import { discordUserOf } from './member.ts'
import { lateModal, MODAL_FIELDS, newCharacterModal, type NewCharacterModalOptions } from './modals.ts'
import { CLOSED_MESSAGES, closedReason } from './render.ts'
import {
  answerEphemeral,
  characterReadyReply,
  classNeededReply,
  newCharacterIntro,
  notSignedUpReply,
  signupConfirmation,
  type ArmoryNotes,
} from './replies.ts'
import {
  changeRaidSpec,
  classForNewCharacter,
  defaultSpecFor,
  findUserSignup,
  INVALID_NAME_MESSAGE,
  nameFromArmory,
  parseCharacterName,
  pickCharacter,
  signUpWithLinkedCharacter,
  signUpWithNewCharacter,
  switchCharacter,
  type DiscordUser,
} from './signup.ts'

export interface InteractionDeps {
  ctx: BotContext
  announcer: Announcer
}

/** What the handlers share besides the deps: arrival times typed in a modal that has to come back. */
interface HandlerDeps extends InteractionDeps {
  /**
   * Arrival time typed in the new-character modal (status 'late'), per member and raid, while
   * they fix the name or pick the class: a custom_id (100 characters) cannot carry a 200-character
   * comment, and the modal must come back with it.
   */
  lateComments: TtlCache<string, string>
}

const EPHEMERAL = MessageFlags.Ephemeral
const GENERIC_ERROR = 'Ça n’a pas marché, réessaie dans un instant. Si ça continue, préviens un officier.'
export const OTHER_SERVER_MESSAGE = 'Ce bot sert un autre serveur.'
/** An arrival time waiting for the modal to come back is kept this long. */
const LATE_COMMENT_TTL_MS = 15 * 60_000

export function createInteractionHandler(base: InteractionDeps): (interaction: Interaction) => Promise<void> {
  const deps: HandlerDeps = {
    ...base,
    lateComments: new TtlCache<string, string>({ maxEntries: 500, ttlMs: LATE_COMMENT_TTL_MS, clock: systemClock }),
  }
  return async (interaction) => {
    try {
      // One server only. Elsewhere (a stranger's server, one served before that still has the
      // commands) nothing is shown or changed; autocompletion gets no choices (see reportError).
      const served = deps.ctx.guild()?.id
      if (!served || interaction.guildId !== served) throw new ForbiddenError(OTHER_SERVER_MESSAGE)
      if (interaction.isChatInputCommand()) await handleCommand(interaction, deps)
      else if (interaction.isAutocomplete()) await handleAutocomplete(interaction, deps)
      else if (interaction.isButton()) await handleButton(interaction, deps)
      else if (interaction.isStringSelectMenu()) await handleSelect(interaction, deps)
      else if (interaction.isModalSubmit()) await handleModal(interaction, deps)
    } catch (err) {
      await reportError(interaction, err)
    }
  }
}

const lateCommentKey = (userId: string, raidId: number) => `${userId}:${raidId}`

/** Shows the error to the member (ephemeral); unexpected ones are logged too. */
async function reportError(interaction: Interaction, err: unknown): Promise<void> {
  const known = userMessage(err)
  if (!known) log.error(`interaction ${interactionLabel(interaction)} failed: ${describeError(err)}`, err)
  try {
    if (interaction.isAutocomplete()) {
      if (!interaction.responded) await interaction.respond([])
      return
    }
    if (!interaction.isRepliable()) return
    const content = known ?? GENERIC_ERROR
    // Deferred with deferReply (commands, modals waiting for the armory): the error replaces "thinking…".
    if ((interaction.isChatInputCommand() || interaction.isModalSubmit()) && interaction.deferred && !interaction.replied)
      await interaction.editReply({ content })
    else if (interaction.deferred || interaction.replied) await interaction.followUp({ content, flags: EPHEMERAL })
    else await interaction.reply({ content, flags: EPHEMERAL })
  } catch (replyErr) {
    log.warn(`cannot show an error to ${interaction.user.id}: ${describeError(replyErr)}`)
  }
}

function interactionLabel(interaction: Interaction): string {
  if (interaction.isCommand() || interaction.isAutocomplete()) return `/${interaction.commandName}`
  if (interaction.isMessageComponent() || interaction.isModalSubmit()) return interaction.customId
  return 'unknown'
}

// ---------------------------------------------------------------------------
// helpers

/**
 * The raid of a click, refusing closed ones. Stale buttons (e.g. after downtime) get refreshed.
 * For a button of an announcement, messageId is the message clicked: raid ids are SQLite rowids,
 * reused after the latest raid is deleted, so a message that is not the raid's announcement
 * (one that survived its raid's deletion) must not sign anyone up to the new raid.
 */
function requireOpenRaid(deps: InteractionDeps, raidId: number, messageId?: string): Raid {
  const raid = deps.ctx.repo.getRaid(raidId)
  if (!raid) throw new NotFoundError('Ce raid n’existe plus.')
  if (messageId !== undefined && messageId !== raid.discordMessageId)
    throw new ConflictError('Cette annonce n’est plus valable : son raid a été supprimé. Inscris-toi depuis l’annonce en cours ou sur le site.')
  const closed = closedReason(raid, new Date())
  if (closed) {
    if (raid.discordMessageId) deps.announcer.schedule(raidId)
    throw new ConflictError(CLOSED_MESSAGES[closed])
  }
  return raid
}

/** Live updates for the site; the announcement follows through the bus as well. */
function notifySignup(deps: InteractionDeps, result: UpsertSignupResult): void {
  deps.ctx.bus.emit({ type: 'raid', raidId: result.signup.raidId })
  // The character signed up, and those whose sign-up it replaced, list this raid differently now.
  const characterIds = new Set([result.signup.characterId, ...result.replaced.map((s) => s.characterId)])
  for (const characterId of characterIds) deps.ctx.bus.emit({ type: 'character', characterId })
}

function confirmation(deps: InteractionDeps, raid: Raid, result: UpsertSignupResult, user: DiscordUser, intro?: string) {
  return signupConfirmation({
    raid,
    signup: result.signup,
    characters: deps.ctx.repo.findCharactersByDiscordUser(user.id),
    replaced: result.replaced,
    emojis: deps.ctx.emojis(),
    intro,
  })
}

function textField(i: ModalSubmitInteraction, id: string): string {
  try {
    return i.fields.getTextInputValue(id)
  } catch {
    return ''
  }
}

function selectField(i: ModalSubmitInteraction, id: string): string | null {
  try {
    return i.fields.getStringSelectValues(id)[0] ?? null
  } catch {
    return null
  }
}

/**
 * The new-character modal leaves the class optional when the armory can give it. A late member
 * shown it again gets back the arrival time they typed.
 */
function newCharacterModalOptions(
  deps: HandlerDeps,
  args: { userId: string; raidId: number; status: SignupStatus | null; prefill?: NewCharacterModalOptions['prefill'] },
): NewCharacterModalOptions {
  const comment = args.status === 'late' ? (deps.lateComments.get(lateCommentKey(args.userId, args.raidId)) ?? null) : null
  return { classOptional: armoryDirectory(deps.ctx) != null, prefill: args.prefill ?? null, comment }
}

// ---------------------------------------------------------------------------
// buttons of the announcement

async function handleButton(i: ButtonInteraction, deps: HandlerDeps): Promise<void> {
  const id = decodeCustomId(i.customId)
  if (id?.kind === 'status') return statusClicked(i, id.raidId, id.status, deps)
  if (id?.kind === 'manage') return manageClicked(i, id.raidId, deps)
  if (id?.kind === 'newCharacterRetry') return newCharacterRetryClicked(i, id, deps)
  await i.reply({ content: 'Ce bouton n’est plus valide.', flags: EPHEMERAL })
}

async function statusClicked(i: ButtonInteraction, raidId: number, status: SignupStatus, deps: HandlerDeps): Promise<void> {
  const { repo } = deps.ctx
  const raid = requireOpenRaid(deps, raidId, i.message.id)
  const user = discordUserOf(i)
  if (repo.findCharactersByDiscordUser(user.id).length === 0) {
    const options = newCharacterModalOptions(deps, { userId: user.id, raidId, status })
    await i.showModal(newCharacterModal(raid, status, deps.ctx.emojis(), options))
    return
  }
  if (status === 'late') {
    const current = findUserSignup(repo.listSignups(raidId), user.id)
    await i.showModal(lateModal(raid, current?.status === 'late' ? current.comment : null))
    return
  }
  const result = signUpWithLinkedCharacter(repo, raidId, status, user)
  notifySignup(deps, result)
  await i.reply({ ...confirmation(deps, raid, result, user), flags: EPHEMERAL })
}

async function manageClicked(i: ButtonInteraction, raidId: number, deps: HandlerDeps): Promise<void> {
  const { repo } = deps.ctx
  const raid = requireOpenRaid(deps, raidId, i.message.id)
  const user = discordUserOf(i)
  const characters = repo.findCharactersByDiscordUser(user.id)
  if (characters.length === 0) {
    const options = newCharacterModalOptions(deps, { userId: user.id, raidId, status: null })
    await i.showModal(newCharacterModal(raid, null, deps.ctx.emojis(), options))
    return
  }
  const signups = repo.listSignups(raidId)
  const signup = findUserSignup(signups, user.id)
  if (!signup) {
    const character = pickCharacter(characters, signups, repo.lastSignupCharacterId(user.id)) ?? characters[0]!
    await i.reply({ ...notSignedUpReply(raid, character), flags: EPHEMERAL })
    return
  }
  await i.reply({
    ...signupConfirmation({ raid, signup, characters, emojis: deps.ctx.emojis() }),
    flags: EPHEMERAL,
  })
}

/**
 * Button under the answer to the modal when the armory gave no class: the modal again, names
 * (and a late member's arrival time) filled in.
 */
async function newCharacterRetryClicked(
  i: ButtonInteraction,
  id: Extract<CustomId, { kind: 'newCharacterRetry' }>,
  deps: HandlerDeps,
): Promise<void> {
  // Without a status the modal only sets up the character (see newCharacterSubmitted): a raid
  // closed meanwhile does not matter, and that modal has a title of its own.
  const raid = id.status ? requireOpenRaid(deps, id.raidId) : { id: id.raidId, title: '' }
  const user = discordUserOf(i)
  if (deps.ctx.repo.findCharactersByDiscordUser(user.id).length > 0) {
    await i.reply({ content: 'Un perso est déjà lié à ton compte : choisis ton statut avec les boutons de l’annonce.', flags: EPHEMERAL })
    return
  }
  const prefill = { name: id.name, surname: id.surname }
  const options = newCharacterModalOptions(deps, { userId: user.id, raidId: id.raidId, status: id.status, prefill })
  await i.showModal(newCharacterModal(raid, id.status, deps.ctx.emojis(), options))
}

// ---------------------------------------------------------------------------
// selects of the confirmation

async function handleSelect(i: StringSelectMenuInteraction, deps: InteractionDeps): Promise<void> {
  const id = decodeCustomId(i.customId)
  if (id?.kind !== 'switchCharacter' && id?.kind !== 'raidSpec') {
    await i.reply({ content: 'Ce menu n’est plus valide.', flags: EPHEMERAL })
    return
  }
  const raid = requireOpenRaid(deps, id.raidId)
  const user = discordUserOf(i)
  const value = i.values[0] ?? ''
  const result =
    id.kind === 'switchCharacter'
      ? switchCharacter(deps.ctx.repo, raid.id, Number(value), user)
      : changeRaidSpec(deps.ctx.repo, raid.id, value, user)
  notifySignup(deps, result)
  await i.update(confirmation(deps, raid, result, user))
}

// ---------------------------------------------------------------------------
// modals

async function handleModal(i: ModalSubmitInteraction, deps: HandlerDeps): Promise<void> {
  const id = decodeCustomId(i.customId)
  if (id?.kind === 'newCharacter') return newCharacterSubmitted(i, id.raidId, id.status, deps)
  if (id?.kind === 'late') return lateSubmitted(i, id.raidId, deps)
  await i.reply({ content: 'Ce formulaire n’est plus valide.', flags: EPHEMERAL })
}

async function newCharacterSubmitted(
  i: ModalSubmitInteraction,
  raidId: number,
  status: SignupStatus | null,
  deps: HandlerDeps,
): Promise<void> {
  const { repo, bus } = deps.ctx
  // Without a status the modal only sets up the character: the raid may have closed meanwhile.
  const raid = status ? requireOpenRaid(deps, raidId) : null
  const typed = parseCharacterName(textField(i, MODAL_FIELDS.firstName), textField(i, MODAL_FIELDS.surname))
  if (!typed) throw new ValidationError(INVALID_NAME_MESSAGE)
  const picked = selectField(i, MODAL_FIELDS.class)
  const comment = status === 'late' ? textField(i, MODAL_FIELDS.comment).trim() || null : undefined
  const user = discordUserOf(i)
  const directory = armoryDirectory(deps.ctx)
  // A character already in the roster has its class there: no need to ask the armory.
  const known = typed.surname ? repo.findCharacterByName(typed.name, typed.surname) : null
  let lookup: ArmoryLookup | null = null
  if (directory && typed.surname && !known) {
    // Discord allows 3 s for the first answer; the armory may need more.
    await i.deferReply({ flags: EPHEMERAL })
    lookup = await lookupCharacter(directory, typed.name, typed.surname)
  }
  const outcome = classForNewCharacter(lookup, isClassKey(picked) ? picked : (known?.class ?? null))
  if (outcome.kind === 'refused') throw new ConflictError(outcome.message)
  const commentKey = lateCommentKey(user.id, raidId)
  if (outcome.kind === 'classNeeded') {
    // Without the armory the modal requires the class: only an outdated modal gets here.
    if (!directory) throw new ValidationError('Choisis ta classe dans la liste.')
    // The modal comes back (button below, or the announcement's): with the arrival time typed
    // (emptied on purpose: forgotten).
    if (status === 'late') {
      if (comment) deps.lateComments.set(commentKey, comment)
      else deps.lateComments.delete(commentKey)
    }
    await answerEphemeral(i, classNeededReply({ raidId, status, name: typed, lookup }))
    return
  }
  const result = signUpWithNewCharacter(
    repo,
    { raidId, status, name: nameFromArmory(typed, outcome.armory), class: outcome.class, armory: outcome.armory, comment },
    user,
  )
  deps.lateComments.delete(commentKey)
  const { character, created } = result
  if (created) fetchGearSoon(deps.ctx, character.id)
  const notes: ArmoryNotes = { replacedClass: outcome.replaced, notFound: lookup?.status === 'not_found' }
  const specFromArmory = created && defaultSpecFor(character.class, outcome.armory).fromArmory
  if (!raid || !result.signup) {
    bus.emit({ type: 'character', characterId: character.id })
    await answerEphemeral(i, { content: characterReadyReply(character, created, { specFromArmory, notes }) })
    return
  }
  notifySignup(deps, result.signup)
  const intro = newCharacterIntro(character, created, { specFromArmory, notes })
  await answerEphemeral(i, confirmation(deps, raid, result.signup, user, intro))
}

async function lateSubmitted(i: ModalSubmitInteraction, raidId: number, deps: InteractionDeps): Promise<void> {
  const raid = requireOpenRaid(deps, raidId)
  const user = discordUserOf(i)
  const comment = textField(i, MODAL_FIELDS.comment).trim() || null
  const result = signUpWithLinkedCharacter(deps.ctx.repo, raidId, 'late', user, comment)
  notifySignup(deps, result)
  await i.reply({ ...confirmation(deps, raid, result, user), flags: EPHEMERAL })
}
