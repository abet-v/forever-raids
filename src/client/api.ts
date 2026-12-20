// Typed HTTP client and TanStack Query hooks. Every server route has one function here.

import { useEffect } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query'
import type {
  ArmoryLookup,
  ArmorySuggestion,
  AuditEntry,
  Character,
  CharacterDetail,
  CharacterListItem,
  ClassKey,
  DiscordChannel,
  LiveEvent,
  PublicConfig,
  Raid,
  RaidDetail,
  RaidStatus,
  RaidSummary,
  SessionRole,
  Settings,
  Signup,
  SignupStatus,
  SpecKey,
} from '../shared/types.ts'
import type {
  LootAward,
  LootAwardWithRaid,
  LootImportResult,
  LootKind,
  LootOverview,
  LootPreview,
  RaidLoot,
} from '../shared/loot.ts'
import type { RaidRecap } from '../shared/recap.ts'
import type { AvailabilityWeek, PreferencesOverview, RaidPreferences, SlotAnswer, WeekAnswer } from '../shared/availability.ts'
import type { AssignmentRow, RaidStrat, StratNote } from '../shared/strat.ts'

export class ApiError extends Error {
  readonly status: number
  readonly code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  let res: Response
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal,
    })
  } catch (err) {
    // A request the query cancelled (the text changed meanwhile) is not a network failure.
    if (signal?.aborted) throw err
    throw new ApiError(0, 'network', 'Serveur injoignable, vérifie ta connexion')
  }
  if (!res.ok) {
    let data: { error?: string; message?: string } | null = null
    try {
      data = (await res.json()) as { error?: string; message?: string }
    } catch {
      data = null
    }
    throw new ApiError(res.status, data?.error ?? 'http', data?.message ?? `Erreur ${res.status}`)
  }
  return (await res.json()) as T
}

// ---------------------------------------------------------------------------
// inputs

export interface NewCharacterInput {
  /** "Name" or "Name Surname". */
  name: string
  surname?: string | null
  class: ClassKey
  spec: SpecKey
  offspec?: SpecKey | null
  note?: string | null
}

export interface RaidCreateInput {
  title: string
  instance: string
  size?: number
  startsAt: string
  durationMinutes?: number | null
  description?: string | null
  leader?: string | null
  announce?: boolean
}

export interface RaidPatchInput {
  title?: string
  instance?: string
  size?: number
  startsAt?: string
  durationMinutes?: number | null
  description?: string | null
  leader?: string | null
  status?: RaidStatus
  signupsLocked?: boolean
  logUrl?: string | null
  report?: string | null
  bossesKilled?: string[]
}

export interface SignupCreateInput {
  characterId?: number
  character?: NewCharacterInput
  status: SignupStatus
  spec?: SpecKey
  comment?: string | null
  actingAs?: string | null
}

export interface SignupPatchInput {
  status?: SignupStatus
  spec?: SpecKey
  comment?: string | null
  groupNo?: number | null
  groupPos?: number | null
  attended?: boolean | null
  actingAs?: string | null
}

export interface CharacterPatchInput {
  name?: string
  surname?: string | null
  class?: ClassKey
  spec?: SpecKey
  offspec?: SpecKey | null
  note?: string | null
  archived?: boolean
  discordUserId?: string | null
}

export interface CloseRaidInput {
  attendance: { signupId: number; attended: boolean | null }[]
  bossesKilled?: string[]
  logUrl?: string | null
  report?: string | null
}

export interface GroupAssignmentInput {
  signupId: number
  groupNo: number | null
  groupPos: number | null
}

export interface UpsertSignupResult {
  signup: Signup
  replaced: Signup[]
  created: boolean
}

export interface WeekAnswerInput {
  slots: SlotAnswer[]
  comment?: string | null
  actingAs?: string | null
}

export interface PreferencesInput {
  slots: SlotAnswer[]
  nights?: number | null
  instances?: string[]
  comment?: string | null
  actingAs?: string | null
}

export interface LootImportInput {
  /** The code of /butin export (!FRL1!...). */
  code: string
  /** Notes "present" for the sign-ups the game saw, where nobody noted the presence yet. */
  markAttendance: boolean
  /** Adds the bosses killed in game to the raid's. */
  markBosses: boolean
}

export interface LootAddInput {
  /** Item id, Wowhead link or game item string. */
  item: number | string
  /** Winner from the roster, or `playerName` as typed. */
  characterId?: number | null
  playerName?: string | null
  playerClass?: ClassKey | null
  kind: LootKind
  roll?: number | null
  bossKey?: string | null
  note?: string | null
  traded?: boolean
}

export interface LootPatchInput {
  characterId?: number | null
  playerName?: string | null
  playerClass?: ClassKey | null
  kind?: LootKind
  roll?: number | null
  bossKey?: string | null
  note?: string | null
  traded?: boolean
}

// ---------------------------------------------------------------------------
// raw endpoints

export const api = {
  config: () => request<PublicConfig>('GET', '/config'),
  login: (password: string) => request<{ role: SessionRole }>('POST', '/login', { password }),
  logout: () => request<{ ok: true }>('POST', '/logout'),

  raids: (scope: 'upcoming' | 'past' | 'all') => request<RaidSummary[]>('GET', `/raids?scope=${scope}`),
  raid: (id: number) => request<RaidDetail>('GET', `/raids/${id}`),
  /** discordError explains why the requested announcement did not go out (the raid exists anyway). */
  createRaid: (input: RaidCreateInput) => request<Raid & { discordError: string | null }>('POST', '/raids', input),
  updateRaid: (id: number, patch: RaidPatchInput) => request<Raid>('PATCH', `/raids/${id}`, patch),
  /** discordError: the raid is gone but its Discord announcement could not be removed. */
  deleteRaid: (id: number) => request<{ ok: true; discordError: string | null }>('DELETE', `/raids/${id}`),
  closeRaid: (id: number, input: CloseRaidInput) => request<RaidDetail>('POST', `/raids/${id}/close`, input),
  setGroups: (id: number, assignments: GroupAssignmentInput[]) =>
    request<Signup[]>('PUT', `/raids/${id}/groups`, { assignments }),
  announceRaid: (id: number) => request<{ url: string | null }>('POST', `/raids/${id}/announce`),
  raidAudit: (id: number) => request<AuditEntry[]>('GET', `/raids/${id}/audit`),

  signup: (raidId: number, input: SignupCreateInput) =>
    request<UpsertSignupResult>('POST', `/raids/${raidId}/signups`, input),
  updateSignup: (id: number, patch: SignupPatchInput) => request<Signup>('PATCH', `/signups/${id}`, patch),
  deleteSignup: (id: number, actingAs?: string | null) =>
    request<{ ok: true }>('DELETE', `/signups/${id}${actingAs ? `?actingAs=${encodeURIComponent(actingAs)}` : ''}`),

  characters: (opts: { archived?: boolean } = {}) =>
    request<CharacterListItem[]>('GET', `/characters${opts.archived ? '?archived=1' : ''}`),
  searchCharacters: (q: string) => request<Character[]>('GET', `/characters/search?q=${encodeURIComponent(q)}`),
  character: (id: number) => request<CharacterDetail>('GET', `/characters/${id}`),
  createCharacter: (input: NewCharacterInput) => request<Character>('POST', '/characters', input),
  updateCharacter: (id: number, patch: CharacterPatchInput) => request<Character>('PATCH', `/characters/${id}`, patch),
  deleteCharacter: (id: number) => request<{ ok: true }>('DELETE', `/characters/${id}`),
  importGear: (id: number, text: string) => request<CharacterDetail>('POST', `/characters/${id}/gear/import`, { text }),
  refreshGear: (id: number) => request<CharacterDetail>('POST', `/characters/${id}/gear/refresh`),

  /** Character autocomplete: roster, guild members, then Raider.IO (2+ letters). */
  armorySearch: (q: string, signal?: AbortSignal) =>
    request<ArmorySuggestion[]>('GET', `/armory/search?q=${encodeURIComponent(q)}`, undefined, signal),
  /** One character as the armory knows it (class, level, guild), by exact first name and surname. */
  armoryCharacter: (name: string, surname: string, signal?: AbortSignal) =>
    request<ArmoryLookup>(
      'GET',
      `/armory/character?name=${encodeURIComponent(name)}&surname=${encodeURIComponent(surname)}`,
      undefined,
      signal,
    ),
  /** Looks for the guild on the armory again, from the guild name in the settings. */
  checkArmoryGuild: () => request<Settings>('POST', '/armory/guild/check'),

  raidLoot: (raidId: number) => request<RaidLoot>('GET', `/raids/${raidId}/loot`),
  previewLoot: (raidId: number, code: string) => request<LootPreview>('POST', `/raids/${raidId}/loot/preview`, { code }),
  importLoot: (raidId: number, input: LootImportInput) =>
    request<LootImportResult>('POST', `/raids/${raidId}/loot/import`, input),
  deleteLootImport: (raidId: number, sessionId: string) =>
    request<RaidLoot>('DELETE', `/raids/${raidId}/loot/imports/${encodeURIComponent(sessionId)}`),
  addLoot: (raidId: number, input: LootAddInput) => request<LootAward>('POST', `/raids/${raidId}/loot`, input),
  updateLoot: (id: number, patch: LootPatchInput) => request<LootAward>('PATCH', `/loot/${id}`, patch),
  deleteLoot: (id: number) => request<{ ok: true }>('DELETE', `/loot/${id}`),
  characterLoot: (id: number) => request<LootAwardWithRaid[]>('GET', `/characters/${id}/loot`),
  lootOverview: () => request<LootOverview>('GET', '/loot'),

  raidStrat: (raidId: number) => request<RaidStrat>('GET', `/raids/${raidId}/strat`),
  /** Who does what on a boss, for this raid; null goes back to an earlier raid's lines or the default ones. */
  setAssignments: (raidId: number, bossKey: string, rows: AssignmentRow[] | null) =>
    request<RaidStrat>('PUT', `/raids/${raidId}/strat/${encodeURIComponent(bossKey)}`, { rows }),
  /** Notes of a section of an instance; null goes back to the site's default. */
  setStratNote: (instance: string, section: string, text: string | null) =>
    request<StratNote>('PUT', `/strat/${encodeURIComponent(instance)}/${encodeURIComponent(section)}`, { text }),

  /** The raid's recap, null when none was published. Officers publish through scripts/recap.ts. */
  raidRecap: (raidId: number) => request<RaidRecap | null>('GET', `/raids/${raidId}/recap`),
  deleteRecap: (raidId: number) => request<{ ok: true; removed: boolean }>('DELETE', `/raids/${raidId}/recap`),

  /** Every answer for a raid week (its Wednesday, "2026-12-23"). */
  availability: (week: string) => request<AvailabilityWeek>('GET', `/availability?week=${encodeURIComponent(week)}`),
  /** A player's whole answer for a week: every slot and the comment. */
  setAvailability: (week: string, characterId: number, input: WeekAnswerInput) =>
    request<WeekAnswer>('PUT', `/availability/${encodeURIComponent(week)}/${characterId}`, input),
  clearAvailability: (week: string, characterId: number, actingAs?: string | null) =>
    request<{ ok: true; removed: boolean }>(
      'DELETE',
      `/availability/${encodeURIComponent(week)}/${characterId}${actingAs ? `?actingAs=${encodeURIComponent(actingAs)}` : ''}`,
    ),
  preferences: () => request<PreferencesOverview>('GET', '/preferences'),
  setPreferences: (characterId: number, input: PreferencesInput) =>
    request<RaidPreferences>('PUT', `/preferences/${characterId}`, input),
  clearPreferences: (characterId: number, actingAs?: string | null) =>
    request<{ ok: true; removed: boolean }>(
      'DELETE',
      `/preferences/${characterId}${actingAs ? `?actingAs=${encodeURIComponent(actingAs)}` : ''}`,
    ),

  settings: () => request<Settings>('GET', '/settings'),
  updateSettings: (patch: Partial<Settings>) => request<Settings>('PUT', '/settings', patch),
  discordChannels: () => request<DiscordChannel[]>('GET', '/discord/channels'),
  discordRoles: () => request<{ id: string; name: string; mentionable: boolean }[]>('GET', '/discord/roles'),
  audit: (limit = 200) => request<AuditEntry[]>('GET', `/audit?limit=${limit}`),
}

// ---------------------------------------------------------------------------
// query keys and hooks

export const qk = {
  config: ['config'] as const,
  raids: (scope: 'upcoming' | 'past' | 'all') => ['raids', scope] as const,
  raidsAll: ['raids'] as const,
  raid: (id: number) => ['raid', id] as const,
  characters: (archived = false) => ['characters', archived] as const,
  charactersAll: ['characters'] as const,
  character: (id: number) => ['character', id] as const,
  settings: ['settings'] as const,
  channels: ['discord-channels'] as const,
  roles: ['discord-roles'] as const,
  audit: (raidId?: number) => ['audit', raidId ?? 'all'] as const,
  armorySearch: (q: string) => ['armory-search', q] as const,
  armorySearchAll: ['armory-search'] as const,
  armoryCharacter: (name: string, surname: string) => ['armory-character', name, surname] as const,
  armoryCharacterAll: ['armory-character'] as const,
  lootAll: ['loot'] as const,
  raidLoot: (raidId: number) => ['loot', 'raid', raidId] as const,
  characterLoot: (id: number) => ['loot', 'character', id] as const,
  lootOverview: ['loot', 'all'] as const,
  stratAll: ['strat'] as const,
  raidStrat: (raidId: number) => ['strat', raidId] as const,
  raidRecap: (raidId: number) => ['recap', raidId] as const,
  availabilityAll: ['availability'] as const,
  availability: (week: string) => ['availability', week] as const,
  preferences: ['preferences'] as const,
}

export function useConfig() {
  return useQuery({ queryKey: qk.config, queryFn: api.config, staleTime: 60_000 })
}

export function useIsOfficer(): boolean {
  return useConfig().data?.role === 'officer'
}

export function useRaids(scope: 'upcoming' | 'past' | 'all') {
  return useQuery({ queryKey: qk.raids(scope), queryFn: () => api.raids(scope) })
}

export function useRaid(id: number | null) {
  return useQuery({
    queryKey: qk.raid(id ?? 0),
    queryFn: () => api.raid(id!),
    enabled: id != null && id > 0,
  })
}

export function useCharacters(opts: { archived?: boolean } = {}) {
  return useQuery({ queryKey: qk.characters(!!opts.archived), queryFn: () => api.characters(opts) })
}

export function useCharacter(id: number | null) {
  return useQuery({
    queryKey: qk.character(id ?? 0),
    queryFn: () => api.character(id!),
    enabled: id != null && id > 0,
  })
}

export function useSettings(enabled = true) {
  return useQuery({ queryKey: qk.settings, queryFn: api.settings, enabled })
}

/** Suggestions for a search term; the previous ones stay on screen while the next ones load. */
export function useArmorySearch(term: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.armorySearch(term),
    queryFn: ({ signal }) => api.armorySearch(term, signal),
    enabled,
    staleTime: 30_000,
    placeholderData: keepPreviousData,
  })
}

/**
 * The armory's record of one character, null target for none. Asked when a character is picked
 * and on "Réessayer" only: the answer decides which form is shown (armory or manual), and a
 * refetch on its own (window focus, reconnection) would swap the form being filled.
 */
export function useArmoryLookup(target: { name: string; surname: string } | null) {
  return useQuery({
    queryKey: qk.armoryCharacter(target?.name ?? '', target?.surname ?? ''),
    queryFn: ({ signal }) => api.armoryCharacter(target!.name, target!.surname, signal),
    enabled: target != null,
    staleTime: 60_000,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

export function useDiscordChannels(enabled = true) {
  return useQuery({ queryKey: qk.channels, queryFn: api.discordChannels, enabled, staleTime: 60_000 })
}

export function useDiscordRoles(enabled = true) {
  return useQuery({ queryKey: qk.roles, queryFn: api.discordRoles, enabled, staleTime: 60_000 })
}

export function useRaidLoot(raidId: number, enabled = true) {
  return useQuery({ queryKey: qk.raidLoot(raidId), queryFn: () => api.raidLoot(raidId), enabled })
}

export function useCharacterLoot(id: number) {
  return useQuery({ queryKey: qk.characterLoot(id), queryFn: () => api.characterLoot(id) })
}

export function useLootOverview() {
  return useQuery({ queryKey: qk.lootOverview, queryFn: api.lootOverview })
}

export function useRaidStrat(raidId: number, enabled = true) {
  return useQuery({ queryKey: qk.raidStrat(raidId), queryFn: () => api.raidStrat(raidId), enabled })
}

export function useRaidRecap(raidId: number, enabled = true) {
  return useQuery({ queryKey: qk.raidRecap(raidId), queryFn: () => api.raidRecap(raidId), enabled })
}

export function useAvailability(week: string | null) {
  return useQuery({
    queryKey: qk.availability(week ?? ''),
    queryFn: () => api.availability(week!),
    enabled: !!week,
    // Switching weeks keeps the previous one on screen until the next one arrives.
    placeholderData: keepPreviousData,
  })
}

export function usePreferences(enabled = true) {
  return useQuery({ queryKey: qk.preferences, queryFn: api.preferences, enabled })
}

/** Every loot read: a raid's tab, character pages and the /butin stats. */
export function invalidateLoot(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: qk.lootAll })
}

/** Invalidates what a raid change touches. */
export function invalidateRaid(qc: QueryClient, raidId: number) {
  void qc.invalidateQueries({ queryKey: qk.raid(raidId) })
  void qc.invalidateQueries({ queryKey: qk.raidsAll })
}

export function invalidateCharacter(qc: QueryClient, characterId: number) {
  void qc.invalidateQueries({ queryKey: qk.character(characterId) })
  void qc.invalidateQueries({ queryKey: qk.charactersAll })
}

/** Generic mutation helper: runs fn, then invalidates the given keys. */
export function useApiMutation<TArgs, TResult>(
  fn: (args: TArgs) => Promise<TResult>,
  opts: { invalidate?: (result: TResult, args: TArgs, qc: QueryClient) => void } = {},
) {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, args) => opts.invalidate?.(result, args, qc),
  })
}

/** Wait before opening a new event stream: 2 s, doubled after each failure, at most 60 s. */
export const LIVE_RETRY_MIN_MS = 2_000
export const LIVE_RETRY_MAX_MS = 60_000
/** No hello, change or ping for this long: the stream is dead (the server pings every 25 s). */
const LIVE_SILENCE_MS = 70_000

/**
 * Listens to the server's live events until the returned function is called. The browser
 * reconnects by itself after a network cut, but gives up for good when the server answers with
 * an error (a deploy, a restart behind the proxy): then a new stream is opened, with a growing
 * wait. A stream that comes back refetches everything, since events were missed meanwhile, and
 * so does a first stream that only opened after failing (the page loaded during a deploy).
 */
export function listenLiveUpdates(qc: QueryClient): () => void {
  let current: EventSource | null = null
  let timer: ReturnType<typeof setTimeout> | undefined
  let delay = LIVE_RETRY_MIN_MS
  // Set once a stream has run or failed: the next hello opens a new stream, and what changed
  // in between must be refetched.
  let catchUp = false
  let stopped = false
  let watchdog: ReturnType<typeof setTimeout> | undefined

  // The server pings every 25 s. A connection that went silent for longer died without the
  // browser noticing (sleeping laptop, network switch, proxy restart): start a new one.
  const alive = () => {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => {
      // Only an OPEN stream can be silently dead; while CONNECTING the browser is retrying.
      if (stopped || current?.readyState !== EventSource.OPEN) return
      catchUp = true
      current?.close()
      connect()
    }, LIVE_SILENCE_MS)
  }

  const connect = () => {
    const es = new EventSource('/api/events')
    current = es
    es.addEventListener('open', alive)
    es.addEventListener('ping', alive)
    // The server says hello at the start of every stream.
    es.addEventListener('hello', () => {
      alive()
      // Everything may have changed meanwhile, except an armory lookup on screen: asking it
      // again could swap the form being filled (see useArmoryLookup); it ages on its own.
      if (catchUp) void qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== qk.armoryCharacterAll[0] })
      catchUp = true
      delay = LIVE_RETRY_MIN_MS
    })
    es.addEventListener('change', (ev) => {
      alive()
      let e: LiveEvent
      try {
        e = JSON.parse((ev as MessageEvent<string>).data) as LiveEvent
      } catch {
        return
      }
      // Every change lands in the officers' journal.
      void qc.invalidateQueries({ queryKey: ['audit'] })
      switch (e.type) {
        case 'raid':
          invalidateRaid(qc, e.raidId)
          // The availability page lists who raided lately and has not answered.
          void qc.invalidateQueries({ queryKey: qk.availabilityAll })
          void qc.invalidateQueries({ queryKey: qk.preferences })
          void qc.invalidateQueries({ queryKey: qk.charactersAll })
          // Character pages list their raids and sign-up statuses.
          void qc.invalidateQueries({ queryKey: ['character'] })
          // Loot pages show raid titles, dates and attendance: fresh on their next visit, not
          // refetched on every sign-up.
          void qc.invalidateQueries({ queryKey: qk.lootAll, refetchType: 'none' })
          break
        case 'raid-deleted':
          // Refetching (404) lets an open raid page say the raid is gone; removing the query
          // would not notify it.
          void qc.invalidateQueries({ queryKey: qk.raid(e.raidId) })
          void qc.invalidateQueries({ queryKey: qk.raidsAll })
          void qc.invalidateQueries({ queryKey: ['character'] })
          invalidateLoot(qc)
          break
        case 'character':
          invalidateCharacter(qc, e.characterId)
          void qc.invalidateQueries({ queryKey: ['raid'] })
          // Suggestions and lookups say whether a character is on the site: the next search
          // asks again, without refetching an open one on every gear refresh.
          void qc.invalidateQueries({ queryKey: qk.armorySearchAll, refetchType: 'none' })
          void qc.invalidateQueries({ queryKey: qk.armoryCharacterAll, refetchType: 'none' })
          // A winner unknown at import is linked once the character exists.
          void qc.invalidateQueries({ queryKey: qk.lootAll, refetchType: 'none' })
          // The strategy tab names its players.
          void qc.invalidateQueries({ queryKey: qk.stratAll })
          // So does the availability page (name, spec, archived players leave it).
          void qc.invalidateQueries({ queryKey: qk.availabilityAll })
          void qc.invalidateQueries({ queryKey: qk.preferences })
          break
        case 'loot':
          invalidateLoot(qc)
          break
        case 'strat':
          // Later raids of the instance take these lines while they have none of their own.
          void qc.invalidateQueries({ queryKey: qk.stratAll })
          break
        case 'strat-notes':
          // Every raid of the instance shows these notes.
          void qc.invalidateQueries({ queryKey: qk.stratAll })
          break
        case 'recap':
          void qc.invalidateQueries({ queryKey: qk.raidRecap(e.raidId) })
          // The raid and the history lists say whether it has one.
          invalidateRaid(qc, e.raidId)
          break
        case 'availability':
          void qc.invalidateQueries({ queryKey: qk.availability(e.week) })
          break
        case 'preferences':
          void qc.invalidateQueries({ queryKey: qk.preferences })
          break
        case 'settings':
          void qc.invalidateQueries({ queryKey: qk.config })
          void qc.invalidateQueries({ queryKey: qk.settings })
          break
      }
    })
    es.addEventListener('error', () => {
      catchUp = true
      // Still CONNECTING: the browser retries by itself. CLOSED: it gave up.
      if (stopped || es.readyState !== EventSource.CLOSED) return
      es.close()
      clearTimeout(watchdog)
      timer = setTimeout(connect, delay)
      delay = Math.min(delay * 2, LIVE_RETRY_MAX_MS)
    })
  }

  connect()
  return () => {
    stopped = true
    clearTimeout(timer)
    clearTimeout(watchdog)
    current?.close()
  }
}

/** Subscribes to server-sent events and refreshes the affected queries. Mount once. */
export function useLiveUpdates(enabled: boolean) {
  const qc = useQueryClient()
  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') return
    return listenLiveUpdates(qc)
  }, [enabled, qc])
}
