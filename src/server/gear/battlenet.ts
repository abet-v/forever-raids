// Battle.net Profile API for Forever: realmless characters addressed by "first-surname" in the
// profile-forever-{region} namespace. One client-credentials token serves every region.

import { HttpError, ValidationError } from '../errors.ts'
import { characterSlug } from '../../shared/armory.ts'
import type { Character, ClassKey, TalentTree } from '../../shared/types.ts'
import { assertSameClass, classFromBlizzardId, raceLabel, rulesetLabel, rulesetSlugFromId, RULESET_IDS } from './identity.ts'
import { UpstreamError, upstreamHttpError, type HttpClient, type HttpResult, type RequestOptions } from './http.ts'
import { arr, at, intList, isObject, num, posInt, str } from './json.ts'
import { slotFromBlizzard, sortBySlot } from './slots.ts'
import { addTalentRank, treesFromNamed } from './talents.ts'
import { enchantLabel, fullName } from './text.ts'
import type { Clock, DraftItem, DraftSnapshot } from './types.ts'

const ARMORY_LABEL = 'L’armurerie de Blizzard'
export const NO_SURNAME_MESSAGE = 'Ajoute le nom de famille du personnage : l’armurerie en a besoin'

const TOKEN_URL = 'https://oauth.battle.net/token'
/** The token is renewed this long before Blizzard's own expiry. */
const TOKEN_MARGIN_MS = 60_000
/** Refused credentials: wait this long before asking again (aggressive token retries get IPs blocked). */
const AUTH_FAILURE_COOLDOWN_MS = 10 * 60_000

const QUALITIES: Record<string, number> = { POOR: 0, COMMON: 1, UNCOMMON: 2, RARE: 3, EPIC: 4, LEGENDARY: 5, ARTIFACT: 6, HEIRLOOM: 7 }

export interface BattleNetOptions {
  clientId: string
  clientSecret: string
  region: string
  /** Ruleset slug the guild plays on (normal, pvp...). */
  ruleset: string
  faction: 'Alliance' | 'Horde'
  http: HttpClient
  clock: Clock
}

interface Token {
  value: string
  expiresAt: number
}

export function notFoundError(character: Pick<Character, 'name' | 'surname'>): HttpError {
  return new HttpError(
    404,
    'armory_not_found',
    `${fullName(character.name, character.surname)} est introuvable sur l’armurerie. Vérifie le prénom et le nom de famille. ` +
      'L’armurerie ne montre un perso qu’à partir du niveau 10, et seulement après une déconnexion. Sur Battle.net, ' +
      'l’option « Sites et applications communautaires » doit aussi être activée, dans Paramètres du compte > Confidentialité.',
  )
}

export class BattleNetClient {
  private readonly options: BattleNetOptions
  private readonly locale: string
  private token: Token | null = null
  private pendingToken: Promise<Token> | null = null

  constructor(options: BattleNetOptions) {
    this.options = options
    // French item, race and tree names; the US gateway does not serve fr_FR.
    this.locale = options.region === 'eu' ? 'fr_FR' : 'en_US'
  }

  /** Summary, equipment and talents of a character. Throws HttpError (404 when not found). */
  async fetchCharacter(character: Character, opts: QueueOptions = {}): Promise<DraftSnapshot> {
    const slug = characterSlug(character.name, character.surname)
    if (!slug) throw new ValidationError(NO_SURNAME_MESSAGE)
    const summary = await this.characterSummary(slug, opts)
    if (summary == null) throw notFoundError(character)
    const otherRuleset = rulesetMismatch(summary, this.options.ruleset)
    if (otherRuleset)
      throw new HttpError(
        409,
        'armory_wrong_ruleset',
        `Sur l’armurerie, ${fullName(character.name, character.surname)} joue en mode ${rulesetLabel(otherRuleset)}, ` +
          `pas ${rulesetLabel(this.options.ruleset)}. Ce n’est sans doute pas le bon personnage.`,
      )
    assertSameClass(character, classFromBlizzardId(posInt(at(summary, 'character_class', 'id'))), 'armory')
    const equipment = await this.getProfile(`${characterPath(slug)}/equipment`, opts)
    if (equipment == null) throw notFoundError(character)
    const specializations = await this.characterSpecializations(slug, opts)
    return mapBattleNetProfile(
      { summary, equipment, specializations },
      {
        cls: character.class,
        frenchNames: this.locale === 'fr_FR',
        faction: this.options.faction,
        capturedAt: new Date(this.options.clock.now()).toISOString(),
      },
    )
  }

  // Raw documents, null on 404 (unknown, or hidden: under level 10, private profile, never
  // logged out). Upstream failures throw a French HttpError. Characters are addressed by
  // characterSlug(), guilds by one of guildSlugCandidates(). opts.maxWaitMs: see QueueOptions.

  /** Profile summary: name, class, race, level, faction, guild, ruleset. */
  characterSummary(slug: string, opts: QueueOptions = {}): Promise<unknown> {
    return this.getProfile(characterPath(slug), opts)
  }

  /** Render assets: the "avatar" portrait and larger pictures. */
  characterMedia(slug: string, opts: QueueOptions = {}): Promise<unknown> {
    return this.getProfile(`${characterPath(slug)}/character-media`, opts)
  }

  /** Talent groups (see talentsFromSpecializations). */
  characterSpecializations(slug: string, opts: QueueOptions = {}): Promise<unknown> {
    return this.getProfile(`${characterPath(slug)}/specializations`, opts)
  }

  /** Guild summary: name, faction, member count. */
  guild(slug: string, opts: QueueOptions = {}): Promise<unknown> {
    return this.getProfile(guildPath(slug), opts)
  }

  /** Guild members with their level and class. */
  guildRoster(slug: string, opts: QueueOptions = {}): Promise<unknown> {
    return this.getProfile(`${guildPath(slug)}/roster`, opts)
  }

  /** A document of the Forever profile namespace (characters and guilds), or null on 404. */
  private async getProfile(path: string, opts: QueueOptions): Promise<unknown> {
    const { region } = this.options
    const url = `https://${region}.api.blizzard.com${path}?namespace=profile-forever-${region}&locale=${this.locale}`
    const { maxWaitMs } = opts
    // Checked before the token, which waits in the same queue (it is never refused itself: other
    // callers may be waiting on it).
    this.check(() => this.options.http.throwIfBusy(maxWaitMs))
    let res = await this.send(url, { headers: { Authorization: `Bearer ${await this.accessToken()}` }, maxWaitMs })
    if (res.status === 401) {
      // Token revoked before its expiry: one new token, one retry.
      this.token = null
      res = await this.send(url, { headers: { Authorization: `Bearer ${await this.accessToken()}` }, maxWaitMs })
    }
    if (res.status === 404) return null
    if (res.status === 401) throw this.authError()
    if (res.status !== 200 || !isObject(res.body)) throw badResponse()
    return res.body
  }

  /** Cached until a minute before expiry; concurrent callers share one token request. */
  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > this.options.clock.now()) return this.token.value
    this.pendingToken ??= this.requestToken().finally(() => {
      this.pendingToken = null
    })
    return (await this.pendingToken).value
  }

  private async requestToken(): Promise<Token> {
    const { clientId, clientSecret, clock } = this.options
    const res = await this.send(TOKEN_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    })
    if (res.status === 400 || res.status === 401) throw this.authError()
    const value = str(at(res.body, 'access_token'))
    const expiresIn = num(at(res.body, 'expires_in'))
    if (res.status !== 200 || !value || expiresIn == null || expiresIn <= 0) throw badResponse()
    // A minute before expiry, or half the lifetime for a short-lived token: never one token per call.
    const lifetimeMs = expiresIn * 1000
    this.token = { value, expiresAt: clock.now() + Math.max(lifetimeMs - TOKEN_MARGIN_MS, lifetimeMs / 2) }
    return this.token
  }

  private authError(): HttpError {
    this.token = null
    this.options.http.breaker.trip(AUTH_FAILURE_COOLDOWN_MS)
    return new HttpError(502, 'armory_auth', 'Battle.net refuse la clé d’API du site. Un officier doit vérifier BNET_CLIENT_ID et BNET_CLIENT_SECRET.')
  }

  private async send(url: string, req: RequestOptions): Promise<HttpResult> {
    try {
      return await this.options.http.send(url, req)
    } catch (err) {
      if (err instanceof UpstreamError) throw upstreamHttpError(err, ARMORY_LABEL, 'armory')
      throw err
    }
  }

  /** Runs a synchronous check of the HTTP client, its UpstreamError turned into a French HttpError. */
  private check(fn: () => void): void {
    try {
      fn()
    } catch (err) {
      if (err instanceof UpstreamError) throw upstreamHttpError(err, ARMORY_LABEL, 'armory')
      throw err
    }
  }
}

/**
 * maxWaitMs: longest wait for a turn in the request queue, for callers someone is waiting on;
 * past it the call fails at once with an `armory_busy` HttpError (see RequestOptions).
 */
export interface QueueOptions {
  maxWaitMs?: number
}

function badResponse(): HttpError {
  return upstreamHttpError(new UpstreamError('bad_response', 'battle.net'), ARMORY_LABEL, 'armory')
}

function characterPath(slug: string): string {
  return `/profile/wow/character/${encodeURIComponent(slug)}`
}

function guildPath(slug: string): string {
  return `/data/wow/guild/${encodeURIComponent(slug)}`
}

/**
 * Blizzard guild slugs to try for an in-game guild name, best first: lower case, spaces as
 * dashes, accents kept. Apostrophes are unverified, so a name with one gives two candidates
 * (apostrophes dropped, then turned into dashes). Empty for an empty name.
 */
export function guildSlugCandidates(name: string): string[] {
  const base = name.normalize('NFC').trim().replace(/\s+/g, ' ').toLocaleLowerCase('fr-FR').replace(/ /g, '-')
  if (!base) return []
  if (!/['’ʼ]/.test(base)) return [base]
  const dashed = base.replace(/['’ʼ]/g, '-').replace(/-{2,}/g, '-').replace(/^-|-$/g, '')
  return [...new Set([base.replace(/['’ʼ]/g, ''), dashed])].filter(Boolean)
}

function factionOf(type: string | null): 'Alliance' | 'Horde' | null {
  return type === 'ALLIANCE' ? 'Alliance' : type === 'HORDE' ? 'Horde' : null
}

/** The fields of a profile summary the character lookup shows. */
export interface BattleNetSummary {
  /** Blizzard's spelling; null when missing. */
  name: string | null
  surname: string | null
  cls: ClassKey | null
  level: number | null
  /** French race name. */
  race: string | null
  faction: 'Alliance' | 'Horde' | null
  guild: { name: string; slug: string | null; id: number | null } | null
}

/** Reads a profile summary (pure). `faction` names the race when the summary has none. */
export function mapBattleNetSummary(summary: unknown, opts: { faction: 'Alliance' | 'Horde' }): BattleNetSummary {
  const faction = factionOf(str(at(summary, 'faction', 'type')))
  const guildName = str(at(summary, 'guild', 'name'))
  return {
    name: str(at(summary, 'name')),
    surname: str(at(summary, 'surname')),
    cls: classFromBlizzardId(posInt(at(summary, 'character_class', 'id'))),
    level: posInt(at(summary, 'level')),
    race: raceLabel(str(at(summary, 'race', 'name')), { raceId: posInt(at(summary, 'race', 'id')), faction: faction ?? opts.faction }),
    faction,
    guild: guildName
      ? { name: guildName, slug: str(at(summary, 'guild', 'slug')), id: posInt(at(summary, 'guild', 'id')) }
      : null,
  }
}

/** The "avatar" portrait of a character-media document; only https URLs are kept. */
export function avatarFromMedia(media: unknown): string | null {
  const asset = arr(at(media, 'assets')).find((a) => str(at(a, 'key')) === 'avatar')
  const url = str(at(asset, 'value'))
  return url && /^https:\/\/[^\s"'<>]+$/.test(url) ? url : null
}

/** The fields of a guild document resolveGuild needs. */
export interface BattleNetGuild {
  name: string | null
  /** Blizzard's own slug (accents kept, not URL-encoded). */
  slug: string | null
  faction: 'Alliance' | 'Horde' | null
  memberCount: number | null
}

export function mapBattleNetGuild(doc: unknown): BattleNetGuild {
  const count = num(at(doc, 'member_count'))
  return {
    name: str(at(doc, 'name')),
    slug: str(at(doc, 'slug')),
    faction: factionOf(str(at(doc, 'faction', 'type'))),
    memberCount: count != null && count >= 0 ? Math.round(count) : null,
  }
}

/** One member of a guild roster document. */
export interface BattleNetGuildMember {
  name: string
  surname: string | null
  cls: ClassKey | null
  level: number | null
}

/** Members of a guild roster document; entries without a name are skipped. */
export function mapGuildRoster(doc: unknown): BattleNetGuildMember[] {
  const members: BattleNetGuildMember[] = []
  for (const entry of arr(at(doc, 'members'))) {
    const name = str(at(entry, 'character', 'name'))
    if (!name) continue
    members.push({
      name,
      surname: str(at(entry, 'character', 'surname')),
      cls: classFromBlizzardId(posInt(at(entry, 'character', 'playable_class', 'id'))),
      level: posInt(at(entry, 'character', 'level')),
    })
  }
  return members
}

/**
 * The ruleset slug the profile is on when it differs from `expected`, else null. Compares
 * ids (or slugs), never the localised name.
 */
export function rulesetMismatch(summary: unknown, expected: string): string | null {
  const wanted = expected.trim().toLowerCase()
  const id = num(at(summary, 'ruleset', 'id'))
  const expectedId = RULESET_IDS[wanted]
  if (id != null && expectedId != null) return id === expectedId ? null : (rulesetSlugFromId(id) ?? `#${id}`)
  const slug = str(at(summary, 'ruleset', 'slug'))?.toLowerCase()
  if (slug) return slug === wanted ? null : slug
  return null
}

export interface BattleNetPayload {
  summary: unknown
  equipment: unknown
  /** Null when the API had no specializations document. */
  specializations: unknown
}

/** Maps the three Profile API documents to a draft snapshot (pure, no network). */
export function mapBattleNetProfile(
  payload: BattleNetPayload,
  opts: { cls: ClassKey; frenchNames: boolean; faction: 'Alliance' | 'Horde'; capturedAt: string },
): DraftSnapshot {
  const warnings: string[] = []
  const items: DraftItem[] = []
  for (const raw of arr(at(payload.equipment, 'equipped_items'))) {
    const type = str(at(raw, 'slot', 'type'))
    const slot = slotFromBlizzard(type)
    const itemId = posInt(at(raw, 'item', 'id'))
    if (!slot || !itemId) {
      if (type !== 'AMMO') warnings.push(`equipment entry skipped (slot ${type ?? '?'}, item ${itemId ?? '?'})`)
      continue
    }
    // Slot 0 holds the permanent enchant; the other slots are oils, stones and poisons.
    const permanent = arr(at(raw, 'enchantments')).find((e) => num(at(e, 'enchantment_slot', 'id')) === 0)
    const name = str(at(raw, 'name'))
    const inventoryType = str(at(raw, 'inventory_type', 'type'))
    items.push({
      slot,
      itemId,
      name: opts.frenchNames ? null : name,
      nameFr: opts.frenchNames ? name : null,
      quality: QUALITIES[str(at(raw, 'quality', 'type')) ?? ''] ?? null,
      icon: null,
      itemLevel: posInt(at(raw, 'level', 'value')),
      enchantId: permanent ? posInt(at(permanent, 'enchantment_id')) : null,
      enchant: permanent ? enchantLabel(str(at(permanent, 'display_string'))) : null,
      suffixId: null,
      extra: intList(at(raw, 'bonus_list')),
      twoHand: slot === 'mainhand' && inventoryType ? inventoryType === 'TWOHWEAPON' : null,
    })
  }

  const { talents, ranks, unknownNames } = talentsFromSpecializations(opts.cls, payload.specializations)
  if (unknownNames.length > 0) warnings.push(`unknown talent tree names: ${unknownNames.join(', ')}`)

  const { summary } = payload
  return {
    source: 'armory',
    capturedAt: opts.capturedAt,
    items: sortBySlot(items),
    level: posInt(at(summary, 'level')),
    race: raceLabel(str(at(summary, 'race', 'name')), { raceId: posInt(at(summary, 'race', 'id')), faction: opts.faction }),
    guild: str(at(summary, 'guild', 'name')),
    talents,
    ranks,
    specHint: null,
    reportedItemLevel: posInt(at(summary, 'equipped_item_level')) ?? posInt(at(summary, 'average_item_level')),
    warnings,
  }
}

export interface BattleNetTalents {
  /** Points per tree in the class's order, null when none is spent or there is no group. */
  talents: TalentTree[] | null
  /** Talent definition id → rank of the active group, null without a group. */
  ranks: Map<number, number> | null
  /** Tree names the class does not know (worth a log line). */
  unknownNames: string[]
}

/**
 * Trees and talent ranks of the active group of a specializations document (pure). Feed them
 * to detectSpec() for the spec key.
 */
export function talentsFromSpecializations(cls: ClassKey, specializations: unknown): BattleNetTalents {
  const groups = arr(at(specializations, 'specialization_groups'))
  const active = groups.find((g) => at(g, 'is_active') === true) ?? groups[0]
  if (active === undefined) return { talents: null, ranks: null, unknownNames: [] }
  const specs = arr(at(active, 'specializations'))
  const named = treesFromNamed(
    cls,
    specs.map((s) => ({ name: str(at(s, 'specialization_name')), points: num(at(s, 'spent_points')) ?? 0 })),
  )
  const ranks = new Map<number, number>()
  for (const s of specs)
    for (const t of arr(at(s, 'talents')))
      addTalentRank(ranks, {
        definitionId: posInt(at(t, 'talent', 'id')),
        spellId: posInt(at(t, 'spell_tooltip', 'spell', 'id')),
        name: str(at(t, 'talent', 'name')),
        rank: num(at(t, 'talent_rank')) ?? 1,
      })
  return { talents: named.trees, ranks, unknownNames: named.unknownNames }
}
