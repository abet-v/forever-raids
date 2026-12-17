// Recap of a raid: one document per raid, written whole by an officer through the API and read
// by everyone who can see the raid. Lives beside the Repo, on the same database and
// transactions, like the strategy and loot stores.

import type { SQLInputValue } from 'node:sqlite'
import { ValidationError } from '../errors.ts'
import type { Repo } from '../repo.ts'
import { RAIDS } from '../../shared/game/raids.ts'
import { RECAP_LIMITS, type RaidRecap, type RecapDocument } from '../../shared/recap.ts'

type Row = Record<string, SQLInputValue>

const nowIso = (): string => new Date().toISOString()

export class RecapStore {
  private readonly repo: Repo

  constructor(repo: Repo) {
    this.repo = repo
  }

  private row(raidId: number): Row | undefined {
    return this.repo.db.prepare('SELECT * FROM raid_recaps WHERE raid_id = $raid').get({ raid: raidId }) as Row | undefined
  }

  /** The recap of a raid, null when none was published. Throws when the raid does not exist. */
  get(raidId: number): RaidRecap | null {
    this.repo.requireRaid(raidId)
    const row = this.row(raidId)
    if (!row) return null
    let doc: RecapDocument
    try {
      doc = JSON.parse(String(row.doc_json)) as RecapDocument
    } catch {
      return null
    }
    return {
      ...doc,
      raidId,
      createdAt: String(row.created_at),
      updatedAt: String(row.updated_at),
      updatedBy: String(row.updated_by),
    }
  }

  /** Publishes the recap of a raid, replacing the previous one. The document is already validated. */
  put(raidId: number, doc: RecapDocument, actor: string): RaidRecap {
    return this.repo.tx(() => {
      const raid = this.repo.requireRaid(raidId)
      const bosses = new Set((Object.hasOwn(RAIDS, raid.instance) ? RAIDS[raid.instance]?.bosses : undefined)?.map((b) => b.key))
      doc.sections.forEach((section, i) => {
        if (section.boss != null && !bosses.has(section.boss))
          throw new ValidationError(`sections.${i}.boss : « ${section.boss} » n’est pas un boss de ce raid`)
      })
      const json = JSON.stringify(doc)
      if (json.length > RECAP_LIMITS.json)
        throw new ValidationError(`Recap trop volumineux (${RECAP_LIMITS.json} caractères au plus, reçu ${json.length})`)
      const at = nowIso()
      const existed = this.row(raidId) != null
      this.repo.db
        .prepare(
          `INSERT INTO raid_recaps (raid_id, doc_json, created_at, updated_at, updated_by)
           VALUES ($raid, $doc, $at, $at, $by)
           ON CONFLICT (raid_id) DO UPDATE SET
             doc_json = excluded.doc_json, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
        )
        .run({ raid: raidId, doc: json, at, by: actor })
      this.repo.audit(actor, existed ? 'recap.update' : 'recap.publish', {
        raidId,
        details: `${doc.title} (${doc.sections.length} sections)`,
      })
      return this.get(raidId)!
    })
  }

  /** Removes the recap of a raid; false when it had none. */
  delete(raidId: number, actor: string): boolean {
    return this.repo.tx(() => {
      this.repo.requireRaid(raidId)
      const res = this.repo.db.prepare('DELETE FROM raid_recaps WHERE raid_id = $raid').run({ raid: raidId })
      if (Number(res.changes) === 0) return false
      this.repo.audit(actor, 'recap.delete', { raidId })
      return true
    })
  }
}
