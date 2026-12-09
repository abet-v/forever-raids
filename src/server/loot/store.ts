// Loot data: awards and soft reserves imported from the in-game add-on (one "session" per
// evening), plus awards officers add or correct by hand. Lives beside the Repo, on the same
// database and transactions.
//
// Re-importing an evening updates it in place, keyed by each award's uid: an award an officer
// corrected keeps the correction (only the game's facts, such as "traded", are refreshed), one
// an officer removed stays removed (a hidden row), and the awards the game no longer lists go.
// Importing an evening into another raid moves it there.

import type { SQLInputValue } from 'node:sqlite'
import { NotFoundError, ValidationError } from '../errors.ts'
import { parseItemString } from '../gear/imports.ts'
import { displayName } from '../names.ts'
import type { Repo } from '../repo.ts'
import { RAIDS } from '../../shared/game/raids.ts'
import type {
  LootAward,
  LootAwardWithRaid,
  LootCharacter,
  LootExport,
  LootImportInfo,
  LootImportResult,
  LootKind,
  LootOverview,
  LootPreview,
  LootPreviewAward,
  LootRaidRef,
  LootReserve,
  LootSource,
  LootWarning,
  RaidLoot,
} from '../../shared/loot.ts'
import { isLootKind } from '../../shared/loot.ts'
import type { Character, ClassKey, Raid, RaidStatus } from '../../shared/types.ts'
import {
  classToken,
  displayPlayerName,
  matchBoss,
  matchCharacter,
  matchContext,
  playerKey,
  zoneMatches,
  type MatchContext,
} from './match.ts'

type Row = Record<string, SQLInputValue>

/** A session whose start is further than this from the raid's date gets a warning. */
export const DATE_WARNING_MS = 24 * 60 * 60 * 1000
/** Names listed in a warning before "and N others". */
const MAX_NAMES = 12

export interface ManualAwardInput {
  itemId: number
  /** Winner from the roster... */
  characterId?: number | null
  /** ...or as typed ("Firstname Surname"). */
  playerName?: string | null
  playerClass?: ClassKey | null
  kind: LootKind
  roll?: number | null
  bossKey?: string | null
  note?: string | null
  traded?: boolean
}

export interface AwardPatch {
  characterId?: number | null
  playerName?: string | null
  playerClass?: ClassKey | null
  kind?: LootKind
  roll?: number | null
  bossKey?: string | null
  note?: string | null
  traded?: boolean
}

export interface ImportOptions {
  markAttendance: boolean
  markBosses: boolean
}

const nowIso = (): string => new Date().toISOString()
const isoOf = (unixSeconds: number): string => new Date(unixSeconds * 1000).toISOString()

function n(v: unknown): number | null {
  return v == null ? null : Number(v)
}
function s(v: unknown): string | null {
  return v == null ? null : String(v)
}
function cleanText(v: string | null | undefined, max: number): string | null {
  if (v == null) return null
  const t = v.replace(/\s+/g, ' ').trim()
  return t ? t.slice(0, max) : null
}

/** "Alicia, Bran et 3 autres". */
function nameList(names: readonly string[]): string {
  const shown = names.slice(0, MAX_NAMES)
  const rest = names.length - shown.length
  if (rest > 0) return `${shown.join(', ')} et ${rest} autre${rest > 1 ? 's' : ''}`
  if (shown.length <= 1) return shown.join('')
  return `${shown.slice(0, -1).join(', ')} et ${shown.at(-1)}`
}

function toLootCharacter(c: Pick<Character, 'id' | 'name' | 'surname' | 'class' | 'spec' | 'archived'>): LootCharacter {
  return { id: c.id, name: c.name, surname: c.surname, class: c.class, spec: c.spec, archived: c.archived }
}

function bonusIdsOf(itemString: string | null): number[] {
  return itemString ? (parseItemString(itemString)?.bonusIds ?? []) : []
}

// Columns of the award queries: the award, Wowhead's cached item (French, else English) and
// the linked character.
const AWARD_COLUMNS = `la.*,
  fr.name AS fr_name, fr.quality AS fr_quality, fr.icon AS fr_icon, fr.item_level AS fr_ilvl,
  en.name AS en_name, en.quality AS en_quality, en.icon AS en_icon, en.item_level AS en_ilvl,
  c.id AS c_id, c.name AS c_name, c.surname AS c_surname, c.class AS c_class, c.spec AS c_spec, c.archived AS c_archived`
const AWARD_JOINS = `FROM loot_awards la
  LEFT JOIN item_cache fr ON fr.item_id = la.item_id AND fr.locale = 'fr'
  LEFT JOIN item_cache en ON en.item_id = la.item_id AND en.locale = 'en'
  LEFT JOIN characters c ON c.id = la.character_id`
const RAID_COLUMNS = 'r.title AS r_title, r.instance AS r_instance, r.starts_at AS r_starts_at, r.status AS r_status'

export class LootStore {
  private readonly repo: Repo
  private readonly timeZone: string

  constructor(repo: Repo, opts: { timeZone?: string } = {}) {
    this.repo = repo
    this.timeZone = opts.timeZone ?? 'Europe/Paris'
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

  // -------------------------------------------------------------------------
  // reading

  /** The roster indexed for matching names, preferring the raid's sign-ups on a first-name tie. */
  private context(raidId?: number): MatchContext {
    const signedUp = raidId != null ? this.repo.listSignups(raidId).map((su) => su.characterId) : null
    return matchContext(this.repo.listAllCharacters(), signedUp)
  }

  /**
   * A stored award. An award stored without a character (winner not in the roster at import)
   * is linked to whoever the roster now says it is, so adding the player later is enough.
   */
  private mapAward(r: Row, ctx: MatchContext): LootAward {
    const itemString = s(r.item_string)
    let character: LootCharacter | null = null
    if (r.c_id != null) {
      character = {
        id: Number(r.c_id),
        name: String(r.c_name),
        surname: s(r.c_surname),
        class: String(r.c_class) as ClassKey,
        spec: String(r.c_spec),
        archived: Number(r.c_archived) === 1,
      }
    } else {
      const found = matchCharacter(String(r.player_name), s(r.player_class), ctx)
      character = found ? toLootCharacter(found) : null
    }
    const level = n(r.item_level)
    return {
      id: Number(r.id),
      raidId: Number(r.raid_id),
      sessionId: s(r.session_id),
      source: String(r.source) as LootSource,
      itemId: Number(r.item_id),
      itemString,
      bonusIds: bonusIdsOf(itemString),
      itemName: s(r.item_name) ?? s(r.fr_name) ?? s(r.en_name),
      itemQuality: n(r.item_quality) ?? n(r.fr_quality) ?? n(r.en_quality),
      itemLevel: level != null && level > 0 ? level : (n(r.fr_ilvl) ?? n(r.en_ilvl)),
      itemIcon: s(r.fr_icon) ?? s(r.en_icon),
      playerName: String(r.player_name),
      playerClass: classToken(s(r.player_class)),
      character,
      kind: (isLootKind(r.kind) ? r.kind : 'free') as LootKind,
      roll: n(r.roll),
      bossKey: s(r.boss_key),
      bossName: s(r.boss_name),
      awardedAt: String(r.awarded_at),
      awardedBy: s(r.awarded_by),
      traded: Number(r.traded) === 1,
      note: s(r.note),
      edited: Number(r.edited) === 1,
    }
  }

  /** The raid of an award row selected with RAID_COLUMNS. */
  private raidRef(r: Row): LootRaidRef {
    return {
      id: Number(r.raid_id),
      title: String(r.r_title),
      instance: String(r.r_instance),
      startsAt: String(r.r_starts_at),
      status: String(r.r_status) as RaidStatus,
    }
  }

  private awardRows(raidId: number): Row[] {
    return this.all(`SELECT ${AWARD_COLUMNS} ${AWARD_JOINS} WHERE la.raid_id = $raid AND la.hidden = 0 ORDER BY la.awarded_at, la.id`, {
      raid: raidId,
    })
  }

  getAward(id: number): LootAward | null {
    const row = this.get(`SELECT ${AWARD_COLUMNS} ${AWARD_JOINS} WHERE la.id = $id AND la.hidden = 0`, { id })
    return row ? this.mapAward(row, this.context(Number(row.raid_id))) : null
  }

  requireAward(id: number): LootAward {
    const award = this.getAward(id)
    if (!award) throw new NotFoundError('Objet introuvable dans le butin')
    return award
  }

  /** Awards, soft reserves and imports of a raid. */
  raidLoot(raidId: number): RaidLoot {
    this.repo.requireRaid(raidId)
    const ctx = this.context(raidId)
    const awards = this.awardRows(raidId).map((r) => this.mapAward(r, ctx))
    return { raidId, awards, reserves: this.reserves(raidId, awards, ctx), imports: this.imports(raidId) }
  }

  private reserves(raidId: number, awards: readonly LootAward[], ctx: MatchContext): LootReserve[] {
    const rows = this.all(
      `SELECT lr.*, fr.name AS fr_name, fr.quality AS fr_quality, fr.icon AS fr_icon,
              en.name AS en_name, en.quality AS en_quality, en.icon AS en_icon,
              c.id AS c_id, c.name AS c_name, c.surname AS c_surname, c.class AS c_class, c.spec AS c_spec, c.archived AS c_archived
       FROM loot_reserves lr
       LEFT JOIN item_cache fr ON fr.item_id = lr.item_id AND fr.locale = 'fr'
       LEFT JOIN item_cache en ON en.item_id = lr.item_id AND en.locale = 'en'
       LEFT JOIN characters c ON c.id = lr.character_id
       WHERE lr.raid_id = $raid ORDER BY lr.item_id, lr.player_name`,
      { raid: raidId },
    )
    // The game's name of each item, from the awards of the evening.
    const awardNames = new Map<number, LootAward>()
    for (const a of awards) if (!awardNames.has(a.itemId)) awardNames.set(a.itemId, a)
    return rows.map((r) => {
      let character: LootCharacter | null = null
      if (r.c_id != null)
        character = {
          id: Number(r.c_id),
          name: String(r.c_name),
          surname: s(r.c_surname),
          class: String(r.c_class) as ClassKey,
          spec: String(r.c_spec),
          archived: Number(r.c_archived) === 1,
        }
      else {
        const found = matchCharacter(String(r.player_name), s(r.player_class), ctx)
        character = found ? toLootCharacter(found) : null
      }
      const itemId = Number(r.item_id)
      const key = playerKey(String(r.player_name))
      const won = awards.some(
        (a) =>
          a.itemId === itemId &&
          (character && a.character ? a.character.id === character.id : playerKey(a.playerName) === key),
      )
      const fromAward = awardNames.get(itemId)
      return {
        sessionId: String(r.session_id),
        itemId,
        itemName: fromAward?.itemName ?? s(r.fr_name) ?? s(r.en_name),
        itemQuality: fromAward?.itemQuality ?? n(r.fr_quality) ?? n(r.en_quality),
        itemIcon: s(r.fr_icon) ?? s(r.en_icon),
        playerName: String(r.player_name),
        playerClass: classToken(s(r.player_class)),
        character,
        plus: Number(r.plus ?? 0),
        note: s(r.note),
        won,
      }
    })
  }

  private imports(raidId: number): LootImportInfo[] {
    return this.all('SELECT * FROM loot_imports WHERE raid_id = $raid ORDER BY started_at', { raid: raidId }).map((r) => ({
      sessionId: String(r.session_id),
      addon: s(r.addon_version),
      zoneName: s(r.zone_name),
      startedAt: String(r.started_at),
      endedAt: s(r.ended_at),
      exportedBy: s(r.exported_by),
      importedAt: String(r.imported_at),
      importedBy: String(r.imported_by),
      awards: Number(r.award_count),
      reserves: Number(r.reserve_count),
      players: Number(r.player_count),
    }))
  }

  /** What a character won, newest first (awards linked to them, or whose name says it is them). */
  characterLoot(characterId: number): LootAwardWithRaid[] {
    this.repo.requireCharacter(characterId)
    const ctx = this.context()
    return this.all(
      `SELECT ${AWARD_COLUMNS}, ${RAID_COLUMNS} ${AWARD_JOINS} JOIN raids r ON r.id = la.raid_id
       WHERE la.hidden = 0 AND (la.character_id = $id OR la.character_id IS NULL)
       ORDER BY la.awarded_at DESC, la.id DESC`,
      { id: characterId },
    )
      .map((r) => ({ ...this.mapAward(r, ctx), raid: this.raidRef(r) }))
      .filter((a) => a.character?.id === characterId)
  }

  /** Every award with its raid, the attendance of every raid, and the characters they name. */
  overview(): LootOverview {
    const ctx = this.context()
    const awards: LootAwardWithRaid[] = this.all(
      `SELECT ${AWARD_COLUMNS}, ${RAID_COLUMNS} ${AWARD_JOINS} JOIN raids r ON r.id = la.raid_id
       WHERE la.hidden = 0 ORDER BY la.awarded_at DESC, la.id DESC`,
    ).map((r) => ({ ...this.mapAward(r, ctx), raid: this.raidRef(r) }))
    const raids = new Map<number, LootRaidRef & { attended: number[] }>()
    const attendance = this.all(
      `SELECT r.id, r.title, r.instance, r.starts_at, r.status, s.character_id
       FROM raids r LEFT JOIN signups s ON s.raid_id = r.id AND s.attended = 1
       WHERE r.status != 'cancelled'
         AND (s.character_id IS NOT NULL OR EXISTS (SELECT 1 FROM loot_awards la WHERE la.raid_id = r.id AND la.hidden = 0))
       ORDER BY r.starts_at DESC`,
    )
    for (const r of attendance) {
      const id = Number(r.id)
      let raid = raids.get(id)
      if (!raid) {
        raid = {
          id,
          title: String(r.title),
          instance: String(r.instance),
          startsAt: String(r.starts_at),
          status: String(r.status) as RaidStatus,
          attended: [],
        }
        raids.set(id, raid)
      }
      if (r.character_id != null) raid.attended.push(Number(r.character_id))
    }
    const named = new Set<number>()
    for (const a of awards) if (a.character) named.add(a.character.id)
    for (const raid of raids.values()) for (const id of raid.attended) named.add(id)
    const characters = this.repo
      .listAllCharacters()
      .filter((c) => named.has(c.id))
      .map(toLootCharacter)
    return { awards, raids: [...raids.values()], characters }
  }

  /** Item ids of a raid's loot (awards and reserves). */
  raidItemIds(raidId: number): number[] {
    return this.all(
      `SELECT item_id FROM loot_awards WHERE raid_id = $raid AND hidden = 0
       UNION SELECT item_id FROM loot_reserves WHERE raid_id = $raid`,
      { raid: raidId },
    ).map((r) => Number(r.item_id))
  }

  /** The ids among these that Wowhead was never asked about (no row in the item cache). */
  itemsNotCached(ids: readonly number[]): number[] {
    const unique = [...new Set(ids)]
    if (unique.length === 0) return []
    const known = new Set(
      this.all(
        `SELECT DISTINCT item_id FROM item_cache WHERE item_id IN (${unique.map((_, i) => `$i${i}`).join(', ')})`,
        Object.fromEntries(unique.map((id, i) => [`i${i}`, id])),
      ).map((r) => Number(r.item_id)),
    )
    return unique.filter((id) => !known.has(id))
  }

  // -------------------------------------------------------------------------
  // import from the add-on

  private importRow(sessionId: string): Row | undefined {
    return this.get('SELECT * FROM loot_imports WHERE session_id = $id', { id: sessionId })
  }

  /** The evening's stored awards by uid (in whichever raid): whether an officer corrected or removed them. */
  private storedByUid(sessionId: string): Map<string, { id: number; edited: boolean; hidden: boolean }> {
    const map = new Map<string, { id: number; edited: boolean; hidden: boolean }>()
    const rows = this.all('SELECT id, uid, edited, hidden FROM loot_awards WHERE session_id = $session AND uid IS NOT NULL', {
      session: sessionId,
    })
    for (const r of rows) map.set(String(r.uid), { id: Number(r.id), edited: Number(r.edited) === 1, hidden: Number(r.hidden) === 1 })
    return map
  }

  private formatDate(iso: string): string {
    return new Intl.DateTimeFormat('fr-FR', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: this.timeZone,
    }).format(new Date(iso))
  }

  /** What importing this evening into the raid would do, without changing anything. */
  preview(raidId: number, exp: LootExport): LootPreview {
    const raid = this.repo.requireRaid(raidId)
    const ctx = this.context(raidId)
    const stored = this.storedByUid(exp.id)
    const existing = this.importRow(exp.id)

    const awards: LootPreviewAward[] = exp.awards.map((a) => {
      const prior = stored.get(a.uid)
      const character = matchCharacter(a.player, a.class, ctx)
      const boss = matchBoss(raid.instance, a.bossName)
      return {
        uid: a.uid,
        itemId: a.item,
        bonusIds: bonusIdsOf(a.itemString || null),
        itemName: a.name || null,
        itemQuality: a.quality,
        itemLevel: a.ilvl > 0 ? a.ilvl : null,
        playerName: displayPlayerName(a.player),
        playerClass: classToken(a.class) ?? character?.class ?? null,
        character: character ? toLootCharacter(character) : null,
        kind: a.kind,
        roll: a.roll,
        bossKey: boss?.key ?? null,
        bossName: boss?.nameFr ?? (a.bossName || null),
        awardedAt: isoOf(a.at),
        traded: a.traded,
        note: a.note || null,
        keepsCorrection: !!prior && prior.edited && !prior.hidden,
        staysRemoved: !!prior?.hidden,
      }
    })

    // Attendance: who the game saw, against the raid's sign-ups.
    const signups = this.repo.listSignups(raidId)
    const signedUp = new Map(signups.map((su) => [su.characterId, su]))
    const seenIds = new Set<number>()
    const notSignedUp: string[] = []
    for (const [name, cls] of exp.players) {
      const c = matchCharacter(name, cls, ctx)
      if (c) seenIds.add(c.id)
      if (!c || !signedUp.has(c.id)) notSignedUp.push(displayPlayerName(name))
    }
    for (const a of awards) if (a.character) seenIds.add(a.character.id)
    const seen = signups.filter((su) => seenIds.has(su.characterId))

    const { bosses, otherBosses } = this.killedBosses(raid, exp)

    const warnings: LootWarning[] = []
    if (exp.awards.length === 0)
      warnings.push({ code: 'empty', message: 'Ce code ne contient aucun objet attribué : seuls la présence et les boss seront repris.' })
    const startedAt = isoOf(exp.startedAt)
    if (Math.abs(Date.parse(startedAt) - Date.parse(raid.startsAt)) > DATE_WARNING_MS)
      warnings.push({
        code: 'date',
        message: `Cette soirée a commencé ${this.formatDate(startedAt)}, alors que ce raid est prévu ${this.formatDate(raid.startsAt)}. Vérifie que c’est le bon raid.`,
      })
    if (!zoneMatches(raid.instance, exp.zone.name))
      warnings.push({
        code: 'zone',
        message: `La soirée s’est passée dans « ${exp.zone.name} », pas dans ${RAIDS[raid.instance]?.nameFr ?? raid.instance}.`,
      })
    const unmatched = [...new Set(awards.filter((a) => !a.character && !a.staysRemoved).map((a) => a.playerName))]
    if (unmatched.length > 0)
      warnings.push({
        code: 'unmatched',
        message:
          unmatched.length === 1
            ? `${unmatched[0]} n’est pas dans le roster : ses objets seront importés sans lien vers une fiche (ils s’y relieront dès que le perso sera ajouté).`
            : `${unmatched.length} gagnants ne sont pas dans le roster (${nameList(unmatched)}) : leurs objets seront importés sans lien vers une fiche (ils s’y relieront dès que les persos seront ajoutés).`,
      })
    let movesFrom: LootRaidRef | null = null
    if (existing && Number(existing.raid_id) !== raidId) {
      const other = this.repo.getRaid(Number(existing.raid_id))
      if (other) {
        movesFrom = { id: other.id, title: other.title, instance: other.instance, startsAt: other.startsAt, status: other.status }
        warnings.push({
          code: 'moved',
          message: `Cette soirée est déjà importée dans le raid « ${other.title} » (${this.formatDate(other.startsAt)}) : l’importer ici la retirera de là-bas.`,
        })
      }
    }
    if (exp.endedAt == null)
      warnings.push({
        code: 'open',
        message: 'La séance était encore ouverte en jeu au moment de l’export : refais un export à la fin pour avoir tout le butin.',
      })
    const pending = awards.filter((a) => !a.traded && !a.staysRemoved).length
    if (pending > 0)
      warnings.push({
        code: 'not_traded',
        message:
          pending === 1
            ? '1 objet n’avait pas encore été échangé à son gagnant au moment de l’export.'
            : `${pending} objets n’avaient pas encore été échangés à leurs gagnants au moment de l’export.`,
      })

    const reserveMisses = [
      ...new Set(exp.reserves.filter((r) => !matchCharacter(r.player, r.class, ctx)).map((r) => displayPlayerName(r.player))),
    ]
    return {
      session: {
        id: exp.id,
        addon: exp.addon,
        zoneName: exp.zone.name || null,
        zoneSize: exp.zone.size,
        startedAt,
        endedAt: exp.endedAt != null ? isoOf(exp.endedAt) : null,
        exportedBy: exp.exportedBy ? displayPlayerName(exp.exportedBy) : null,
        players: exp.players.length,
      },
      awards,
      reserves: { total: exp.reserves.length, unmatched: reserveMisses },
      attendance: { seen: seen.length, toMark: seen.filter((su) => su.attended == null).length, notSignedUp },
      bosses,
      otherBosses,
      warnings,
      replaces:
        existing && Number(existing.raid_id) === raidId
          ? { importedAt: String(existing.imported_at), awards: Number(existing.award_count) }
          : null,
      movesFrom,
    }
  }

  /** Kills of the evening that match the raid's bosses (in the instance's order), and the others. */
  private killedBosses(raid: Raid, exp: LootExport): { bosses: LootPreview['bosses']; otherBosses: string[] } {
    const keys = new Set<string>()
    const otherBosses: string[] = []
    for (const b of exp.bosses) {
      const boss = matchBoss(raid.instance, b.name)
      if (boss) keys.add(boss.key)
      else if (b.name && !otherBosses.includes(b.name)) otherBosses.push(b.name)
    }
    const bosses = (RAIDS[raid.instance]?.bosses ?? [])
      .filter((b) => keys.has(b.key))
      .map((b) => ({ key: b.key, name: b.nameFr, alreadyMarked: raid.bossesKilled.includes(b.key) }))
    return { bosses, otherBosses }
  }

  /**
   * Imports (or imports again) an evening into the raid, in one transaction. Returns what it
   * did; the raid an evening moved away from is in `movedFrom`.
   */
  importSession(raidId: number, exp: LootExport, opts: ImportOptions, actor: string): LootImportResult {
    const result = this.repo.tx(() => {
      const raid = this.repo.requireRaid(raidId)
      const ctx = this.context(raidId)
      const at = nowIso()
      const existing = this.importRow(exp.id)
      let movedFrom: LootRaidRef | null = null
      const replaced = !!existing && Number(existing.raid_id) === raidId
      if (existing && !replaced) {
        const other = this.repo.getRaid(Number(existing.raid_id))
        if (other) movedFrom = { id: other.id, title: other.title, instance: other.instance, startsAt: other.startsAt, status: other.status }
        const params = { raid: raidId, session: exp.id }
        this.run('UPDATE loot_imports SET raid_id = $raid WHERE session_id = $session', params)
        this.run('UPDATE loot_awards SET raid_id = $raid WHERE session_id = $session', params)
        this.run('UPDATE loot_reserves SET raid_id = $raid WHERE session_id = $session', params)
      }

      // The import row first: awards and reserves point at it.
      this.run(
        `INSERT INTO loot_imports (raid_id, session_id, addon_version, zone_name, zone_size, started_at, ended_at, exported_by,
           imported_at, imported_by, award_count, reserve_count, player_count)
         VALUES ($raid, $session, $addon, $zone, $size, $started, $ended, $by, $at, $actor, $awards, $reserves, $players)
         ON CONFLICT (session_id) DO UPDATE SET raid_id = excluded.raid_id, addon_version = excluded.addon_version,
           zone_name = excluded.zone_name, zone_size = excluded.zone_size, started_at = excluded.started_at,
           ended_at = excluded.ended_at, exported_by = excluded.exported_by, imported_at = excluded.imported_at,
           imported_by = excluded.imported_by, award_count = excluded.award_count, reserve_count = excluded.reserve_count,
           player_count = excluded.player_count`,
        {
          raid: raidId,
          session: exp.id,
          addon: exp.addon || null,
          zone: exp.zone.name || null,
          size: exp.zone.size,
          started: isoOf(exp.startedAt),
          ended: exp.endedAt != null ? isoOf(exp.endedAt) : null,
          by: exp.exportedBy ? displayPlayerName(exp.exportedBy) : null,
          at,
          actor,
          awards: exp.awards.length,
          reserves: exp.reserves.length,
          players: exp.players.length,
        },
      )

      // Awards, by uid.
      const stored = this.storedByUid(exp.id)
      const keep = new Set<number>()
      const bossKeys = new Set((RAIDS[raid.instance]?.bosses ?? []).map((b) => b.key))
      let imported = 0
      for (const a of exp.awards) {
        const prior = stored.get(a.uid)
        const character = matchCharacter(a.player, a.class, ctx)
        const boss = matchBoss(raid.instance, a.bossName)
        const facts = {
          raid: raidId,
          session: exp.id,
          itemId: a.item,
          itemString: a.itemString || null,
          itemName: a.name || null,
          quality: a.quality,
          ilvl: a.ilvl > 0 ? a.ilvl : null,
          awardedAt: isoOf(a.at),
          awardedBy: a.by ? displayPlayerName(a.by) : null,
          traded: a.traded ? 1 : 0,
          at,
        }
        const decided = {
          characterId: character?.id ?? null,
          playerName: displayPlayerName(a.player),
          playerClass: classToken(a.class) ?? character?.class ?? null,
          kind: a.kind,
          roll: a.roll,
          bossKey: boss?.key ?? null,
          bossName: boss?.nameFr ?? (a.bossName || null),
          note: a.note || null,
        }
        if (prior) {
          keep.add(prior.id)
          if (prior.hidden) {
            this.run('UPDATE loot_awards SET raid_id = $raid, session_id = $session WHERE id = $id', {
              id: prior.id,
              raid: raidId,
              session: exp.id,
            })
            continue
          }
          if (prior.edited) {
            // The officer's winner, kind, roll, boss and note stay; the game's facts are refreshed.
            // A boss of another instance (the evening moved raid) gives way to the game's.
            const known = `boss_key IS NULL OR boss_key IN (${[...bossKeys].map((_, i) => `$k${i}`).join(', ') || 'NULL'})`
            this.run(
              `UPDATE loot_awards SET raid_id = $raid, session_id = $session, item_id = $itemId, item_string = $itemString,
                 item_name = $itemName, item_quality = $quality, item_level = $ilvl, awarded_at = $awardedAt,
                 awarded_by = $awardedBy, traded = $traded, updated_at = $at,
                 boss_key = CASE WHEN ${known} THEN boss_key ELSE $bossKey END,
                 boss_name = CASE WHEN ${known} THEN boss_name ELSE $bossName END
               WHERE id = $id`,
              {
                ...facts,
                id: prior.id,
                bossKey: decided.bossKey,
                bossName: decided.bossName,
                ...Object.fromEntries([...bossKeys].map((k, i) => [`k${i}`, k])),
              },
            )
          } else {
            this.run(
              `UPDATE loot_awards SET raid_id = $raid, session_id = $session, item_id = $itemId, item_string = $itemString,
                 item_name = $itemName, item_quality = $quality, item_level = $ilvl, awarded_at = $awardedAt,
                 awarded_by = $awardedBy, traded = $traded, character_id = $characterId, player_name = $playerName,
                 player_class = $playerClass, kind = $kind, roll = $roll, boss_key = $bossKey, boss_name = $bossName,
                 note = $note, updated_at = $at
               WHERE id = $id`,
              { ...facts, ...decided, id: prior.id },
            )
          }
          imported += 1
          continue
        }
        const res = this.run(
          `INSERT INTO loot_awards (raid_id, session_id, uid, source, character_id, player_name, player_class, item_id,
             item_string, item_name, item_quality, item_level, kind, roll, boss_key, boss_name, awarded_at, awarded_by,
             traded, note, created_at, updated_at)
           VALUES ($raid, $session, $uid, 'addon', $characterId, $playerName, $playerClass, $itemId, $itemString, $itemName,
             $quality, $ilvl, $kind, $roll, $bossKey, $bossName, $awardedAt, $awardedBy, $traded, $note, $at, $at)`,
          { ...facts, ...decided, uid: a.uid },
        )
        keep.add(Number(res.lastInsertRowid))
        imported += 1
      }
      // What the game no longer lists goes, unless an officer corrected it.
      const left = this.all('SELECT id, edited FROM loot_awards WHERE session_id = $session', { session: exp.id })
      for (const r of left) if (!keep.has(Number(r.id)) && Number(r.edited) !== 1) this.run('DELETE FROM loot_awards WHERE id = $id', { id: Number(r.id) })

      // Soft reserves: the evening's list replaces the previous one.
      this.run('DELETE FROM loot_reserves WHERE session_id = $session', { session: exp.id })
      for (const r of exp.reserves) {
        const character = matchCharacter(r.player, r.class, ctx)
        this.run(
          `INSERT INTO loot_reserves (raid_id, session_id, character_id, player_name, player_class, item_id, plus, note)
           VALUES ($raid, $session, $characterId, $playerName, $playerClass, $itemId, $plus, $note)`,
          {
            raid: raidId,
            session: exp.id,
            characterId: character?.id ?? null,
            playerName: displayPlayerName(r.player),
            playerClass: classToken(r.class) ?? character?.class ?? null,
            itemId: r.item,
            plus: r.plus,
            note: r.note || null,
          },
        )
      }

      // Presence of the sign-ups the game saw, where nobody noted it yet.
      let attendanceMarked = 0
      if (opts.markAttendance) {
        const seen = new Set<number>()
        for (const [name, cls] of exp.players) {
          const c = matchCharacter(name, cls, ctx)
          if (c) seen.add(c.id)
        }
        for (const a of exp.awards) {
          const c = matchCharacter(a.player, a.class, ctx)
          if (c) seen.add(c.id)
        }
        for (const su of this.repo.listSignups(raidId)) {
          if (su.attended != null || !seen.has(su.characterId)) continue
          this.run('UPDATE signups SET attended = 1, updated_at = $at WHERE id = $id AND attended IS NULL', { id: su.id, at })
          attendanceMarked += 1
        }
      }

      let bossesMarked = 0
      if (opts.markBosses) {
        const { bosses } = this.killedBosses(raid, exp)
        const added = bosses.filter((b) => !b.alreadyMarked).map((b) => b.key)
        if (added.length > 0) {
          const all = new Set([...raid.bossesKilled, ...added])
          const ordered = (RAIDS[raid.instance]?.bosses ?? []).map((b) => b.key).filter((k) => all.has(k))
          this.run('UPDATE raids SET bosses_killed = $bosses, updated_at = $at WHERE id = $id', {
            id: raidId,
            bosses: JSON.stringify(ordered),
            at,
          })
          bossesMarked = added.length
        }
      }

      const parts = [`${imported} objet${imported > 1 ? 's' : ''}`]
      if (attendanceMarked > 0) parts.push(`${attendanceMarked} présence${attendanceMarked > 1 ? 's' : ''} notée${attendanceMarked > 1 ? 's' : ''}`)
      if (bossesMarked > 0) parts.push(`${bossesMarked} boss`)
      if (movedFrom) parts.push(`déplacé depuis « ${movedFrom.title} »`)
      this.repo.audit(actor, 'loot.import', { raidId, details: parts.join(' · ') })
      return { awards: imported, attendanceMarked, bossesMarked, replaced, movedFrom }
    })
    return { ...result, loot: this.raidLoot(raidId) }
  }

  /** Removes an imported evening from the raid (its awards and reserves go with it). */
  deleteSession(raidId: number, sessionId: string, actor: string): void {
    this.repo.tx(() => {
      const row = this.importRow(sessionId)
      if (!row || Number(row.raid_id) !== raidId) throw new NotFoundError('Cet import n’existe pas dans ce raid')
      this.run('DELETE FROM loot_imports WHERE session_id = $id', { id: sessionId })
      this.repo.audit(actor, 'loot.session_delete', {
        raidId,
        details: `${Number(row.award_count)} objet${Number(row.award_count) > 1 ? 's' : ''}`,
      })
    })
  }

  // -------------------------------------------------------------------------
  // officers' corrections

  /** Winner of a manual award or a correction: a roster character, or a typed name. */
  private winner(input: { characterId?: number | null; playerName?: string | null; playerClass?: ClassKey | null }, raidId: number) {
    if (input.characterId != null) {
      const c = this.repo.requireCharacter(input.characterId)
      return { characterId: c.id, playerName: displayName(c), playerClass: c.class as ClassKey }
    }
    const typed = cleanText(input.playerName, 60)
    if (!typed) throw new ValidationError('Choisis le gagnant ou écris son nom')
    const name = displayPlayerName(typed)
    const found = matchCharacter(name, input.playerClass ?? null, this.context(raidId))
    return {
      characterId: found?.id ?? null,
      playerName: found ? displayName(found) : name,
      playerClass: input.playerClass ?? (found?.class as ClassKey | undefined) ?? null,
    }
  }

  private bossOf(raid: Raid, bossKey: string | null | undefined): { key: string | null; name: string | null } {
    if (bossKey == null || bossKey === '') return { key: null, name: null }
    const boss = (RAIDS[raid.instance]?.bosses ?? []).find((b) => b.key === bossKey)
    if (!boss) throw new ValidationError('Ce boss n’est pas dans ce raid')
    return { key: boss.key, name: boss.nameFr }
  }

  addAward(raidId: number, input: ManualAwardInput, actor: string): LootAward {
    const id = this.repo.tx(() => {
      const raid = this.repo.requireRaid(raidId)
      if (!isLootKind(input.kind)) throw new ValidationError('Type d’attribution inconnu')
      const who = this.winner(input, raidId)
      const boss = this.bossOf(raid, input.bossKey)
      const at = nowIso()
      // Dated with the raid once it has started, so it sorts with the evening.
      const awardedAt = Date.parse(raid.startsAt) <= Date.now() ? raid.startsAt : at
      const res = this.run(
        `INSERT INTO loot_awards (raid_id, source, character_id, player_name, player_class, item_id, kind, roll, boss_key,
           boss_name, awarded_at, awarded_by, traded, note, created_at, updated_at)
         VALUES ($raid, 'manual', $characterId, $playerName, $playerClass, $itemId, $kind, $roll, $bossKey, $bossName,
           $awardedAt, NULL, $traded, $note, $at, $at)`,
        {
          raid: raidId,
          ...who,
          itemId: input.itemId,
          kind: input.kind,
          roll: input.roll ?? null,
          bossKey: boss.key,
          bossName: boss.name,
          awardedAt,
          traded: input.traded === false ? 0 : 1,
          note: cleanText(input.note, 200),
          at,
        },
      )
      this.repo.audit(actor, 'loot.add', { raidId, details: `objet ${input.itemId} → ${who.playerName}` })
      return Number(res.lastInsertRowid)
    })
    return this.requireAward(id)
  }

  updateAward(id: number, patch: AwardPatch, actor: string): LootAward {
    this.repo.tx(() => {
      const cur = this.requireAward(id)
      const raid = this.repo.requireRaid(cur.raidId)
      const sets: string[] = ['edited = 1', 'updated_at = $at']
      const params: Row = { id, at: nowIso() }
      const changed: string[] = []
      if (patch.characterId !== undefined || patch.playerName !== undefined) {
        const who = this.winner(
          { characterId: patch.characterId, playerName: patch.playerName, playerClass: patch.playerClass ?? null },
          cur.raidId,
        )
        sets.push('character_id = $characterId', 'player_name = $playerName', 'player_class = $playerClass')
        Object.assign(params, who)
        changed.push(`gagnant ${who.playerName}`)
      }
      if (patch.kind !== undefined) {
        if (!isLootKind(patch.kind)) throw new ValidationError('Type d’attribution inconnu')
        sets.push('kind = $kind')
        params.kind = patch.kind
        changed.push(patch.kind.toUpperCase())
      }
      if (patch.roll !== undefined) {
        sets.push('roll = $roll')
        params.roll = patch.roll
        changed.push('jet')
      }
      if (patch.bossKey !== undefined) {
        const boss = this.bossOf(raid, patch.bossKey)
        sets.push('boss_key = $bossKey', 'boss_name = $bossName')
        params.bossKey = boss.key
        // Clearing the boss of an imported award keeps the game's name out: "no boss" means none.
        params.bossName = boss.name
        changed.push('boss')
      }
      if (patch.note !== undefined) {
        sets.push('note = $note')
        params.note = cleanText(patch.note, 200)
        changed.push('note')
      }
      if (patch.traded !== undefined) {
        sets.push('traded = $traded')
        params.traded = patch.traded ? 1 : 0
        changed.push(patch.traded ? 'échangé' : 'pas échangé')
      }
      if (changed.length === 0) throw new ValidationError('Rien à modifier')
      this.run(`UPDATE loot_awards SET ${sets.join(', ')} WHERE id = $id`, params)
      this.repo.audit(actor, 'loot.update', { raidId: cur.raidId, details: `${cur.itemName ?? `objet ${cur.itemId}`} : ${changed.join(', ')}` })
    })
    return this.requireAward(id)
  }

  /** Removes an award. One from the add-on is only hidden, so importing the evening again does not bring it back. */
  deleteAward(id: number, actor: string): LootAward {
    return this.repo.tx(() => {
      const cur = this.requireAward(id)
      if (cur.source === 'addon') this.run('UPDATE loot_awards SET hidden = 1, updated_at = $at WHERE id = $id', { id, at: nowIso() })
      else this.run('DELETE FROM loot_awards WHERE id = $id', { id })
      this.repo.audit(actor, 'loot.delete', { raidId: cur.raidId, details: `${cur.itemName ?? `objet ${cur.itemId}`} → ${cur.playerName}` })
      return cur
    })
  }
}
