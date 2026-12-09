// Armory directory: suggestions while a name is typed, then the armory's own record of the
// character picked (class, level, race, guild, spec, portrait), so nobody picks a class by
// hand. Lookups use Battle.net when a key is set, Raider.IO otherwise. Suggestions come from
// the site's roster, the armory roster of the guild set in Réglages (Battle.net) and
// Raider.IO's name search; a source that fails or is slow is left out, never an error.
// Messages say what happened, never what to do instead: the site shows its manual form, the
// Discord bot asks for the class option or the modal again.

import { HttpError } from '../errors.ts'
import { normalizeName } from '../names.ts'
import type { Repo } from '../repo.ts'
import type { ArmoryDirectory } from '../services.ts'
import { characterSlug } from '../../shared/armory.ts'
import type { ArmoryCharacter, ArmoryGuild, ArmoryLookup, Settings } from '../../shared/types.ts'
import {
  avatarFromMedia,
  guildSlugCandidates,
  mapBattleNetGuild,
  mapBattleNetSummary,
  mapGuildRoster,
  notFoundError,
  rulesetMismatch,
  talentsFromSpecializations,
  type BattleNetClient,
  type QueueOptions,
} from './battlenet.ts'
import { TtlCache } from './cache.ts'
import { INTERACTIVE_WAIT_MS } from './http.ts'
import { rulesetLabel } from './identity.ts'
import { foldName, parseQuery, rankSuggestions, searchRoster, type ArmoryEntry, type NameQuery } from './name-search.ts'
import { raiderIoNotFoundMessage, type RaiderIoClient, type RaiderIoElsewhere } from './raiderio.ts'
import { detectSpec, treesFromPoints } from './talents.ts'
import { fullName } from './text.ts'
import type { Clock, Logger } from './types.ts'

const MINUTE_MS = 60_000
/** The guild's armory roster is asked again after this long... */
const GUILD_ROSTER_TTL_MS = 30 * MINUTE_MS
/** ...and an older copy keeps serving this long while Blizzard fails. */
const GUILD_ROSTER_STALE_MS = 6 * 60 * MINUTE_MS
/** After a failed roster request, searches do not ask again before this delay (one per keystroke otherwise). */
const GUILD_ROSTER_RETRY_MS = MINUTE_MS
/** Raider.IO's search is asked from this many letters on. */
const RAIDERIO_MIN_LETTERS = 3
const RAIDERIO_SEARCH_TTL_MS = 10 * MINUTE_MS
const RAIDERIO_SEARCH_ENTRIES = 200
/** Lookups are kept this long, so the confirmation and the creation that follows ask once. */
const LOOKUP_TTL_MS = 5 * MINUTE_MS
const LOOKUP_ENTRIES = 200
/**
 * A lookup slower than this answers `unavailable` (its answer still fills the cache). The same
 * limit as the Discord bot's (LOOKUP_TIMEOUT_MS): nobody waits on a page for longer.
 */
const LOOKUP_BUDGET_MS = 10_000
/**
 * A source slower than this is left out of the search being typed; its answer still fills the
 * cache. Kept under the Discord bot's 2 s for an autocompletion (AUTOCOMPLETE_BUDGET_MS): past
 * that, the bot drops the whole answer and suggests the roster alone.
 */
const SEARCH_BUDGET_MS = 1800
/** A source that keeps failing is logged again after this long. */
const FAILURE_LOG_INTERVAL_MS = 10 * MINUTE_MS

/** Interactive calls (someone waits on them) never queue for long behind other work. */
const INTERACTIVE: QueueOptions = { maxWaitMs: INTERACTIVE_WAIT_MS }

export const NO_ARMORY_MESSAGE = 'L’armurerie n’est pas disponible sur ce site.'
const SLOW_LOOKUP_MESSAGE = 'L’armurerie met trop de temps à répondre. Réessaie dans quelques minutes.'
const INVALID_NAME_MESSAGE = 'Prénom et nom de famille invalides : lettres uniquement, de 2 à 24.'

export interface ArmoryDirectoryDeps {
  repo: Repo
  /** The guild's faction and ruleset slug (lower case). */
  faction: 'Alliance' | 'Horde'
  ruleset: string
  /** Lookups, the guild and its roster; null without a Battle.net key. */
  battlenet: Pick<BattleNetClient, 'characterSummary' | 'characterMedia' | 'characterSpecializations' | 'guild' | 'guildRoster'> | null
  /**
   * Lookups when there is no Battle.net key; findOnOtherRuleset (optional) tells a character of
   * another ruleset from an unknown one.
   */
  raiderio: (Pick<RaiderIoClient, 'lookupCharacter'> & Partial<Pick<RaiderIoClient, 'findOnOtherRuleset'>>) | null
  /** Name search beyond the guild; searchGuilds (optional) finds a guild name typed without its accents. */
  raiderioSearch: (Pick<RaiderIoClient, 'searchCharacters'> & Partial<Pick<RaiderIoClient, 'searchGuilds'>>) | null
  clock: Clock
  log: Logger
  /** Longest wait for a source during a search (ms). */
  searchBudgetMs?: number
  /** Longest wait for a lookup (ms). */
  lookupBudgetMs?: number
}

/** What the armory says about a character, cached; roster and guild membership are added on each read. */
type ArmoryRecord = Omit<ArmoryCharacter, 'characterId' | 'inGuild'>
/** portrait: false when the portrait was not asked (the bot has no use for it): a page asks for it later. */
type FoundOutcome = { status: 'found'; record: ArmoryRecord; portrait: boolean }
type Outcome = FoundOutcome | { status: 'not_found'; message: string }

function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** Logs a source's failure once, again every 10 minutes while it keeps failing, and its recovery. */
function failureReporter(log: Logger, clock: Clock, what: string) {
  let failing = false
  let loggedAt = 0
  return {
    failed(err: unknown) {
      const now = clock.now()
      if (!failing || now - loggedAt >= FAILURE_LOG_INTERVAL_MS) {
        log.warn(`${what} unavailable: ${errorMessage(err)}`)
        loggedAt = now
      }
      failing = true
    },
    ok() {
      if (failing) log.info(`${what} answers again`)
      failing = false
    },
  }
}

const sameText = (a: string, b: string) =>
  a.normalize('NFC').trim().toLocaleLowerCase('fr-FR') === b.normalize('NFC').trim().toLocaleLowerCase('fr-FR')

/** Letters only, accents and case aside: "Fraternité de l’Ombre" and "fraternite de l ombre" are the same name. */
function foldedWords(s: string): string {
  return foldName(s)
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .join(' ')
}

function decodeSlug(slug: string): string {
  try {
    return decodeURIComponent(slug)
  } catch {
    return slug
  }
}

/** The character's guild is the one set in Réglages: same armory slug or name, else the guild name itself. */
function isOurGuild(guild: ArmoryCharacter['guild'], settings: Settings): boolean {
  if (!guild) return false
  const ours = settings.armoryGuild
  if (!ours) return sameText(guild.name, settings.guildName)
  return (guild.slug != null && sameText(decodeSlug(guild.slug), decodeSlug(ours.slug))) || sameText(guild.name, ours.name)
}

const FACTION_NAMES = { Alliance: 'l’Alliance', Horde: 'la Horde' } as const

/** Why the character cannot raid with the guild, in French; ruleset first (another world altogether). */
function problemOf(
  who: string,
  found: { faction: 'Alliance' | 'Horde' | null; otherRuleset: string | null },
  guild: { faction: 'Alliance' | 'Horde'; ruleset: string },
): Pick<ArmoryCharacter, 'problem' | 'problemMessage'> {
  if (found.otherRuleset) {
    const where = found.otherRuleset.startsWith('#') ? 'dans un autre mode de jeu' : `en mode ${rulesetLabel(found.otherRuleset)}`
    return {
      problem: 'wrong_ruleset',
      problemMessage: `Sur l’armurerie, ${who} joue ${where}, pas en mode ${rulesetLabel(guild.ruleset)} comme la guilde : ce personnage ne peut pas raider avec elle.`,
    }
  }
  if (found.faction && found.faction !== guild.faction)
    return {
      problem: 'wrong_faction',
      problemMessage: `${who} est de ${FACTION_NAMES[found.faction]}, alors que la guilde est de ${FACTION_NAMES[guild.faction]} : ce personnage ne peut pas raider avec elle.`,
    }
  return { problem: null, problemMessage: null }
}

/** French message for a lookup the source could not answer: what happened, and when to try again. */
function unavailableMessage(err: unknown): string {
  const reason = err instanceof HttpError ? err.message : 'L’armurerie ne répond pas pour le moment. Réessaie dans quelques minutes.'
  return reason.replace(/\s*\.?$/, '.')
}

type Settled<T> = { ok: true; value: T } | { ok: false; error: unknown }

/** The work's outcome, or null once `ms` have passed (the work goes on; a late failure is swallowed here). */
function settleWithin<T>(work: Promise<T>, ms: number): Promise<Settled<T> | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), ms)
    timer.unref?.()
    work.then(
      (value) => {
        clearTimeout(timer)
        resolve({ ok: true, value })
      },
      (error: unknown) => {
        clearTimeout(timer)
        resolve({ ok: false, error })
      },
    )
  })
}

/** Resolves to the work's result, or to [] when it fails or once `ms` have passed (the work goes on and fills its cache). */
async function within<T>(work: Promise<T[]>, ms: number): Promise<T[]> {
  const settled = await settleWithin(work, ms)
  return settled?.ok ? settled.value : []
}

/** Raider.IO's search term: the typed words, accents kept, separated by spaces. */
function raiderIoTerm(query: NameQuery): string {
  return query.text
    .toLocaleLowerCase('fr-FR')
    .split(/[^\p{L}]+/u)
    .filter(Boolean)
    .join(' ')
}

export function createArmoryDirectory(deps: ArmoryDirectoryDeps): ArmoryDirectory {
  const { repo, battlenet, raiderio, raiderioSearch, clock, log } = deps
  const ruleset = deps.ruleset.trim().toLowerCase()
  const budgetMs = deps.searchBudgetMs ?? SEARCH_BUDGET_MS
  const lookupBudgetMs = deps.lookupBudgetMs ?? LOOKUP_BUDGET_MS
  const report = {
    roster: failureReporter(log, clock, 'guild roster (battle.net)'),
    raiderio: failureReporter(log, clock, 'raider.io search'),
    lookup: failureReporter(log, clock, 'character lookup'),
  }

  // ---- guild roster (Battle.net) ---------------------------------------------

  let rosterCopy: { slug: string; members: ArmoryEntry[]; fetchedAt: number } | null = null
  let rosterRequest: { slug: string; promise: Promise<ArmoryEntry[] | null> } | null = null
  let rosterRetryAt = 0

  /** Members of the guild, null when Blizzard failed. */
  async function fetchRoster(slug: string): Promise<ArmoryEntry[] | null> {
    try {
      const doc = await battlenet!.guildRoster(slug, INTERACTIVE)
      report.roster.ok()
      if (doc == null) log.warn(`guild ${slug} is not on the armory any more: its members are not suggested`)
      const members = doc == null ? [] : mapGuildRoster(doc)
      rosterCopy = { slug, members, fetchedAt: clock.now() }
      return members
    } catch (err) {
      rosterRetryAt = clock.now() + GUILD_ROSTER_RETRY_MS
      report.roster.failed(err)
      return null
    }
  }

  /** The guild's members: cached 30 minutes, a copy up to 6 hours old while Blizzard fails. */
  async function guildMembers(guild: ArmoryGuild): Promise<ArmoryEntry[]> {
    const usable = (maxAgeMs: number) =>
      rosterCopy?.slug === guild.slug && clock.now() - rosterCopy.fetchedAt < maxAgeMs ? rosterCopy.members : null
    const fresh = usable(GUILD_ROSTER_TTL_MS)
    if (fresh) return fresh
    if (clock.now() < rosterRetryAt) return usable(GUILD_ROSTER_STALE_MS) ?? []
    let request = rosterRequest?.slug === guild.slug ? rosterRequest : null
    if (!request) {
      const started = { slug: guild.slug, promise: fetchRoster(guild.slug) }
      rosterRequest = request = started
      void started.promise.finally(() => {
        if (rosterRequest === started) rosterRequest = null
      })
    }
    return (await request.promise) ?? usable(GUILD_ROSTER_STALE_MS) ?? []
  }

  // ---- Raider.IO search ---------------------------------------------------------

  const raiderIoResults = new TtlCache<string, ArmoryEntry[]>({ maxEntries: RAIDERIO_SEARCH_ENTRIES, ttlMs: RAIDERIO_SEARCH_TTL_MS, clock })
  const raiderIoRequests = new Map<string, Promise<ArmoryEntry[]>>()

  /** Raider.IO's characters for the query, cached per query 10 minutes; [] when it fails. */
  function searchRaiderIo(query: NameQuery): Promise<ArmoryEntry[]> {
    const key = query.words.join(' ')
    const cached = raiderIoResults.get(key)
    if (cached) return Promise.resolve(cached)
    let request = raiderIoRequests.get(key)
    if (!request) {
      request = raiderioSearch!
        // An answer later than the search's budget is no use to anyone: such a request is not queued.
        .searchCharacters(raiderIoTerm(query), { maxWaitMs: budgetMs })
        .then((hits) => {
          report.raiderio.ok()
          const entries = hits.map((h): ArmoryEntry => ({ name: h.name, surname: h.surname, cls: h.cls, level: null }))
          raiderIoResults.set(key, entries)
          return entries
        })
        .catch((err: unknown) => {
          report.raiderio.failed(err)
          return []
        })
        .finally(() => raiderIoRequests.delete(key))
      raiderIoRequests.set(key, request)
    }
    return request
  }

  async function search(query: string, opts: { limit?: number } = {}) {
    const parsed = parseQuery(query)
    if (!parsed) return []
    const { armoryGuild } = repo.getSettings()
    const [guild, raiderIoHits] = await Promise.all([
      armoryGuild && battlenet ? within(guildMembers(armoryGuild), budgetMs) : [],
      raiderioSearch && parsed.letters >= RAIDERIO_MIN_LETTERS ? within(searchRaiderIo(parsed), budgetMs) : [],
    ])
    return rankSuggestions(parsed, { roster: repo.listAllCharacters(), guild, raiderio: raiderIoHits }, opts.limit)
  }

  // ---- lookup -------------------------------------------------------------------

  const lookups = new TtlCache<string, Outcome>({ maxEntries: LOOKUP_ENTRIES, ttlMs: LOOKUP_TTL_MS, clock })
  const lookupRequests = new Map<string, Promise<Outcome>>()

  function unknownClass(name: string, surname: string): HttpError {
    return new HttpError(502, 'armory_unknown_class', `L’armurerie donne une classe inconnue pour ${fullName(name, surname)}.`)
  }

  async function fromBattleNet(
    bnet: NonNullable<ArmoryDirectoryDeps['battlenet']>,
    name: string,
    surname: string,
    slug: string,
    portrait: boolean,
  ): Promise<Outcome> {
    const doc = await bnet.characterSummary(slug, INTERACTIVE)
    if (doc == null) return { status: 'not_found', message: notFoundError({ name, surname }).message }
    const summary = mapBattleNetSummary(doc, { faction: deps.faction })
    const cls = summary.cls
    if (!cls) throw unknownClass(name, surname)
    // The portrait and the spec are a plus: the lookup stands without them.
    const [media, specializations] = await Promise.allSettled([
      portrait ? bnet.characterMedia(slug, INTERACTIVE) : Promise.resolve(null),
      bnet.characterSpecializations(slug, INTERACTIVE),
    ])
    for (const extra of [media, specializations])
      if (extra.status === 'rejected') log.warn(`lookup of ${fullName(name, surname)}: ${errorMessage(extra.reason)}`)
    const talents = specializations.status === 'fulfilled' ? talentsFromSpecializations(cls, specializations.value) : null
    const record: ArmoryRecord = {
      name: normalizeName(summary.name) ?? name,
      surname: normalizeName(summary.surname) ?? surname,
      class: cls,
      level: summary.level,
      race: summary.race,
      faction: summary.faction,
      guild: summary.guild ? { name: summary.guild.name, slug: summary.guild.slug } : null,
      detectedSpec: talents ? detectSpec(cls, { trees: talents.talents, ranks: talents.ranks }) : null,
      avatarUrl: media.status === 'fulfilled' ? avatarFromMedia(media.value) : null,
      source: 'battlenet',
      problem: null,
      problemMessage: null,
    }
    const problem = problemOf(
      fullName(record.name, record.surname),
      { faction: summary.faction, otherRuleset: rulesetMismatch(doc, ruleset) },
      { faction: deps.faction, ruleset },
    )
    return { status: 'found', record: { ...record, ...problem }, portrait }
  }

  /**
   * Raider.IO's profile is asked on the guild's ruleset only: its search tells whether the name
   * plays on another one. Best effort: a failure counts as no.
   */
  async function onOtherRuleset(rio: NonNullable<ArmoryDirectoryDeps['raiderio']>, name: string, surname: string): Promise<Outcome | null> {
    if (!rio.findOnOtherRuleset) return null
    let hit: RaiderIoElsewhere | null
    try {
      hit = await rio.findOnOtherRuleset(name, surname, INTERACTIVE)
    } catch (err) {
      log.warn(`lookup of ${fullName(name, surname)} on the other rulesets: ${errorMessage(err)}`)
      return null
    }
    if (!hit?.cls) return null
    const record: ArmoryRecord = {
      name: normalizeName(hit.name) ?? name,
      surname: normalizeName(hit.surname) ?? surname,
      class: hit.cls,
      level: null,
      race: null,
      faction: hit.faction,
      guild: null,
      detectedSpec: null,
      avatarUrl: null,
      source: 'raiderio',
      problem: null,
      problemMessage: null,
    }
    const problem = problemOf(
      fullName(record.name, record.surname),
      { faction: hit.faction, otherRuleset: hit.ruleset },
      { faction: deps.faction, ruleset },
    )
    return { status: 'found', record: { ...record, ...problem }, portrait: true }
  }

  async function fromRaiderIo(rio: NonNullable<ArmoryDirectoryDeps['raiderio']>, name: string, surname: string): Promise<Outcome> {
    const found = await rio.lookupCharacter(name, surname, INTERACTIVE)
    if (!found)
      return (await onOtherRuleset(rio, name, surname)) ?? { status: 'not_found', message: raiderIoNotFoundMessage(name, surname) }
    const cls = found.cls
    if (!cls) throw unknownClass(name, surname)
    const record: ArmoryRecord = {
      name: normalizeName(found.name) ?? name,
      surname: normalizeName(found.surname) ?? surname,
      class: cls,
      level: found.level,
      race: found.race,
      faction: found.faction,
      guild: found.guild ? { name: found.guild, slug: null } : null,
      detectedSpec: detectSpec(cls, { trees: treesFromPoints(cls, found.points) }),
      avatarUrl: found.avatarUrl,
      source: 'raiderio',
      problem: null,
      problemMessage: null,
    }
    // Raider.IO was asked on the guild's ruleset: only the faction can be wrong.
    const problem = problemOf(fullName(record.name, record.surname), { faction: found.faction, otherRuleset: null }, { faction: deps.faction, ruleset })
    return { status: 'found', record: { ...record, ...problem }, portrait: true }
  }

  /** The source's answer for this exact name. */
  function askSource(name: string, surname: string, slug: string, portrait: boolean): Promise<Outcome> {
    return battlenet ? fromBattleNet(battlenet, name, surname, slug, portrait) : fromRaiderIo(raiderio!, name, surname)
  }

  /** A guild member the armory does not show (under level 10, never logged out): what the guild roster says. */
  function fromGuildRoster(member: ArmoryEntry, guild: ArmoryGuild): Outcome | null {
    const name = normalizeName(member.name)
    const surname = normalizeName(member.surname)
    if (!name || !surname || !member.cls) return null
    const record: ArmoryRecord = {
      name,
      surname,
      class: member.cls,
      level: member.level,
      race: null,
      // The guild was only kept for our faction and ruleset (resolveGuild): so are its members.
      faction: deps.faction,
      guild: { name: guild.name, slug: guild.slug },
      detectedSpec: null,
      avatarUrl: null,
      source: 'battlenet',
      problem: null,
      problemMessage: null,
    }
    return { status: 'found', record, portrait: true }
  }

  /**
   * The armory does not know the name as typed. A guild member hidden on the armory still has
   * its class in the guild roster; and a name typed without its accents ("Evangeline" for
   * "Evangéline") is found through its spelling in the guild roster, else in Raider.IO's search,
   * both indifferent to accents. Only when one character has that name: never a guess between two.
   */
  async function fromOtherSpelling(name: string, surname: string, slug: string, portrait: boolean): Promise<Outcome | null> {
    const { armoryGuild } = repo.getSettings()
    const members = armoryGuild && battlenet ? await guildMembers(armoryGuild) : []
    const member = members.find((m) => characterSlug(m.name, m.surname) === slug)
    if (member && armoryGuild) return fromGuildRoster(member, armoryGuild)
    const typed = foldedWords(fullName(name, surname))
    const twins = (entries: readonly ArmoryEntry[]) => {
      const bySlug = new Map<string, ArmoryEntry>()
      for (const e of entries) {
        const other = characterSlug(e.name, e.surname)
        if (other && other !== slug && foldedWords(fullName(e.name, e.surname)) === typed) bySlug.set(other, e)
      }
      return [...bySlug.values()]
    }
    let candidates = twins(members)
    if (candidates.length === 0 && raiderioSearch) {
      const query = parseQuery(fullName(name, surname))
      if (query) candidates = twins(await searchRaiderIo(query))
    }
    if (candidates.length !== 1) return null
    const spelled = candidates[0]!
    const spelledName = normalizeName(spelled.name)
    const spelledSurname = normalizeName(spelled.surname)
    if (!spelledName || !spelledSurname) return null
    const spelledSlug = characterSlug(spelledName, spelledSurname)!
    // Asked directly (no fallback of its own): two spellings must never wait on each other.
    let again = lookups.get(spelledSlug)
    if (!again) {
      again = await askSource(spelledName, spelledSurname, spelledSlug, portrait)
      lookups.set(spelledSlug, again)
    }
    if (again.status === 'found') return again
    return armoryGuild && members.includes(spelled) ? fromGuildRoster(spelled, armoryGuild) : null
  }

  async function fetchOutcome(name: string, surname: string, slug: string, portrait: boolean): Promise<Outcome> {
    const outcome = await askSource(name, surname, slug, portrait)
    if (outcome.status === 'found') return outcome
    return (await fromOtherSpelling(name, surname, slug, portrait)) ?? outcome
  }

  /** One request per character at a time; the answer is cached for 5 minutes. */
  function loadOutcome(name: string, surname: string, slug: string, portrait: boolean): Promise<Outcome> {
    let request = lookupRequests.get(slug)
    if (!request) {
      request = fetchOutcome(name, surname, slug, portrait)
        .then(
          (outcome) => {
            report.lookup.ok()
            lookups.set(slug, outcome)
            return outcome
          },
          (err: unknown) => {
            report.lookup.failed(err)
            throw err
          },
        )
        .finally(() => lookupRequests.delete(slug))
      lookupRequests.set(slug, request)
    }
    return request
  }

  /** The portrait of a character first looked up without it. Best effort: the record stands without it. */
  async function addPortrait(slug: string, outcome: FoundOutcome): Promise<Outcome> {
    const { record } = outcome
    let avatarUrl: string | null = null
    try {
      const media = await battlenet!.characterMedia(characterSlug(record.name, record.surname)!, INTERACTIVE)
      avatarUrl = avatarFromMedia(media)
    } catch (err) {
      log.warn(`portrait of ${fullName(record.name, record.surname)}: ${errorMessage(err)}`)
    }
    const next: Outcome = { ...outcome, record: { ...record, avatarUrl }, portrait: true }
    lookups.set(slug, next)
    return next
  }

  async function lookup(rawName: string, rawSurname: string, opts: { portrait?: boolean } = {}): Promise<ArmoryLookup> {
    const name = normalizeName(rawName)
    const surname = normalizeName(rawSurname)
    if (!name || !surname) return { status: 'not_found', message: INVALID_NAME_MESSAGE }
    if (!battlenet && !raiderio) return { status: 'unavailable', message: NO_ARMORY_MESSAGE }
    const slug = characterSlug(name, surname)!
    const portrait = opts.portrait !== false
    const work = (async () => {
      const outcome = lookups.get(slug) ?? (await loadOutcome(name, surname, slug, portrait))
      return portrait && battlenet && outcome.status === 'found' && !outcome.portrait ? addPortrait(slug, outcome) : outcome
    })()
    const settled = await settleWithin(work, lookupBudgetMs)
    if (!settled) return { status: 'unavailable', message: SLOW_LOOKUP_MESSAGE }
    if (!settled.ok) return { status: 'unavailable', message: unavailableMessage(settled.error) }
    const outcome = settled.value
    if (outcome.status === 'not_found') return outcome
    // Roster and guild membership can change within the 5 minutes: read them now.
    const { record } = outcome
    return {
      status: 'found',
      character: {
        ...record,
        // A character who cannot raid with the guild is not in it, whatever its guild's name.
        inGuild: record.problem == null && isOurGuild(record.guild, repo.getSettings()),
        characterId: repo.findCharacterByName(record.name, record.surname)?.id ?? null,
      },
    }
  }

  // ---- guild ----------------------------------------------------------------------

  /** The guild by its name as given: undefined when no slug is on the armory, null when it is not ours. */
  async function guildBySpelling(name: string): Promise<ArmoryGuild | null | undefined> {
    for (const slug of guildSlugCandidates(name)) {
      const doc = await battlenet!.guild(slug, INTERACTIVE)
      if (doc == null) continue
      const guild = mapBattleNetGuild(doc)
      if (guild.faction && guild.faction !== deps.faction) {
        log.info(`guild "${name}" is ${guild.faction} on the armory, not ${deps.faction}: ignored`)
        return null
      }
      const otherRuleset = rulesetMismatch(doc, ruleset)
      if (otherRuleset) {
        log.info(`guild "${name}" plays on the ${otherRuleset} ruleset on the armory, not ${ruleset}: ignored`)
        return null
      }
      // Blizzard's own slug when it gives one: it addresses the roster from now on.
      const found = guild.slug ?? slug
      // Someone just checked the guild: its roster is asked again at the next search.
      if (rosterCopy?.slug === found) rosterCopy.fetchedAt = Math.min(rosterCopy.fetchedAt, clock.now() - GUILD_ROSTER_TTL_MS)
      return { name: guild.name ?? name.normalize('NFC').trim(), slug: found, memberCount: guild.memberCount ?? 0 }
    }
    return undefined
  }

  /**
   * The spelling of a guild name typed without its accents, from Raider.IO's guild search
   * (indifferent to accents); null when it does not show exactly one guild of ours by that name.
   */
  async function guildSpelling(name: string): Promise<string | null> {
    if (!raiderioSearch?.searchGuilds) return null
    let names: string[]
    try {
      names = await raiderioSearch.searchGuilds(name.normalize('NFC').trim(), INTERACTIVE)
    } catch (err) {
      log.warn(`guild "${name}" on raider.io: ${errorMessage(err)}`)
      return null
    }
    const typed = foldedWords(name)
    const asked = guildSlugCandidates(name)[0]
    const same = names.filter((n) => foldedWords(n) === typed && guildSlugCandidates(n)[0] !== asked)
    return same.length === 1 ? same[0]! : null
  }

  /** Battle.net only. Not found, other faction or ruleset: null. Upstream failures throw a French HttpError. */
  async function resolveGuild(name: string): Promise<ArmoryGuild | null> {
    if (!battlenet) return null
    const found = await guildBySpelling(name)
    if (found !== undefined) return found
    const spelled = await guildSpelling(name)
    return spelled ? ((await guildBySpelling(spelled)) ?? null) : null
  }

  return {
    enabled: battlenet != null || raiderio != null,
    search,
    lookup,
    resolveGuild,
  }
}

/** The directory without an armory: roster suggestions, no lookup, no guild. */
export function createRosterDirectory(repo: Repo, message = NO_ARMORY_MESSAGE): ArmoryDirectory {
  return {
    enabled: false,
    search: async (query, opts) => searchRoster(repo.listAllCharacters(), query, opts),
    lookup: async () => ({ status: 'unavailable', message }),
    resolveGuild: async () => null,
  }
}

function sameArmoryGuild(a: ArmoryGuild | null, b: ArmoryGuild | null): boolean {
  return a?.name === b?.name && a?.slug === b?.slug && a?.memberCount === b?.memberCount
}

/**
 * Looks the guild name of Réglages up on the armory and stores what was found (null when not
 * found), with how it went (armoryGuildStatus). Upstream errors propagate (HttpError) and leave
 * the stored guild as it was; without one, the failure is recorded first ('failed' and its
 * message), so Réglages does not blame the name. Nothing is stored when the name changed during
 * the lookup: the newer name gets its own.
 */
export async function syncArmoryGuild(
  repo: Repo,
  directory: Pick<ArmoryDirectory, 'resolveGuild'>,
): Promise<{ settings: Settings; changed: boolean }> {
  const { guildName } = repo.getSettings()
  let found: ArmoryGuild | null
  try {
    found = await directory.resolveGuild(guildName)
  } catch (err) {
    const current = repo.getSettings()
    if (current.guildName === guildName && !current.armoryGuild)
      repo.updateSettings({ armoryGuildStatus: 'failed', armoryGuildError: unavailableMessage(err) })
    throw err
  }
  const current = repo.getSettings()
  const status = found ? 'found' : 'not_found'
  if (current.guildName !== guildName || (sameArmoryGuild(found, current.armoryGuild) && current.armoryGuildStatus === status))
    return { settings: current, changed: false }
  return { settings: repo.updateSettings({ armoryGuild: found, armoryGuildStatus: status, armoryGuildError: null }), changed: true }
}
