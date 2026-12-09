import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vitest'
import { MIGRATIONS, migrate, openDb } from '../../src/server/db.ts'
import { Repo } from '../../src/server/repo.ts'

describe('migrations', () => {
  it('upgrades a v1 database to AUTOINCREMENT ids without losing rows or links', () => {
    const db = new DatabaseSync(':memory:')
    db.exec('PRAGMA foreign_keys = ON')
    db.exec(MIGRATIONS[0]!.sql)
    db.exec('PRAGMA user_version = 1')
    const at = '2026-12-01T20:00:00.000Z'
    db.exec(`INSERT INTO characters (id, name, name_key, class, spec, created_at, updated_at) VALUES (1, 'Alpha', 'alpha', 'MAGE', 'fire', '${at}', '${at}')`)
    db.exec(`INSERT INTO raids (id, title, instance, size, starts_at, created_at, updated_at) VALUES (5, 'Hyjal', 'hs', 20, '${at}', '${at}', '${at}')`)
    db.exec(`INSERT INTO signups (raid_id, character_id, status, spec, created_at, updated_at) VALUES (5, 1, 'confirmed', 'fire', '${at}', '${at}')`)
    migrate(db)
    expect((db.prepare('PRAGMA user_version').get() as { user_version: number }).user_version).toBe(MIGRATIONS.length)
    expect(db.prepare('SELECT COUNT(*) AS n FROM signups').get()).toEqual({ n: 1 })
    expect((db.prepare('PRAGMA foreign_key_check').all() as unknown[]).length).toBe(0)
    // Foreign keys still cascade after the rebuild.
    db.exec('DELETE FROM raids WHERE id = 5')
    expect(db.prepare('SELECT COUNT(*) AS n FROM signups').get()).toEqual({ n: 0 })
    // The deleted id is never reused.
    db.exec(`INSERT INTO raids (title, instance, size, starts_at, created_at, updated_at) VALUES ('Ony', 'ony', 40, '${at}', '${at}', '${at}')`)
    expect((db.prepare('SELECT MAX(id) AS id FROM raids').get() as { id: number }).id).toBe(6)
  })

  it('never reuses the id of a deleted raid or character', () => {
    const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
    const r1 = repo.createRaid({ title: 'A', instance: 'hs', startsAt: new Date().toISOString() })
    repo.deleteRaid(r1.id)
    const r2 = repo.createRaid({ title: 'B', instance: 'hs', startsAt: new Date().toISOString() })
    expect(r2.id).toBeGreaterThan(r1.id)
    const c1 = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire' })
    repo.deleteCharacter(c1.id)
    const c2 = repo.createCharacter({ name: 'Beta', class: 'MAGE', spec: 'fire' })
    expect(c2.id).toBeGreaterThan(c1.id)
  })
})
