import fs from 'node:fs'
import path from 'node:path'
import { DatabaseSync } from 'node:sqlite'

/**
 * Schema migrations, applied in order. PRAGMA user_version records how many ran.
 * Never edit a migration that shipped: append a new one.
 */
interface Migration {
  sql: string
  /** Table rebuilds must run with foreign keys off (the pragma is ignored inside a transaction). */
  rebuild?: boolean
}

export const MIGRATIONS: Migration[] = [
  { sql: 
  `
  CREATE TABLE settings (
    key   TEXT PRIMARY KEY,
    value TEXT NOT NULL
  );

  CREATE TABLE characters (
    id              INTEGER PRIMARY KEY,
    name            TEXT NOT NULL,
    surname         TEXT,
    name_key        TEXT NOT NULL UNIQUE,
    class           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    offspec         TEXT,
    race            TEXT,
    level           INTEGER,
    discord_user_id TEXT,
    discord_name    TEXT,
    note            TEXT,
    ilvl            REAL,
    gear_json       TEXT,
    gear_source     TEXT,
    gear_updated_at TEXT,
    archived        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );
  CREATE INDEX characters_discord ON characters (discord_user_id);

  CREATE TABLE raids (
    id                 INTEGER PRIMARY KEY,
    title              TEXT NOT NULL,
    instance           TEXT NOT NULL,
    size               INTEGER NOT NULL,
    starts_at          TEXT NOT NULL,
    duration_minutes   INTEGER,
    description        TEXT,
    leader             TEXT,
    status             TEXT NOT NULL DEFAULT 'planned',
    signups_locked     INTEGER NOT NULL DEFAULT 0,
    discord_channel_id TEXT,
    discord_message_id TEXT,
    discord_event_id   TEXT,
    log_url            TEXT,
    report             TEXT,
    bosses_killed      TEXT NOT NULL DEFAULT '[]',
    reminder_sent_at   TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  );
  CREATE INDEX raids_starts_at ON raids (starts_at);

  CREATE TABLE signups (
    id           INTEGER PRIMARY KEY,
    raid_id      INTEGER NOT NULL REFERENCES raids (id) ON DELETE CASCADE,
    character_id INTEGER NOT NULL REFERENCES characters (id) ON DELETE CASCADE,
    status       TEXT NOT NULL,
    spec         TEXT NOT NULL,
    comment      TEXT,
    group_no     INTEGER,
    group_pos    INTEGER,
    attended     INTEGER,
    source       TEXT NOT NULL DEFAULT 'web',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL,
    UNIQUE (raid_id, character_id)
  );
  CREATE INDEX signups_character ON signups (character_id);

  CREATE TABLE audit_log (
    id           INTEGER PRIMARY KEY,
    at           TEXT NOT NULL,
    actor        TEXT NOT NULL,
    action       TEXT NOT NULL,
    raid_id      INTEGER,
    character_id INTEGER,
    details      TEXT
  );
  CREATE INDEX audit_raid ON audit_log (raid_id);

  CREATE TABLE item_cache (
    item_id    INTEGER NOT NULL,
    locale     TEXT NOT NULL,
    name       TEXT,
    quality    INTEGER,
    icon       TEXT,
    item_level INTEGER,
    tooltip    TEXT,
    fetched_at TEXT NOT NULL,
    PRIMARY KEY (item_id, locale)
  );
  ` },
  // 2: raids and characters get AUTOINCREMENT, so a deleted row's id is never handed out again
  // (shared links, audit rows and Discord buttons would otherwise point at the new row).
  {
    rebuild: true,
    sql: `
  CREATE TABLE characters_new (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    name            TEXT NOT NULL,
    surname         TEXT,
    name_key        TEXT NOT NULL UNIQUE,
    class           TEXT NOT NULL,
    spec            TEXT NOT NULL,
    offspec         TEXT,
    race            TEXT,
    level           INTEGER,
    discord_user_id TEXT,
    discord_name    TEXT,
    note            TEXT,
    ilvl            REAL,
    gear_json       TEXT,
    gear_source     TEXT,
    gear_updated_at TEXT,
    archived        INTEGER NOT NULL DEFAULT 0,
    created_at      TEXT NOT NULL,
    updated_at      TEXT NOT NULL
  );
  INSERT INTO characters_new SELECT id, name, surname, name_key, class, spec, offspec, race, level, discord_user_id,
    discord_name, note, ilvl, gear_json, gear_source, gear_updated_at, archived, created_at, updated_at FROM characters;
  DROP TABLE characters;
  ALTER TABLE characters_new RENAME TO characters;
  CREATE INDEX characters_discord ON characters (discord_user_id);

  CREATE TABLE raids_new (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    title              TEXT NOT NULL,
    instance           TEXT NOT NULL,
    size               INTEGER NOT NULL,
    starts_at          TEXT NOT NULL,
    duration_minutes   INTEGER,
    description        TEXT,
    leader             TEXT,
    status             TEXT NOT NULL DEFAULT 'planned',
    signups_locked     INTEGER NOT NULL DEFAULT 0,
    discord_channel_id TEXT,
    discord_message_id TEXT,
    discord_event_id   TEXT,
    log_url            TEXT,
    report             TEXT,
    bosses_killed      TEXT NOT NULL DEFAULT '[]',
    reminder_sent_at   TEXT,
    created_at         TEXT NOT NULL,
    updated_at         TEXT NOT NULL
  );
  INSERT INTO raids_new SELECT id, title, instance, size, starts_at, duration_minutes, description, leader, status,
    signups_locked, discord_channel_id, discord_message_id, discord_event_id, log_url, report, bosses_killed,
    reminder_sent_at, created_at, updated_at FROM raids;
  DROP TABLE raids;
  ALTER TABLE raids_new RENAME TO raids;
  CREATE INDEX raids_starts_at ON raids (starts_at);
  `,
  },
]

export type Db = DatabaseSync

export function openDb(file: string): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true })
  const db = new DatabaseSync(file)
  db.exec('PRAGMA foreign_keys = ON')
  db.exec('PRAGMA busy_timeout = 5000')
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL')
  migrate(db)
  return db
}

export function migrate(db: Db): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined
  const current = row?.user_version ?? 0
  for (let i = current; i < MIGRATIONS.length; i++) {
    const m = MIGRATIONS[i]!
    if (m.rebuild) db.exec('PRAGMA foreign_keys = OFF')
    try {
      transaction(db, () => {
        db.exec(m.sql)
        if (m.rebuild) {
          const broken = db.prepare('PRAGMA foreign_key_check').all()
          if (broken.length > 0) throw new Error(`migration ${i + 1}: foreign key check failed`)
        }
        db.exec(`PRAGMA user_version = ${i + 1}`)
      })
    } finally {
      if (m.rebuild) db.exec('PRAGMA foreign_keys = ON')
    }
  }
}

/** Runs fn inside BEGIN IMMEDIATE / COMMIT; rolls back on error. Nested calls join the outer one. */
export function transaction<T>(db: Db, fn: () => T): T {
  if (db.isTransaction) return fn()
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = fn()
    db.exec('COMMIT')
    return result
  } catch (err) {
    db.exec('ROLLBACK')
    throw err
  }
}
