// Availability: who can raid when in a raid week, and each player's usual rhythm (preferences).
// Lives beside the Repo, on the same database and transactions, like the strategy and recap
// stores.
//
// A player answers for a character, the one they raid with. An answer saved with no slot ticked
// means "not available this week", which is not the same as no answer: players who raid and
// gave no answer are listed so officers can ask them.
//
// Saving happens on each click (the page saves as the player ticks), so the journal only gets
// the first answer of a player for a week, and later changes made by someone else (an officer
// filling in for a player); a player's own corrections are not logged again.

import type { SQLInputValue } from 'node:sqlite'
import { NotFoundError, ValidationError } from '../errors.ts'
import type { Repo } from '../repo.ts'
import {
  AVAILABILITY_LIMITS,
  MAX_WEEKS_AHEAD,
  NIGHTS_CHOICES,
  PREFERENCE_INSTANCES,
  addWeeks,
  decodeSlots,
  encodeSlots,
  isWeekKey,
  raidWeekOf,
  type AvailabilityWeek,
  type PreferencesOverview,
  type RaidPreferences,
  type SlotAnswer,
  type WeekAnswer,
} from '../../shared/availability.ts'
import type { Character } from '../../shared/types.ts'

type Row = Record<string, SQLInputValue>

/** A player counts as raiding after a sign-up (present or late) to a raid in this window around now. */
const ACTIVE_PAST_MS = 28 * 86_400_000
const ACTIVE_AHEAD_MS = 14 * 86_400_000

export interface WeekAnswerInput {
  slots: readonly SlotAnswer[]
  comment?: string | null
}

export interface PreferencesInput {
  slots: readonly SlotAnswer[]
  nights?: number | null
  instances?: readonly string[]
  comment?: string | null
}

function cleanComment(v: string | null | undefined): string | null {
  // One line: the page shows comments inline, beside the name.
  const t = (v ?? '').replace(/\s+/g, ' ').trim()
  if (!t) return null
  return t.length > AVAILABILITY_LIMITS.comment ? t.slice(0, AVAILABILITY_LIMITS.comment).trimEnd() : t
}

function parseInstances(raw: unknown): string[] {
  try {
    const value = JSON.parse(String(raw ?? '[]')) as unknown
    return Array.isArray(value) ? value.filter((k): k is string => typeof k === 'string') : []
  } catch {
    return []
  }
}

export class AvailabilityStore {
  private readonly repo: Repo
  private readonly timeZone: string
  private readonly now: () => Date

  constructor(repo: Repo, opts: { timeZone: string; now?: () => Date }) {
    this.repo = repo
    this.timeZone = opts.timeZone
    this.now = opts.now ?? (() => new Date())
  }

  /** The raid week holding now. */
  currentWeek(): string {
    return raidWeekOf(this.now(), this.timeZone)
  }

  /** The week the page opens on: the next one, the week people plan for. */
  defaultWeek(): string {
    return addWeeks(this.currentWeek(), 1)
  }

  // -------------------------------------------------------------------------
  // weeks

  /** Every answer for a week, past weeks included. */
  week(week: string): AvailabilityWeek {
    if (!isWeekKey(week)) throw new ValidationError('Semaine invalide : donne la date de son mercredi (AAAA-MM-JJ)')
    const roster = this.roster()
    const rows = this.repo.db
      .prepare('SELECT * FROM availability WHERE week = $week')
      .all({ week }) as Row[]
    const answers = rows.flatMap((row) => {
      const character = roster.get(Number(row.character_id))
      return character ? [this.mapWeekAnswer(row, character)] : []
    })
    answers.sort((a, b) => a.character.name.localeCompare(b.character.name, 'fr'))
    return { week, answers, missing: this.missing(answers.map((a) => a.character)) }
  }

  /** Saves a player's answer for a week (all of it: every slot, the comment). */
  setWeek(week: string, characterId: number, input: WeekAnswerInput, actor: string): WeekAnswer {
    this.assertWritableWeek(week)
    return this.repo.tx(() => {
      const character = this.writableCharacter(characterId)
      const before = this.weekRow(week, characterId)
      const at = new Date().toISOString()
      this.repo.db
        .prepare(
          `INSERT INTO availability (week, character_id, slots, comment, created_at, updated_at, updated_by)
           VALUES ($week, $character, $slots, $comment, $at, $at, $by)
           ON CONFLICT (week, character_id) DO UPDATE SET
             slots = excluded.slots, comment = excluded.comment, updated_at = excluded.updated_at,
             updated_by = excluded.updated_by`,
        )
        .run({ week, character: characterId, slots: encodeSlots(input.slots), comment: cleanComment(input.comment), at, by: actor })
      if (!before || String(before.updated_by) !== actor)
        this.repo.audit(actor, 'availability.answer', { characterId, details: week })
      return this.mapWeekAnswer(this.weekRow(week, characterId)!, character)
    })
  }

  /** Removes a player's answer for a week (back to "no answer"); false when there was none. */
  clearWeek(week: string, characterId: number, actor: string): boolean {
    this.assertWritableWeek(week)
    return this.repo.tx(() => {
      this.repo.requireCharacter(characterId)
      const res = this.repo.db
        .prepare('DELETE FROM availability WHERE week = $week AND character_id = $character')
        .run({ week, character: characterId })
      if (Number(res.changes) === 0) return false
      this.repo.audit(actor, 'availability.delete', { characterId, details: week })
      return true
    })
  }

  private weekRow(week: string, characterId: number): Row | undefined {
    return this.repo.db
      .prepare('SELECT * FROM availability WHERE week = $week AND character_id = $character')
      .get({ week, character: characterId }) as Row | undefined
  }

  private mapWeekAnswer(row: Row, character: Character): WeekAnswer {
    return {
      week: String(row.week),
      characterId: character.id,
      slots: decodeSlots(row.slots),
      comment: row.comment == null ? null : String(row.comment),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      updatedBy: String(row.updated_by),
      character,
    }
  }

  /** From the current week to MAX_WEEKS_AHEAD weeks later: a finished week is history. */
  private assertWritableWeek(week: string): void {
    if (!isWeekKey(week)) throw new ValidationError('Semaine invalide : donne la date de son mercredi (AAAA-MM-JJ)')
    const current = this.currentWeek()
    if (week < current) throw new ValidationError('Cette semaine est finie : ses dispos ne changent plus')
    if (week > addWeeks(current, MAX_WEEKS_AHEAD))
      throw new ValidationError(`Les dispos se donnent au plus ${MAX_WEEKS_AHEAD} semaines à l’avance`)
  }

  // -------------------------------------------------------------------------
  // preferences

  preferences(): PreferencesOverview {
    const roster = this.roster()
    const rows = this.repo.db.prepare('SELECT * FROM raid_preferences').all() as Row[]
    const answers = rows.flatMap((row) => {
      const character = roster.get(Number(row.character_id))
      return character ? [this.mapPreferences(row, character)] : []
    })
    answers.sort((a, b) => a.character.name.localeCompare(b.character.name, 'fr'))
    return { answers, missing: this.missing(answers.map((a) => a.character)) }
  }

  setPreferences(characterId: number, input: PreferencesInput, actor: string): RaidPreferences {
    const nights = input.nights ?? null
    if (nights != null && !(NIGHTS_CHOICES as readonly number[]).includes(nights))
      throw new ValidationError(`Nombre de soirs invalide (${NIGHTS_CHOICES.join(', ')})`)
    const instances = [...new Set(input.instances ?? [])]
    for (const key of instances)
      if (!PREFERENCE_INSTANCES.includes(key)) throw new ValidationError(`« ${key} » n’est pas un raid ouvert`)
    // In the game's order, whatever the order of the clicks.
    instances.sort((a, b) => PREFERENCE_INSTANCES.indexOf(a) - PREFERENCE_INSTANCES.indexOf(b))
    return this.repo.tx(() => {
      const character = this.writableCharacter(characterId)
      const before = this.preferencesRow(characterId)
      const at = new Date().toISOString()
      this.repo.db
        .prepare(
          `INSERT INTO raid_preferences (character_id, slots, nights, instances, comment, created_at, updated_at, updated_by)
           VALUES ($character, $slots, $nights, $instances, $comment, $at, $at, $by)
           ON CONFLICT (character_id) DO UPDATE SET
             slots = excluded.slots, nights = excluded.nights, instances = excluded.instances,
             comment = excluded.comment, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        )
        .run({
          character: characterId,
          slots: encodeSlots(input.slots),
          nights,
          instances: JSON.stringify(instances),
          comment: cleanComment(input.comment),
          at,
          by: actor,
        })
      if (!before || String(before.updated_by) !== actor) this.repo.audit(actor, 'preferences.save', { characterId })
      return this.mapPreferences(this.preferencesRow(characterId)!, character)
    })
  }

  clearPreferences(characterId: number, actor: string): boolean {
    return this.repo.tx(() => {
      this.repo.requireCharacter(characterId)
      const res = this.repo.db.prepare('DELETE FROM raid_preferences WHERE character_id = $character').run({ character: characterId })
      if (Number(res.changes) === 0) return false
      this.repo.audit(actor, 'preferences.delete', { characterId })
      return true
    })
  }

  private preferencesRow(characterId: number): Row | undefined {
    return this.repo.db.prepare('SELECT * FROM raid_preferences WHERE character_id = $character').get({ character: characterId }) as
      | Row
      | undefined
  }

  private mapPreferences(row: Row, character: Character): RaidPreferences {
    const nights = row.nights == null ? null : Number(row.nights)
    return {
      characterId: character.id,
      slots: decodeSlots(row.slots),
      nights: nights != null && Number.isInteger(nights) ? nights : null,
      instances: parseInstances(row.instances),
      comment: row.comment == null ? null : String(row.comment),
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      updatedBy: String(row.updated_by),
      character,
    }
  }

  // -------------------------------------------------------------------------
  // players

  /** Characters still on the roster (archived ones and their answers stay out of sight). */
  private roster(): Map<number, Character> {
    return new Map(this.repo.listAllCharacters().filter((c) => !c.archived).map((c) => [c.id, c]))
  }

  private writableCharacter(characterId: number): Character {
    const character = this.repo.getCharacter(characterId)
    if (!character) throw new NotFoundError('Personnage introuvable')
    if (character.archived) throw new ValidationError(`${character.name} est archivé : un officier doit d’abord le remettre dans le roster`)
    return character
  }

  /**
   * Characters signed up (present or late) to a raid of the last four weeks or the next two that
   * gave no answer, most raids first. A player whose Discord account is linked to a character
   * that answered is not asked again for another one, and is listed once.
   */
  private missing(answered: readonly Character[]): Character[] {
    const now = this.now().getTime()
    const rows = this.repo.db
      .prepare(
        `SELECT s.character_id AS id, COUNT(*) AS raids FROM signups s JOIN raids r ON r.id = s.raid_id
         WHERE s.status IN ('confirmed', 'late') AND r.status != 'cancelled'
           AND r.starts_at >= $since AND r.starts_at <= $until
         GROUP BY s.character_id`,
      )
      .all({ since: new Date(now - ACTIVE_PAST_MS).toISOString(), until: new Date(now + ACTIVE_AHEAD_MS).toISOString() }) as Row[]
    const raids = new Map(rows.map((r) => [Number(r.id), Number(r.raids)]))
    const answeredIds = new Set(answered.map((c) => c.id))
    const seenDiscord = new Set(answered.flatMap((c) => (c.discordUserId ? [c.discordUserId] : [])))
    const active = [...this.roster().values()]
      .filter((c) => raids.has(c.id) && !answeredIds.has(c.id))
      .sort((a, b) => raids.get(b.id)! - raids.get(a.id)! || a.name.localeCompare(b.name, 'fr'))
    const out: Character[] = []
    for (const c of active) {
      if (c.discordUserId) {
        if (seenDiscord.has(c.discordUserId)) continue
        seenDiscord.add(c.discordUserId)
      }
      out.push(c)
    }
    return out.sort((a, b) => a.name.localeCompare(b.name, 'fr'))
  }
}
