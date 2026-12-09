// Raider.IO's public Forever API: no key needed, but it crawls characters on its own schedule,
// so its data can be days old. Gear and lookups use it only when no Battle.net key is
// configured; its name search feeds the character autocomplete either way.

import { HttpError, ValidationError } from '../errors.ts'
import { raiderIoRealm } from '../../shared/armory.ts'
import type { Character, ClassKey } from '../../shared/types.ts'
import { NO_SURNAME_MESSAGE, type QueueOptions } from './battlenet.ts'
import { assertSameClass, classFromBlizzardId, classFromName, raceLabel, RULESET_IDS } from './identity.ts'
import { UpstreamError, upstreamHttpError, type HttpClient, type HttpResult } from './http.ts'
import { arr, at, intList, isObject, num, posInt, str } from './json.ts'
import { slotFromRaiderIo, sortBySlot } from './slots.ts'
import { treesFromPoints } from './talents.ts'
import { fullName } from './text.ts'
import type { Clock, DraftItem, DraftSnapshot } from './types.ts'

const RAIDERIO_LABEL = 'Raider.IO'
const SITE = 'https://forever.raiderio.com'

export interface RaiderIoOptions {
  region: string
  /** Our ruleset slug (normal, pvp, roleplay...); Raider.IO's "realm" is its own slug for it (raiderIoRealm). */
  ruleset: string
  faction: 'Alliance' | 'Horde'
  /** Profiles (gear, lookups). */
  http: HttpClient
  /** The name search, which needs a shorter timeout; defaults to `http`. */
  searchHttp?: HttpClient
  clock: Clock
}

/** One character of Raider.IO's name search, already filtered to our region, ruleset and faction. */
export interface RaiderIoSearchHit {
  name: string
  surname: string | null
  cls: ClassKey | null
}

/** A character Raider.IO's search shows on another ruleset of our region. */
export interface RaiderIoElsewhere {
  name: string
  surname: string | null
  cls: ClassKey | null
  faction: 'Alliance' | 'Horde' | null
  /** Our ruleset slug ("pvp", "roleplay"...), "#<realm slug>" for a realm we do not know. */
  ruleset: string
}

/** What the profile without gear tells about a character. */
export interface RaiderIoSummary {
  name: string | null
  surname: string | null
  cls: ClassKey | null
  level: number | null
  /** French race name. */
  race: string | null
  faction: 'Alliance' | 'Horde' | null
  guild: string | null
  /** Points per tree, in the class's order. */
  points: (number | null)[]
  /** Blizzard portrait Raider.IO links to. */
  avatarUrl: string | null
}

/** Raider.IO's message for a character it does not know (or does not show yet). */
export function raiderIoNotFoundMessage(name: string, surname: string | null): string {
  return (
    `Raider.IO ne connaît pas ${fullName(name, surname)}. Vérifie le prénom et le nom de famille. ` +
    'Un perso n’y apparaît qu’à partir du niveau 10, après une déconnexion, si l’option Battle.net « Sites et applications ' +
    'communautaires » est activée. Raider.IO peut aussi avoir quelques jours de retard.'
  )
}

/**
 * Raider.IO's realm slugs for a ruleset of our config: its search names roleplay "rp" and
 * roleplay-PvP "pvp-rp" (seen live on 2026-11-30, with normal and pvp).
 */
const REALM_ALIASES: Record<string, string[]> = {
  roleplay: ['roleplay', 'rp'],
  'roleplay-pvp': ['roleplay-pvp', 'rp-pvp', 'rppvp', 'pvp-rp'],
}

/** Our ruleset slug for one of Raider.IO's realm slugs ("rp" → "roleplay"), "#<slug>" when unknown. */
function rulesetOfRealm(realm: string): string {
  if (Object.hasOwn(RULESET_IDS, realm)) return realm
  return Object.entries(REALM_ALIASES).find(([, slugs]) => slugs.includes(realm))?.[0] ?? `#${realm}`
}

/**
 * Raider.IO answers 400 both for an unknown character ("Could not find requested character")
 * and for a realm it does not know ("Failed to find realm roleplay in region eu"). The second
 * is our configuration, not the character: it must not read as "unknown character".
 */
function isUnknownRealm(res: HttpResult): boolean {
  return res.status === 400 && /failed to find realm/i.test(str(at(res.body, 'message')) ?? '')
}

export class RaiderIoClient {
  private readonly options: RaiderIoOptions

  constructor(options: RaiderIoOptions) {
    this.options = options
  }

  async fetchCharacter(character: Character, opts: QueueOptions = {}): Promise<DraftSnapshot> {
    if (!character.surname) throw new ValidationError(NO_SURNAME_MESSAGE)
    const res = await this.profile(character.name, character.surname, 'gear,talents', opts)
    // Raider.IO answers 400 "Could not find requested character" for unknown names.
    if (res.status === 400 || res.status === 404)
      throw new HttpError(404, 'armory_not_found', raiderIoNotFoundMessage(character.name, character.surname))
    if (res.status !== 200 || !isObject(res.body)) throw this.badResponse()
    assertSameClass(character, classFromName(str(res.body.class)), 'armory')
    return mapRaiderIoProfile(res.body, {
      cls: character.class,
      faction: this.options.faction,
      fallbackCapturedAt: new Date(this.options.clock.now()).toISOString(),
    })
  }

  /**
   * Class, race, level, faction, guild and talent points, without the gear; null when
   * Raider.IO does not know the character on our ruleset. Throws HttpError on failure.
   */
  async lookupCharacter(name: string, surname: string, opts: QueueOptions = {}): Promise<RaiderIoSummary | null> {
    const res = await this.profile(name, surname, 'guild,talents', opts)
    if (res.status === 400 || res.status === 404) return null
    if (res.status !== 200 || !isObject(res.body)) throw this.badResponse()
    return mapRaiderIoSummary(res.body, { faction: this.options.faction })
  }

  /**
   * Raider.IO's own site search (undocumented, best effort): characters whose name starts with
   * `term`, about 50 at most across every region, ruleset and faction, of which only ours are
   * kept. Throws HttpError on failure.
   */
  async searchCharacters(term: string, opts: QueueOptions = {}): Promise<RaiderIoSearchHit[]> {
    return parseRaiderIoSearch(await this.search(term, opts), this.ourRealms())
  }

  /** Names of the guilds of our region, ruleset and faction the site search finds for `term`. Throws HttpError on failure. */
  async searchGuilds(term: string, opts: QueueOptions = {}): Promise<string[]> {
    return parseRaiderIoGuildSearch(await this.search(term, opts), this.ourRealms())
  }

  /**
   * The character with exactly this name on another ruleset of our region, per Raider.IO's
   * search: profiles are asked on our ruleset only, and names are unique per region. Null when
   * the search does not show it elsewhere. Throws HttpError on failure.
   */
  async findOnOtherRuleset(name: string, surname: string, opts: QueueOptions = {}): Promise<RaiderIoElsewhere | null> {
    const full = fullName(name, surname)
    const { region, realms } = this.ourRealms()
    return findOnOtherRealm(await this.search(full, opts), { region, realms, name: full })
  }

  private ourRealms(): { region: string; realms: readonly string[]; faction: 'Alliance' | 'Horde' } {
    const { region, ruleset, faction } = this.options
    return { region, realms: REALM_ALIASES[ruleset] ?? [ruleset], faction }
  }

  /** The site search's answer (an object). */
  private async search(term: string, opts: QueueOptions): Promise<Record<string, unknown>> {
    const http = this.options.searchHttp ?? this.options.http
    const res = await this.send(http, `${SITE}/api/search?term=${encodeURIComponent(term)}`, opts)
    if (res.status !== 200 || !isObject(res.body)) throw this.badResponse()
    return res.body
  }

  private async profile(name: string, surname: string, fields: string, opts: QueueOptions): Promise<HttpResult> {
    const { region, ruleset, http } = this.options
    const realm = raiderIoRealm(ruleset)
    const url =
      `${SITE}/api/v1/characters/profile?region=${encodeURIComponent(region)}` +
      `&realm=${encodeURIComponent(realm)}&name=${encodeURIComponent(fullName(name, surname))}&fields=${fields}`
    const res = await this.send(http, url, opts)
    if (isUnknownRealm(res))
      throw new HttpError(
        502,
        'armory_config',
        `Raider.IO ne connaît pas le type de royaume « ${realm} » du site : un officier doit vérifier GUILD_RULESET.`,
      )
    return res
  }

  private async send(http: HttpClient, url: string, opts: QueueOptions = {}): Promise<HttpResult> {
    try {
      return await http.send(url, { maxWaitMs: opts.maxWaitMs })
    } catch (err) {
      throw err instanceof UpstreamError ? upstreamHttpError(err, RAIDERIO_LABEL, 'armory') : err
    }
  }

  private badResponse(): HttpError {
    return upstreamHttpError(new UpstreamError('bad_response', this.options.http.name), RAIDERIO_LABEL, 'armory')
  }
}

function factionOf(v: string | null): 'Alliance' | 'Horde' | null {
  const lower = v?.toLowerCase()
  return lower === 'alliance' ? 'Alliance' : lower === 'horde' ? 'Horde' : null
}

/** "Prénom Nom" → its two parts; null for anything else. */
function splitFullName(full: string | null): { name: string; surname: string | null } | null {
  const parts = full?.split(/\s+/).filter(Boolean) ?? []
  if (parts.length === 0 || parts.length > 2) return null
  return { name: parts[0]!, surname: parts[1] ?? null }
}

/**
 * Characters of a search response on our region, ruleset (any of `realms`) and faction (pure).
 * Guilds and other match types are skipped.
 */
export function parseRaiderIoSearch(
  body: unknown,
  filter: { region: string; realms: readonly string[]; faction: 'Alliance' | 'Horde' },
): RaiderIoSearchHit[] {
  const region = filter.region.toLowerCase()
  const realms = filter.realms.map((r) => r.toLowerCase())
  const hits: RaiderIoSearchHit[] = []
  for (const match of arr(at(body, 'matches'))) {
    if (str(at(match, 'type')) !== 'character') continue
    const data = at(match, 'data')
    if (str(at(data, 'region', 'slug'))?.toLowerCase() !== region) continue
    const realm = [str(at(data, 'realm', 'slug')), str(at(data, 'realm', 'altSlug'))].map((r) => r?.toLowerCase())
    if (!realm.some((r) => r != null && realms.includes(r))) continue
    if (factionOf(str(at(data, 'faction'))) !== filter.faction) continue
    const parts = splitFullName(str(at(data, 'name')) ?? str(at(match, 'name')))
    if (!parts) continue
    hits.push({
      ...parts,
      cls:
        classFromBlizzardId(posInt(at(data, 'class', 'id'))) ??
        classFromName(str(at(data, 'class', 'slug')) ?? str(at(data, 'class', 'name'))),
    })
  }
  return hits
}

/** Names of the guilds of a search response on our region, ruleset (any of `realms`) and faction (pure). */
export function parseRaiderIoGuildSearch(
  body: unknown,
  filter: { region: string; realms: readonly string[]; faction: 'Alliance' | 'Horde' },
): string[] {
  const region = filter.region.toLowerCase()
  const realms = filter.realms.map((r) => r.toLowerCase())
  const names: string[] = []
  for (const match of arr(at(body, 'matches'))) {
    if (str(at(match, 'type')) !== 'guild') continue
    const data = at(match, 'data')
    if (str(at(data, 'region', 'slug'))?.toLowerCase() !== region) continue
    const realm = [str(at(data, 'realm', 'slug')), str(at(data, 'realm', 'altSlug'))].map((r) => r?.toLowerCase())
    if (!realm.some((r) => r != null && realms.includes(r))) continue
    if (factionOf(str(at(data, 'faction'))) !== filter.faction) continue
    const name = (str(at(data, 'name')) ?? str(at(match, 'name')))?.trim()
    if (name && !names.includes(name)) names.push(name)
  }
  return names
}

/**
 * The character of a search response named exactly `name` ("Prénom Nom", case aside) in our
 * region but on none of `realms` (pure); null when there is none.
 */
export function findOnOtherRealm(
  body: unknown,
  filter: { region: string; realms: readonly string[]; name: string },
): RaiderIoElsewhere | null {
  const region = filter.region.toLowerCase()
  const realms = filter.realms.map((r) => r.toLowerCase())
  const wanted = filter.name.normalize('NFC').trim().toLocaleLowerCase('fr-FR')
  for (const match of arr(at(body, 'matches'))) {
    if (str(at(match, 'type')) !== 'character') continue
    const data = at(match, 'data')
    if (str(at(data, 'region', 'slug'))?.toLowerCase() !== region) continue
    const full = str(at(data, 'name')) ?? str(at(match, 'name'))
    if (full?.normalize('NFC').trim().toLocaleLowerCase('fr-FR') !== wanted) continue
    const realm = str(at(data, 'realm', 'slug'))?.toLowerCase()
    const altRealm = str(at(data, 'realm', 'altSlug'))?.toLowerCase()
    if (!realm || realms.includes(realm) || (altRealm != null && realms.includes(altRealm))) continue
    const parts = splitFullName(full)
    if (!parts) continue
    return {
      ...parts,
      cls:
        classFromBlizzardId(posInt(at(data, 'class', 'id'))) ??
        classFromName(str(at(data, 'class', 'slug')) ?? str(at(data, 'class', 'name'))),
      faction: factionOf(str(at(data, 'faction'))),
      ruleset: rulesetOfRealm(realm),
    }
  }
  return null
}

/** Reads a profile asked with fields=guild,talents (pure). */
export function mapRaiderIoSummary(body: unknown, opts: { faction: 'Alliance' | 'Horde' }): RaiderIoSummary {
  const parts = splitFullName(str(at(body, 'name')))
  const faction = factionOf(str(at(body, 'faction')))
  const avatar = str(at(body, 'thumbnail_url'))
  return {
    name: parts?.name ?? null,
    surname: parts?.surname ?? null,
    cls: classFromName(str(at(body, 'class'))),
    level: posInt(at(body, 'level')),
    race: raceLabel(str(at(body, 'race')), { faction: faction ?? opts.faction }),
    faction,
    guild: str(at(body, 'guild', 'name')),
    points: arr(at(body, 'talentLoadout', 'spec', 'pointAllocation')).map(num),
    avatarUrl: avatar && /^https:\/\/[^\s"'<>]+$/.test(avatar) ? avatar : null,
  }
}

/** Maps a Raider.IO character profile (fields=gear,talents) to a draft snapshot (pure). */
export function mapRaiderIoProfile(
  body: unknown,
  opts: { cls: ClassKey; faction: 'Alliance' | 'Horde'; fallbackCapturedAt: string },
): DraftSnapshot {
  const warnings: string[] = []
  const items: DraftItem[] = []
  const rawItems = at(body, 'gear', 'items')
  if (isObject(rawItems)) {
    for (const [key, raw] of Object.entries(rawItems)) {
      const slot = slotFromRaiderIo(key)
      const itemId = posInt(at(raw, 'item_id'))
      if (!slot || !itemId) {
        warnings.push(`raider.io item skipped (slot ${key})`)
        continue
      }
      const quality = num(at(raw, 'item_quality'))
      items.push({
        slot,
        itemId,
        name: str(at(raw, 'name')),
        nameFr: null,
        quality: quality != null && Number.isInteger(quality) && quality >= 0 && quality <= 7 ? quality : null,
        icon: str(at(raw, 'icon')),
        itemLevel: posInt(at(raw, 'item_level')),
        enchantId: posInt(at(raw, 'enchant')),
        enchant: null,
        suffixId: null,
        extra: intList(at(raw, 'bonuses')),
        twoHand: null,
      })
    }
  }
  const crawled = str(at(body, 'last_crawled_at'))
  const crawledAt = crawled ? Date.parse(crawled) : Number.NaN
  return {
    source: 'raiderio',
    // When Raider.IO last read the character, which can be days ago.
    capturedAt: Number.isNaN(crawledAt) ? opts.fallbackCapturedAt : new Date(crawledAt).toISOString(),
    items: sortBySlot(items),
    level: posInt(at(body, 'level')),
    race: raceLabel(str(at(body, 'race')), { faction: opts.faction }),
    guild: str(at(body, 'guild', 'name')),
    talents: treesFromPoints(opts.cls, arr(at(body, 'talentLoadout', 'spec', 'pointAllocation')).map(num)),
    ranks: null,
    specHint: null,
    reportedItemLevel: posInt(at(body, 'gear', 'item_level_equipped')),
    warnings,
  }
}
