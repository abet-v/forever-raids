// Modals shown from the announcement buttons. A modal holds at most 5 top-level components;
// labels are capped at 45 characters, descriptions at 100, titles at 45, placeholders at 150.

import {
  ComponentType,
  TextInputStyle,
  type APILabelComponent,
  type APIModalInteractionResponseCallbackData,
} from 'discord.js'
import { CLASS_LIST } from '../../shared/game/classes.ts'
import type { Raid, SignupStatus } from '../../shared/types.ts'
import { classEmojiPartial, type ClassEmojis } from './emojis.ts'
import { truncate } from './format.ts'
import { encodeCustomId } from './ids.ts'
import type { ParsedName } from './signup.ts'

export const MODAL_FIELDS = {
  firstName: 'prenom',
  surname: 'nom',
  class: 'classe',
  comment: 'commentaire',
} as const

export const MODAL_TITLE_MAX = 45
/** Same cap as the repo (and the site): a comment typed on the site is pre-filled whole. */
export const COMMENT_MAX = 200

function commentLabel(value: string | null): APILabelComponent {
  return {
    type: ComponentType.Label,
    label: 'Heure d’arrivée / commentaire',
    component: {
      type: ComponentType.TextInput,
      custom_id: MODAL_FIELDS.comment,
      style: TextInputStyle.Short,
      max_length: COMMENT_MAX,
      required: false,
      placeholder: 'Ex. : vers 21 h 30',
      ...(value ? { value: truncate(value, COMMENT_MAX) } : {}),
    },
  }
}

export interface NewCharacterModalOptions {
  /**
   * The armory can be asked: the class may be left empty, it is read there from the first name and
   * surname. A select is optional in a modal with required: false, and then min_values may be 0.
   */
  classOptional?: boolean
  /** Names typed before, when the modal is shown again. */
  prefill?: ParsedName | null
  /** Arrival time typed before (status 'late'), when the modal is shown again. */
  comment?: string | null
}

/**
 * For a member without a linked character: who they play, then the sign-up itself. Only the
 * raid's id and title are read (a character-only modal, status null, has a title of its own).
 */
export function newCharacterModal(
  raid: Pick<Raid, 'id' | 'title'>,
  status: SignupStatus | null,
  emojis: ClassEmojis,
  opts: NewCharacterModalOptions = {},
): APIModalInteractionResponseCallbackData {
  const classOptional = opts.classOptional === true
  const prefill = opts.prefill ?? null
  const components: APILabelComponent[] = [
    {
      type: ComponentType.Label,
      label: 'Prénom',
      description: 'Le prénom de ton perso, comme en jeu.',
      component: {
        type: ComponentType.TextInput,
        custom_id: MODAL_FIELDS.firstName,
        style: TextInputStyle.Short,
        min_length: 2,
        max_length: 24,
        required: true,
        ...(prefill ? { value: prefill.name } : {}),
      },
    },
    {
      type: ComponentType.Label,
      label: 'Nom de famille',
      description: classOptional
        ? 'Facultatif, mais avec lui l’armurerie retrouve ton perso et sa classe.'
        : 'Facultatif, mais il sert à retrouver ton perso dans l’armurerie.',
      component: {
        type: ComponentType.TextInput,
        custom_id: MODAL_FIELDS.surname,
        style: TextInputStyle.Short,
        max_length: 24,
        required: false,
        ...(prefill?.surname ? { value: prefill.surname } : {}),
      },
    },
    {
      type: ComponentType.Label,
      label: classOptional ? 'Classe (facultative)' : 'Classe',
      ...(classOptional
        ? { description: 'Laisse vide si tu as mis ton nom de famille : l’armurerie la donne. Sinon, choisis-la.' }
        : {}),
      component: {
        type: ComponentType.StringSelect,
        custom_id: MODAL_FIELDS.class,
        placeholder: classOptional ? 'Seulement si l’armurerie ne connaît pas ton perso' : 'Choisis ta classe',
        min_values: classOptional ? 0 : 1,
        max_values: 1,
        required: !classOptional,
        options: CLASS_LIST.map((c) => {
          const emoji = classEmojiPartial(emojis, c.key)
          return { label: c.nameFr, value: c.key, ...(emoji ? { emoji } : {}) }
        }),
      },
    },
  ]
  if (status === 'late') components.push(commentLabel(opts.comment ?? null))
  return {
    custom_id: encodeCustomId({ kind: 'newCharacter', raidId: raid.id, status }),
    title: truncate(status ? `Inscription · ${raid.title}` : 'Ton perso', MODAL_TITLE_MAX),
    components,
  }
}

/** For a late player who already has a character: when do they arrive. */
export function lateModal(raid: Raid, currentComment: string | null): APIModalInteractionResponseCallbackData {
  return {
    custom_id: encodeCustomId({ kind: 'late', raidId: raid.id }),
    title: truncate(`En retard · ${raid.title}`, MODAL_TITLE_MAX),
    components: [commentLabel(currentComment)],
  }
}
