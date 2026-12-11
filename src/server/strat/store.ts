// Strategy tab: notes per boss (what not to forget), rewritten by officers per instance, and
// who does what on each boss of a raid. Lives beside the Repo, on the same database and
// transactions, like the loot store.
//
// Without a stored row, a note is the site's default (src/shared/game/strats.ts) and a boss
// shows the default assignment lines, with nobody in them. Saving a note back to the default
// text drops the row, so a later update of the default reaches it.

import type { SQLInputValue } from 'node:sqlite'
import { NotFoundError, ValidationError } from '../errors.ts'
import type { Repo } from '../repo.ts'
import { RAIDS, type RaidInfo } from '../../shared/game/raids.ts'
import { defaultNotes, defaultTasks } from '../../shared/game/strats.ts'
import {
  GENERAL_SECTION,
  STRAT_LIMITS,
  type AssignmentRow,
  type BossAssignments,
  type RaidStrat,
  type RaidStratRef,
  type StratCharacter,
  type StratNote,
} from '../../shared/strat.ts'
import { PRESENT_STATUSES, type ClassKey, type Raid, type SignupStatus } from '../../shared/types.ts'

type Row = Record<string, SQLInputValue>

/** Players kept on the lines copied from an earlier raid: those coming, or maybe coming. */
const COPY_STATUSES: readonly SignupStatus[] = [...PRESENT_STATUSES, 'tentative']

const nowIso = (): string => new Date().toISOString()

function s(v: unknown): string | null {
  return v == null ? null : String(v)
}

/** Stored lines, skipping anything unreadable. */
function parseRows(raw: unknown): AssignmentRow[] {
  let value: unknown
  try {
    value = JSON.parse(String(raw ?? '[]'))
  } catch {
    return []
  }
  if (!Array.isArray(value)) return []
  return value.flatMap((r: unknown) => {
    if (!r || typeof r !== 'object') return []
    const { label, characterIds } = r as { label?: unknown; characterIds?: unknown }
    if (typeof label !== 'string') return []
    const ids = Array.isArray(characterIds)
      ? characterIds.filter((x): x is number => typeof x === 'number' && Number.isInteger(x) && x > 0)
      : []
    return [{ label, characterIds: ids }]
  })
}

/** Text of a note as saved: line ends normalised, trailing spaces dropped, indentation kept. */
export function cleanNoteText(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.replace(/\s+$/, ''))
    .join('\n')
    .replace(/^\n+|\n+$/g, '')
}

export class StratStore {
  private readonly repo: Repo

  constructor(repo: Repo) {
    this.repo = repo
  }

  private get(sql: string, params: Row = {}): Row | undefined {
    return this.repo.db.prepare(sql).get(params) as Row | undefined
  }
  private all(sql: string, params: Row = {}): Row[] {
    return this.repo.db.prepare(sql).all(params) as Row[]
  }
  private run(sql: string, params: Row = {}) {
    return this.repo.db.prepare(sql).run(params)
  }

  /** An instance with bosses: the others (free-form outings) have no strategy. */
  private instanceInfo(instance: string): RaidInfo {
    const info = Object.hasOwn(RAIDS, instance) ? RAIDS[instance] : undefined
    if (!info || info.bosses.length === 0) throw new NotFoundError('Pas de stratégie pour cette instance')
    return info
  }

  private sections(info: RaidInfo): string[] {
    return [GENERAL_SECTION, ...info.bosses.map((b) => b.key)]
  }

  private toNote(instance: string, section: string, row: Row | undefined): StratNote {
    const defaultText = defaultNotes(instance, section)
    if (!row) return { section, text: defaultText, custom: false, defaultText, updatedAt: null, updatedBy: null }
    return { section, text: String(row.text), custom: true, defaultText, updatedAt: s(row.updated_at), updatedBy: s(row.updated_by) }
  }

  /** Notes of an instance: the general section, then its bosses in order. Empty without bosses. */
  notes(instance: string): StratNote[] {
    const info = Object.hasOwn(RAIDS, instance) ? RAIDS[instance] : undefined
    if (!info || info.bosses.length === 0) return []
    const stored = new Map(
      this.all('SELECT * FROM strat_notes WHERE instance = $instance', { instance }).map((r) => [String(r.section), r]),
    )
    return this.sections(info).map((section) => this.toNote(instance, section, stored.get(section)))
  }

  private characters(ids: readonly number[]): StratCharacter[] {
    if (ids.length === 0) return []
    return this.all(
      `SELECT id, name, surname, class, spec FROM characters WHERE id IN (${ids.map((_, i) => `$c${i}`).join(', ')})`,
      Object.fromEntries(ids.map((id, i) => [`c${i}`, id])),
    ).map((r) => ({
      id: Number(r.id),
      name: String(r.name),
      surname: s(r.surname),
      class: String(r.class) as ClassKey,
      spec: String(r.spec),
    }))
  }

  /** Latest raid of the same instance, before this one, with saved lines. */
  private previous(raid: Raid): RaidStratRef | null {
    const row = this.get(
      `SELECT r.id, r.title, r.starts_at FROM raids r
       WHERE r.instance = $instance AND r.id != $id AND r.starts_at <= $starts
         AND EXISTS (SELECT 1 FROM raid_assignments a WHERE a.raid_id = r.id)
       ORDER BY r.starts_at DESC, r.id DESC LIMIT 1`,
      { instance: raid.instance, id: raid.id, starts: raid.startsAt },
    )
    return row ? { raidId: Number(row.id), title: String(row.title), startsAt: String(row.starts_at) } : null
  }

  /** The strategy tab of a raid. */
  raidStrat(raidId: number): RaidStrat {
    const raid = this.repo.requireRaid(raidId)
    const bosses = (Object.hasOwn(RAIDS, raid.instance) ? RAIDS[raid.instance]?.bosses : undefined) ?? []
    const stored = new Map(
      this.all('SELECT * FROM raid_assignments WHERE raid_id = $raid', { raid: raidId }).map((r) => [String(r.boss_key), r]),
    )
    const lines = bosses.map((b) => {
      const row = stored.get(b.key)
      return row
        ? { bossKey: b.key, rows: parseRows(row.rows_json), saved: true, updatedAt: s(row.updated_at), updatedBy: s(row.updated_by) }
        : {
            bossKey: b.key,
            rows: defaultTasks(raid.instance, b.key).map((t) => ({ label: t.label, characterIds: [] })),
            saved: false,
            updatedAt: null,
            updatedBy: null,
          }
    })
    const characters = this.characters([...new Set(lines.flatMap((a) => a.rows.flatMap((r) => r.characterIds)))])
    // A character deleted since leaves its lines.
    const known = new Set(characters.map((c) => c.id))
    const assignments: BossAssignments[] = lines.map((a) => ({
      ...a,
      rows: a.rows.map((r) => ({ label: r.label, characterIds: r.characterIds.filter((id) => known.has(id)) })),
    }))
    return {
      raidId,
      instance: raid.instance,
      notes: this.notes(raid.instance),
      assignments,
      characters,
      previous: this.previous(raid),
    }
  }

  /** Lines as an officer sent them: trimmed, empty ones dropped, players known and not repeated. */
  private cleanRows(rows: readonly AssignmentRow[]): AssignmentRow[] {
    if (rows.length > STRAT_LIMITS.rows) throw new ValidationError(`${STRAT_LIMITS.rows} lignes au plus par boss`)
    const out: AssignmentRow[] = []
    for (const r of rows) {
      const label = r.label.replace(/\s+/g, ' ').trim()
      const ids = [...new Set(r.characterIds)]
      if (!label && ids.length === 0) continue
      if (!label) throw new ValidationError('Chaque ligne avec des joueurs a besoin d’un intitulé')
      if (label.length > STRAT_LIMITS.label)
        throw new ValidationError(`Intitulé trop long (${STRAT_LIMITS.label} caractères au plus)`)
      if (ids.length > STRAT_LIMITS.playersPerRow)
        throw new ValidationError(`${STRAT_LIMITS.playersPerRow} joueurs au plus par ligne`)
      for (const id of ids) if (!this.repo.getCharacter(id)) throw new ValidationError(`Personnage ${id} inconnu`)
      out.push({ label, characterIds: ids })
    }
    return out
  }

  /** Saves who does what on a boss of a raid; null goes back to the default lines. */
  setAssignments(raidId: number, bossKey: string, rows: readonly AssignmentRow[] | null, actor: string): RaidStrat {
    return this.repo.tx(() => {
      const raid = this.repo.requireRaid(raidId)
      const boss = (Object.hasOwn(RAIDS, raid.instance) ? RAIDS[raid.instance]?.bosses : undefined)?.find((b) => b.key === bossKey)
      if (!boss) throw new NotFoundError('Boss inconnu pour ce raid')
      if (rows == null) {
        this.run('DELETE FROM raid_assignments WHERE raid_id = $raid AND boss_key = $boss', { raid: raidId, boss: bossKey })
        this.repo.audit(actor, 'strat.reset', { raidId, details: boss.nameFr })
        return this.raidStrat(raidId)
      }
      const clean = this.cleanRows(rows)
      this.run(
        `INSERT INTO raid_assignments (raid_id, boss_key, rows_json, updated_at, updated_by)
         VALUES ($raid, $boss, $rows, $at, $by)
         ON CONFLICT (raid_id, boss_key) DO UPDATE SET
           rows_json = excluded.rows_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        { raid: raidId, boss: bossKey, rows: JSON.stringify(clean), at: nowIso(), by: actor },
      )
      const players = new Set(clean.flatMap((r) => r.characterIds)).size
      this.repo.audit(actor, 'strat.assign', { raidId, details: `${boss.nameFr} : ${clean.length} lignes, ${players} joueurs` })
      return this.raidStrat(raidId)
    })
  }

  /**
   * Starts a raid from the lines of an earlier raid of the same instance: every boss gets that
   * raid's lines, with only the players signed up here (coming or maybe coming). Lines saved
   * here before are replaced.
   */
  copyAssignments(raidId: number, fromRaidId: number, actor: string): RaidStrat {
    return this.repo.tx(() => {
      const raid = this.repo.requireRaid(raidId)
      const from = this.repo.requireRaid(fromRaidId)
      if (from.id === raid.id) throw new ValidationError('Choisis un autre raid')
      if (from.instance !== raid.instance) throw new ValidationError('Ce raid n’est pas dans la même instance')
      const source = this.all('SELECT boss_key, rows_json FROM raid_assignments WHERE raid_id = $raid', { raid: from.id })
      if (source.length === 0) throw new ValidationError('Ce raid n’a pas d’assignations à reprendre')
      const keep = new Set(
        this.repo
          .listSignups(raid.id)
          .filter((su) => COPY_STATUSES.includes(su.status))
          .map((su) => su.characterId),
      )
      const bossKeys = new Set((RAIDS[raid.instance]?.bosses ?? []).map((b) => b.key))
      this.run('DELETE FROM raid_assignments WHERE raid_id = $raid', { raid: raid.id })
      const at = nowIso()
      for (const r of source) {
        const key = String(r.boss_key)
        if (!bossKeys.has(key)) continue
        const rows = parseRows(r.rows_json).map((row) => ({
          label: row.label,
          characterIds: row.characterIds.filter((id) => keep.has(id)),
        }))
        this.run(
          `INSERT INTO raid_assignments (raid_id, boss_key, rows_json, updated_at, updated_by)
           VALUES ($raid, $boss, $rows, $at, $by)`,
          { raid: raid.id, boss: key, rows: JSON.stringify(rows), at, by: actor },
        )
      }
      this.repo.audit(actor, 'strat.copy', { raidId, details: `depuis « ${from.title} » (raid ${from.id})` })
      return this.raidStrat(raid.id)
    })
  }

  /**
   * Rewrites a section of notes of an instance. An empty text, or the default one, goes back to
   * the site's default.
   */
  setNote(instance: string, section: string, text: string | null, actor: string): StratNote {
    return this.repo.tx(() => {
      const info = this.instanceInfo(instance)
      if (!this.sections(info).includes(section)) throw new NotFoundError('Section inconnue')
      const clean = text == null ? '' : cleanNoteText(text)
      if (clean.length > STRAT_LIMITS.notes)
        throw new ValidationError(`Texte trop long (${STRAT_LIMITS.notes} caractères au plus)`)
      const where = { instance, section }
      if (!clean.trim() || clean === cleanNoteText(defaultNotes(instance, section)))
        this.run('DELETE FROM strat_notes WHERE instance = $instance AND section = $section', where)
      else
        this.run(
          `INSERT INTO strat_notes (instance, section, text, updated_at, updated_by)
           VALUES ($instance, $section, $text, $at, $by)
           ON CONFLICT (instance, section) DO UPDATE SET
             text = excluded.text, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
          { ...where, text: clean, at: nowIso(), by: actor },
        )
      const name = section === GENERAL_SECTION ? 'général' : (info.bosses.find((b) => b.key === section)?.nameFr ?? section)
      this.repo.audit(actor, 'strat.notes', { details: `${info.short} · ${name}` })
      return this.toNote(instance, section, this.get('SELECT * FROM strat_notes WHERE instance = $instance AND section = $section', where))
    })
  }
}
