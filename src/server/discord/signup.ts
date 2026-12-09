// Sign-up rules specific to Discord: which character a click applies to, how a member without
// a linked character gets one, and the slash-command helpers to link or create characters.
// Everything goes through Repo, so the site's invariants (closed raids, one character per
// account and raid, spec of the class) apply unchanged. A new character takes its class from
// the armory when the armory knows it; the member's pick only counts when it does not.

import { isClassKey } from '../../shared/game/classes.ts'
import { DEFAULT_SPEC, SPEC_LIST, isSpecKey, specBelongsTo } from '../../shared/game/specs.ts'
import type {
  ArmoryCharacter,
  ArmoryLookup,
  Character,
  ClassKey,
  Signup,
  SignupStatus,
  SpecKey,
} from '../../shared/types.ts'
import { ConflictError, NotFoundError, ValidationError } from '../errors.ts'
import { displayName, nameKey, normalizeName, parseFullName } from '../names.ts'
import type { Repo, UpsertSignupResult } from '../repo.ts'
import { className, searchKey } from './format.ts'

export interface DiscordUser {
  id: string
  /** Name shown in the guild, stored on linked characters for officers. */
  name: string
}

/** Audit actor of actions made from Discord. */
export function actorOf(userId: string): string {
  return `discord:${userId}`
}

export const NO_CHARACTER_MESSAGE =
  'Aucun perso lié à ton compte. Utilise /perso lier si ton perso est déjà dans le roster, sinon /perso créer.'

/**
 * Character a click applies to: the one already signed up to the raid, else the one of the
 * member's latest sign-up (repo.lastSignupCharacterId), else the most recently updated. That
 * last fallback is weak: background gear refreshes touch updatedAt.
 */
export function pickCharacter(
  characters: readonly Character[],
  signups: readonly Signup[],
  lastSignupCharacterId: number | null = null,
): Character | null {
  const signed = signups.find((s) => characters.some((c) => c.id === s.characterId))
  if (signed) return characters.find((c) => c.id === signed.characterId) ?? null
  const usual = characters.find((c) => c.id === lastSignupCharacterId)
  if (usual) return usual
  return [...characters].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || b.id - a.id)[0] ?? null
}

/** The member's sign-up to a raid, whatever character it uses. */
export function findUserSignup(signups: readonly Signup[], userId: string): Signup | null {
  return signups.find((s) => s.character.discordUserId === userId) ?? null
}

export interface ParsedName {
  name: string
  surname: string | null
}

/** Reads the first name and surname fields; "Prénom Nom" typed in the first field is split. */
export function parseCharacterName(first: string, last: string): ParsedName | null {
  if (last.trim()) {
    const name = normalizeName(first)
    const surname = normalizeName(last)
    return name && surname ? { name, surname } : null
  }
  return parseFullName(first)
}

export const INVALID_NAME_MESSAGE = 'Nom invalide : des lettres uniquement, de 2 à 24 pour le prénom comme pour le nom de famille.'

// ---------------------------------------------------------------------------
// what the armory says about a new character

/** Class of a new character, from the armory's lookup and the member's pick. */
export type ClassOutcome =
  /** armory: the record the class comes from (null: picked by the member); replaced: the member's other pick. */
  | { kind: 'class'; class: ClassKey; armory: ArmoryCharacter | null; replaced: ClassKey | null }
  /** The armory knows the character, but it cannot raid with the guild (other faction or ruleset). */
  | { kind: 'refused'; message: string }
  /** No class picked and none from the armory. */
  | { kind: 'classNeeded' }

export const ARMORY_PROBLEM_MESSAGE =
  'Ce perso ne peut pas rejoindre les raids de la guilde : il est d’une autre faction ou d’un autre type de royaume.'

/**
 * The armory's class when it knows the character (it wins over the member's pick), else the class
 * picked. lookup is null when the armory was not asked (no surname, no armory).
 */
export function classForNewCharacter(lookup: ArmoryLookup | null, picked: ClassKey | null): ClassOutcome {
  if (lookup?.status === 'found' && isClassKey(lookup.character.class)) {
    const armory = lookup.character
    if (armory.problem) return { kind: 'refused', message: armory.problemMessage ?? ARMORY_PROBLEM_MESSAGE }
    return { kind: 'class', class: armory.class, armory, replaced: picked && picked !== armory.class ? picked : null }
  }
  if (picked) return { kind: 'class', class: picked, armory: null, replaced: null }
  return { kind: 'classNeeded' }
}

/** Spec of a new character when none was chosen: the one read in its talents, else the class default. */
export function defaultSpecFor(cls: ClassKey, armory: ArmoryCharacter | null): { spec: SpecKey; fromArmory: boolean } {
  const detected = armory?.detectedSpec
  if (detected && isSpecKey(detected) && specBelongsTo(detected, cls)) return { spec: detected, fromArmory: true }
  return { spec: DEFAULT_SPEC[cls], fromArmory: false }
}

/** The name as the armory spells it (accents, case), else as typed. */
export function nameFromArmory(typed: ParsedName, armory: ArmoryCharacter | null): ParsedName {
  if (!armory) return typed
  const name = normalizeName(armory.name)
  const surname = normalizeName(armory.surname)
  return name && surname ? { name, surname } : typed
}

// ---------------------------------------------------------------------------
// member without a character

export interface ResolvedCharacter {
  character: Character
  created: boolean
}

/** /perso créer for a name the roster already has: what the member can do with it, given who it belongs to. */
export function existingCharacterMessage(match: Character, userId: string): string {
  const who = displayName(match)
  if (match.archived) return `${who} est archivé : demande à un officier de le réactiver.`
  if (match.discordUserId === userId) return `${who} est déjà lié à ton compte : rien à créer.`
  if (match.discordUserId) return `${who} est déjà lié à un autre compte Discord. Si c’est bien ton perso, vois avec un officier.`
  return `${who} existe déjà dans le roster. Si c’est ton perso, utilise /perso lier.`
}

function refusal(match: Character, cls: ClassKey, userId: string, classFromArmory: boolean): string {
  const who = displayName(match)
  if (match.archived) return `${who} est archivé : demande à un officier de le réactiver.`
  if (match.discordUserId && match.discordUserId !== userId)
    return `${who} est déjà lié à un autre compte Discord. Si c’est bien ton perso, vois avec un officier.`
  if (classFromArmory)
    return `${who} est dans le roster en ${className(match.class)}, mais l’armurerie indique ${className(cls)} : demande à un officier de corriger sa classe.`
  return `${who} est déjà dans le roster en ${className(match.class)}, pas en ${className(cls)}. Vérifie la classe, ou demande à un officier de la corriger.`
}

/**
 * Character for a member who typed a name in the sign-up modal. An existing roster character
 * is linked when it is free and of the class; otherwise a new one is created, with the spec read
 * in its talents (else the class default). Its level and race come with its gear (fetched in the
 * background), so Blizzard's 30-day rule drops them with it. Throws ConflictError when the exact
 * name belongs to someone else.
 */
export function resolveCharacterForUser(
  repo: Repo,
  input: ParsedName & { class: ClassKey; armory?: ArmoryCharacter | null },
  user: DiscordUser,
): ResolvedCharacter {
  const armory = input.armory ?? null
  return repo.tx(() => {
    const match = repo.findCharacterByName(input.name, input.surname)
    if (match) {
      const usable =
        !match.archived && (!match.discordUserId || match.discordUserId === user.id) && match.class === input.class
      if (usable) {
        const character = match.discordUserId === user.id ? match : repo.linkDiscord(match.id, user.id, user.name)
        return { character, created: false }
      }
      // Same full name: it cannot be created a second time.
      if (nameKey(match.name, match.surname) === nameKey(input.name, input.surname))
        throw new ConflictError(refusal(match, input.class, user.id, armory != null))
    }
    const character = repo.createCharacter(
      {
        name: input.name,
        surname: input.surname,
        class: input.class,
        spec: defaultSpecFor(input.class, armory).spec,
        discordUserId: user.id,
        discordName: user.name,
      },
      actorOf(user.id),
    )
    return { character, created: true }
  })
}

/**
 * Signs the member up with their usual character (see pickCharacter). A late comment is
 * replaced when given; leaving "late" clears the arrival time, which no longer applies.
 */
export function signUpWithLinkedCharacter(
  repo: Repo,
  raidId: number,
  status: SignupStatus,
  user: DiscordUser,
  comment?: string | null,
): UpsertSignupResult {
  return repo.tx(() => {
    const characters = repo.findCharactersByDiscordUser(user.id)
    const signups = repo.listSignups(raidId)
    const character = pickCharacter(characters, signups, repo.lastSignupCharacterId(user.id))
    if (!character) throw new ConflictError(NO_CHARACTER_MESSAGE)
    const current = findUserSignup(signups, user.id)
    const nextComment = comment !== undefined ? comment : current?.status === 'late' && status !== 'late' ? null : undefined
    return repo.upsertSignup(
      { raidId, characterId: character.id, status, comment: nextComment, source: 'discord' },
      actorOf(user.id),
    )
  })
}

export interface NewCharacterSignup extends ResolvedCharacter {
  /** Null when the modal only linked or created the character. */
  signup: UpsertSignupResult | null
}

/** Modal of a member without a character: link or create it, then sign up when a status was chosen. */
export function signUpWithNewCharacter(
  repo: Repo,
  args: {
    raidId: number
    status: SignupStatus | null
    name: ParsedName
    class: ClassKey
    /** The armory's record when the class comes from it. */
    armory?: ArmoryCharacter | null
    comment?: string | null
  },
  user: DiscordUser,
): NewCharacterSignup {
  return repo.tx(() => {
    const resolved = resolveCharacterForUser(repo, { ...args.name, class: args.class, armory: args.armory }, user)
    if (!args.status) return { ...resolved, signup: null }
    const signup = repo.upsertSignup(
      {
        raidId: args.raidId,
        characterId: resolved.character.id,
        status: args.status,
        comment: args.status === 'late' ? (args.comment ?? null) : undefined,
        source: 'discord',
      },
      actorOf(user.id),
    )
    return { ...resolved, signup }
  })
}

/** Plays another of the member's characters in this raid, keeping status and comment. */
export function switchCharacter(repo: Repo, raidId: number, characterId: number, user: DiscordUser): UpsertSignupResult {
  return repo.tx(() => {
    const character = repo.getCharacter(characterId)
    if (!character || character.archived || character.discordUserId !== user.id)
      throw new ConflictError('Ce perso n’est pas lié à ton compte.')
    const current = findUserSignup(repo.listSignups(raidId), user.id)
    return repo.upsertSignup(
      {
        raidId,
        characterId,
        status: current?.status ?? 'confirmed',
        comment: current?.comment ?? null,
        source: 'discord',
      },
      actorOf(user.id),
    )
  })
}

/** Changes the spec played in this raid by the member's signed-up character. */
export function changeRaidSpec(repo: Repo, raidId: number, spec: string, user: DiscordUser): UpsertSignupResult {
  return repo.tx(() => {
    const current = findUserSignup(repo.listSignups(raidId), user.id)
    if (!current) throw new ConflictError('Tu n’es pas inscrit à ce raid : choisis d’abord un statut dans l’annonce.')
    if (!isSpecKey(spec) || !specBelongsTo(spec, current.character.class))
      throw new ValidationError('Cette spé n’existe pas pour la classe de ton perso.')
    return repo.upsertSignup(
      { raidId, characterId: current.characterId, status: current.status, spec, source: 'discord' },
      actorOf(user.id),
    )
  })
}

// ---------------------------------------------------------------------------
// /perso

/** Roster character from an autocomplete value (its id) or a typed name. */
export function findRosterCharacter(repo: Repo, value: string): Character | null {
  const v = value.trim()
  if (/^\d{1,12}$/.test(v)) return repo.getCharacter(Number(v))
  const parsed = parseFullName(v)
  return parsed ? repo.findCharacterByName(parsed.name, parsed.surname) : null
}

export interface LinkResult {
  character: Character
  /** False when it was already linked to this account. */
  changed: boolean
}

export function linkRosterCharacter(repo: Repo, value: string, user: DiscordUser): LinkResult {
  const character = findRosterCharacter(repo, value)
  if (!character) throw new NotFoundError('Perso introuvable dans le roster. Vérifie l’orthographe, ou crée-le avec /perso créer.')
  if (character.archived) throw new ConflictError(`${displayName(character)} est archivé : demande à un officier de le réactiver.`)
  if (character.discordUserId === user.id) return { character, changed: false }
  return { character: repo.linkDiscord(character.id, user.id, user.name), changed: true }
}

/** Spec from an autocomplete value (key) or a typed French or English name, for the given class. */
export function resolveSpecInput(value: string, cls: ClassKey): SpecKey | null {
  const v = value.trim()
  if (isSpecKey(v)) return specBelongsTo(v, cls) ? v : null
  const key = searchKey(v)
  if (!key) return null
  const spec = SPEC_LIST.find((s) => s.class === cls && (searchKey(s.nameFr) === key || searchKey(s.nameEn) === key))
  return spec?.key ?? null
}

export interface CreateCharacterInput {
  name: ParsedName
  class: ClassKey
  /** Spec typed or picked in /perso créer; null for the one read in the talents, else the class default. */
  spec: string | null
  /** The armory's record when the class comes from it. */
  armory: ArmoryCharacter | null
}

export interface CreatedCharacter {
  character: Character
  /** Where its spec comes from: the member, the talents read in the armory, or the class default. */
  specFrom: 'member' | 'armory' | 'default'
  /** The spec asked for was dropped: it is not one of the class the armory gives. */
  specDropped: boolean
}

/** /perso créer: a new roster character linked to the member. */
export function createCharacterForUser(repo: Repo, input: CreateCharacterInput, user: DiscordUser): CreatedCharacter {
  let spec: SpecKey | null = null
  let specDropped = false
  if (input.spec?.trim()) {
    spec = resolveSpecInput(input.spec, input.class)
    // A spec of the class the member had in mind, while the armory gives another: its own wins.
    if (!spec && !input.armory) throw new ValidationError(`Choisis une spé de ${className(input.class)} dans la liste.`)
    specDropped = !spec
  }
  const fallback = defaultSpecFor(input.class, input.armory)
  try {
    // Level and race come with its gear, fetched in the background (see resolveCharacterForUser).
    const character = repo.createCharacter(
      {
        ...input.name,
        class: input.class,
        spec: spec ?? fallback.spec,
        discordUserId: user.id,
        discordName: user.name,
      },
      actorOf(user.id),
    )
    return { character, specFrom: spec ? 'member' : fallback.fromArmory ? 'armory' : 'default', specDropped }
  } catch (err) {
    if (err instanceof ConflictError) throw new ConflictError(`${err.message}. Si c’est ton perso, utilise /perso lier.`)
    throw err
  }
}
