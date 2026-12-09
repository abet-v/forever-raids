// Ephemeral answers: sign-up confirmation (with its selects), new characters, /raids and
// /perso voir. Plain message content (2000 characters), no Components V2: these are short and
// personal.

import {
  ButtonStyle,
  ComponentType,
  MessageFlags,
  type APIActionRowComponent,
  type APIButtonComponent,
  type APISelectMenuOption,
  type APIStringSelectComponent,
  type InteractionEditReplyOptions,
  type InteractionReplyOptions,
} from 'discord.js'
import { specsOfClass } from '../../shared/game/specs.ts'
import { ROLE_LABELS, STATUS_ACTIONS, STATUS_LABELS } from '../../shared/labels.ts'
import type { ArmoryLookup, Character, ClassKey, Raid, RaidSummary, Signup, SignupStatus } from '../../shared/types.ts'
import { displayName } from '../names.ts'
import { classEmojiMarkup, classEmojiPartial, type ClassEmojis } from './emojis.ts'
import {
  characterUrl,
  className,
  classSpecLabel,
  discordTime,
  inlineText,
  instanceName,
  raidUrl,
  specName,
  truncate,
} from './format.ts'
import { CUSTOM_ID_MAX, encodeCustomId } from './ids.ts'
import type { CreatedCharacter, ParsedName } from './signup.ts'

export const CONTENT_MAX = 2000

export interface EphemeralReply {
  content: string
  components: APIActionRowComponent<APIStringSelectComponent>[]
}

function selectRow(select: Omit<APIStringSelectComponent, 'type'>): APIActionRowComponent<APIStringSelectComponent> {
  return { type: ComponentType.ActionRow, components: [{ type: ComponentType.StringSelect, ...select }] }
}

/** "Arthas Menethil" in bold, escaped. */
function boldName(c: Pick<Character, 'name' | 'surname'>): string {
  return `**${inlineText(displayName(c), 60)}**`
}

export function characterSelectRow(raidId: number, characters: readonly Character[], currentId: number, emojis: ClassEmojis) {
  const options: APISelectMenuOption[] = characters.slice(0, 25).map((c) => {
    const emoji = classEmojiPartial(emojis, c.class)
    return {
      label: truncate(displayName(c), 100),
      value: String(c.id),
      description: truncate(`${classSpecLabel(c.class, c.spec)}${c.id === currentId ? ' · inscrit' : ''}`, 100),
      ...(emoji ? { emoji } : {}),
    }
  })
  return selectRow({
    custom_id: encodeCustomId({ kind: 'switchCharacter', raidId }),
    placeholder: 'Changer de perso',
    min_values: 1,
    max_values: 1,
    options,
  })
}

export function specSelectRow(raidId: number, signup: Signup) {
  const options: APISelectMenuOption[] = specsOfClass(signup.character.class).map((s) => ({
    label: s.nameFr,
    value: s.key,
    description: `${ROLE_LABELS[s.role]}${s.key === signup.spec ? ' · actuelle' : ''}`,
  }))
  return selectRow({
    custom_id: encodeCustomId({ kind: 'raidSpec', raidId }),
    placeholder: 'Spé pour ce raid',
    min_values: 1,
    max_values: 1,
    options,
  })
}

/** "Inscrit : Arthas (Paladin Sacré) — Je viens", the raid, and selects to change character or spec. */
export function signupConfirmation(args: {
  raid: Raid
  signup: Signup
  /** The member's linked characters, for the character select. */
  characters: readonly Character[]
  replaced?: readonly Signup[]
  emojis: ClassEmojis
  /** Line shown first, e.g. when the character was just created. */
  intro?: string
}): EphemeralReply {
  const { raid, signup } = args
  const lines: string[] = []
  if (args.intro) lines.push(args.intro)
  lines.push(
    `Inscrit : ${boldName(signup.character)} (${classSpecLabel(signup.character.class, signup.spec)}) — ${STATUS_ACTIONS[signup.status]}`,
  )
  lines.push(`**${inlineText(raid.title, 120)}** · ${discordTime(raid.startsAt, 'F')} (${discordTime(raid.startsAt, 'R')})`)
  if (signup.status === 'late' && signup.comment) lines.push(`Arrivée : ${inlineText(signup.comment, 100)}`)
  for (const r of args.replaced ?? [])
    lines.push(`${boldName(r.character)} n’est plus inscrit à ce raid : un seul perso par compte.`)
  const components = [] as EphemeralReply['components']
  const severalCharacters = args.characters.length > 1
  if (severalCharacters) components.push(characterSelectRow(raid.id, args.characters, signup.characterId, args.emojis))
  components.push(specSelectRow(raid.id, signup))
  lines.push(severalCharacters ? '-# Tu peux changer de perso ou de spé ci-dessous.' : '-# Tu peux changer de spé ci-dessous.')
  return { content: truncate(lines.join('\n'), CONTENT_MAX), components }
}

/** "Perso / spé" clicked by a member who has not chosen a status yet. */
export function notSignedUpReply(raid: Raid, character: Character): EphemeralReply {
  return {
    content: [
      `Tu n’es pas encore inscrit à **${inlineText(raid.title, 120)}** : choisis ton statut avec les boutons de l’annonce.`,
      `Perso utilisé : ${boldName(character)} (${classSpecLabel(character.class, character.spec)}). Tu pourras ensuite changer de perso ou de spé ici.`,
    ].join('\n'),
    components: [],
  }
}

/** Answer of an interaction that may have been deferred for the armory: its first reply, or the edit of "thinking…". */
export async function answerEphemeral(
  i: {
    readonly deferred: boolean
    reply(options: InteractionReplyOptions): Promise<unknown>
    editReply(options: InteractionEditReplyOptions): Promise<unknown>
  },
  payload: { content: string; components?: APIActionRowComponent<APIButtonComponent | APIStringSelectComponent>[] },
): Promise<void> {
  if (i.deferred) await i.editReply(payload)
  else await i.reply({ ...payload, flags: MessageFlags.Ephemeral })
}

/** What the armory changed about a character created or linked from Discord, as notes under the answer. */
export interface ArmoryNotes {
  /** The member picked this class; the armory gives the character's own. */
  replacedClass?: ClassKey | null
  /** The armory was asked and does not know the character: the class picked was kept. */
  notFound?: boolean
}

export function armoryNoteLines(character: Character, notes: ArmoryNotes): string[] {
  const lines: string[] = []
  if (notes.replacedClass)
    lines.push(`-# Classe lue dans l’armurerie : ${className(character.class)} (tu avais choisi ${className(notes.replacedClass)}).`)
  if (notes.notFound) lines.push('-# L’armurerie ne connaît pas encore ce perso : vérifie l’orthographe de son nom (accents compris).')
  return lines
}

/** First line of the sign-up confirmation of a member who just got a character from the modal. */
export function newCharacterIntro(character: Character, created: boolean, opts: { specFromArmory?: boolean; notes?: ArmoryNotes } = {}): string {
  const first = created
    ? `Perso créé et lié à ton compte, en ${specName(character.spec)} ${opts.specFromArmory ? 'd’après ses talents' : 'par défaut'} : choisis ta spé ci-dessous pour ce raid, et sur le site pour les suivants.`
    : 'Ton perso du roster est maintenant lié à ton compte.'
  return [first, ...armoryNoteLines(character, opts.notes ?? {})].join('\n')
}

/** Modal of a member who only linked or created a character ("Perso / spé" without character). */
export function characterReadyReply(
  character: Character,
  created: boolean,
  opts: { specFromArmory?: boolean; notes?: ArmoryNotes } = {},
): string {
  const who = `${boldName(character)} (${classSpecLabel(character.class, character.spec)})`
  const lines = [created ? `Perso créé et lié à ton compte : ${who}.` : `Perso lié à ton compte : ${who}.`]
  lines.push(...armoryNoteLines(character, opts.notes ?? {}))
  if (created)
    lines.push(
      opts.specFromArmory
        ? '-# Spé lue dans ses talents : tu peux la changer sur le site.'
        : '-# Spé choisie par défaut : tu peux la changer sur le site.',
    )
  lines.push('Choisis maintenant ton statut avec les boutons de l’annonce.')
  return lines.join('\n')
}

export const RETRY_BUTTON_LABEL = 'Corriger le nom ou choisir la classe'

/**
 * The armory did not give the class of the character typed in the modal, and none was picked:
 * why (the directory's own explanation, which says when to try again), and a button that opens
 * the modal again with the names (and a late member's arrival time) filled in. lookup is null
 * when the armory could not be asked (no surname).
 */
export function classNeededReply(args: {
  raidId: number
  status: SignupStatus | null
  name: ParsedName
  lookup: ArmoryLookup | null
}): { content: string; components: APIActionRowComponent<APIButtonComponent>[] } {
  const { lookup } = args
  const customId = encodeCustomId({
    kind: 'newCharacterRetry',
    raidId: args.raidId,
    status: args.status,
    name: args.name.name,
    surname: args.name.surname,
  })
  // Names of 24 letters outside the BMP could make the id too long: the announcement's buttons still work.
  const button = customId.length <= CUSTOM_ID_MAX
  const how = button ? 'avec le bouton ci-dessous' : 'en cliquant à nouveau sur le bouton de l’annonce'
  const lines = !args.name.surname
    ? [`Sans nom de famille, l’armurerie ne peut pas retrouver ${boldName(args.name)} : ajoute-le, ou choisis ta classe ${how}.`]
    : lookup?.status === 'unavailable'
      ? [lookup.message, `En attendant, choisis ta classe ${how}.`]
      : [
          lookup?.status === 'not_found' ? lookup.message : `L’armurerie ne connaît pas ${boldName(args.name)}.`,
          `Corrige le nom (accents compris) ou choisis ta classe ${how}.`,
        ]
  const components: APIActionRowComponent<APIButtonComponent>[] = button
    ? [
        {
          type: ComponentType.ActionRow,
          components: [{ type: ComponentType.Button, style: ButtonStyle.Primary, custom_id: customId, label: RETRY_BUTTON_LABEL }],
        },
      ]
    : []
  return { content: truncate(lines.filter(Boolean).join('\n'), CONTENT_MAX), components }
}

/** /perso créer done: the character, and where its class and spec come from. */
export function createdCharacterReply(created: CreatedCharacter, notes: ArmoryNotes = {}): string {
  const { character } = created
  const lines = [
    `Perso créé et lié à ton compte : ${boldName(character)} (${classSpecLabel(character.class, character.spec)}).`,
    ...armoryNoteLines(character, notes),
  ]
  if (created.specDropped) lines.push('-# La spé choisie n’existe pas pour cette classe : elle a été remplacée.')
  if (created.specFrom === 'armory') lines.push('-# Spé lue dans ses talents : tu peux la changer sur le site.')
  else if (created.specFrom === 'default') lines.push('-# Spé choisie par défaut : tu peux la changer sur le site.')
  if (!character.surname) lines.push('-# Ajoute son nom de famille sur le site pour que l’armurerie le retrouve.')
  return lines.join('\n')
}

/** /raids: upcoming raids with the member's own status. */
export function upcomingRaidsReply(args: {
  raids: readonly RaidSummary[]
  /** Sign-up of the member per raid id. */
  mine: ReadonlyMap<number, Signup>
  hasCharacters: boolean
  publicUrl: string
}): string {
  if (args.raids.length === 0) return 'Aucun raid prévu pour l’instant.'
  const footer = args.hasCharacters ? '' : '\n-# Lie ton perso avec /perso lier pour voir ton statut.'
  const blocks: string[] = []
  let length = '**Prochains raids**'.length + footer.length
  for (const [index, raid] of args.raids.entries()) {
    const signup = args.mine.get(raid.id)
    const present = raid.counts.confirmed + raid.counts.late
    const me = signup
      ? `Toi : **${STATUS_LABELS[signup.status]}** avec ${inlineText(displayName(signup.character), 60)}`
      : args.hasCharacters
        ? 'Toi : pas encore inscrit'
        : null
    const block = [
      `**${inlineText(raid.title, 120)}** · ${instanceName(raid.instance)}`,
      `${discordTime(raid.startsAt, 'F')} · ${discordTime(raid.startsAt, 'R')}`,
      `${present}/${raid.size} présents${me ? ` · ${me}` : ''} · [Voir sur le site](${raidUrl(args.publicUrl, raid.id)})`,
    ].join('\n')
    const rest = args.raids.length - index
    const tail = `\n\n… et ${rest} autre${rest > 1 ? 's' : ''} sur le site : ${args.publicUrl}`
    if (length + block.length + 2 + tail.length > CONTENT_MAX) {
      blocks.push(tail.trim())
      break
    }
    blocks.push(block)
    length += block.length + 2
  }
  return `**Prochains raids**\n\n${blocks.join('\n\n')}${footer}`
}

/** /perso voir. */
export function charactersReply(characters: readonly Character[], emojis: ClassEmojis, publicUrl: string): string {
  if (characters.length === 0)
    return 'Aucun perso lié à ton compte. Utilise /perso lier si ton perso est déjà dans le roster, sinon /perso créer.'
  const lines = characters.map((c) => {
    const icon = classEmojiMarkup(emojis, c.class)
    const off = c.offspec ? ` · secondaire : ${specName(c.offspec)}` : ''
    return `${icon ? `${icon} ` : ''}${boldName(c)} · ${classSpecLabel(c.class, c.spec)}${off} · [fiche](${characterUrl(publicUrl, c.id)})`
  })
  const text = [`**Tes persos** (${characters.length})`, ...lines, '-# Un autre perso ? /perso lier ou /perso créer.'].join('\n')
  return truncate(text, CONTENT_MAX)
}
