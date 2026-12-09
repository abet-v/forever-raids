// Loot of a raid: what an import would do, importing an evening again, officers' corrections,
// attendance and bosses taken from the game, and the reads behind the pages.

import { describe, expect, it } from 'vitest'
import { NotFoundError, ValidationError } from '../../src/server/errors.ts'
import { decodeLootCode, encodeLootCode } from '../../src/server/loot/code.ts'
import { LootStore } from '../../src/server/loot/store.ts'
import { award, RAID_START, sampleSession, SESSION_ID, START } from './fixtures/loot.ts'
import { testRepo } from './fixtures/gear/helpers.ts'

const OPTS = { markAttendance: true, markBosses: true }
const NONE = { markAttendance: false, markBosses: false }

function exp(overrides: Record<string, unknown> = {}) {
  return decodeLootCode(encodeLootCode(sampleSession(overrides)))
}

function setup() {
  const repo = testRepo()
  const store = new LootStore(repo, { timeZone: 'Europe/Paris' })
  const raid = repo.createRaid({ title: 'Cœur du Magma', instance: 'mc', startsAt: RAID_START })
  const sokushi = repo.createCharacter({ name: 'Sokushi', surname: 'Seigen', class: 'PRIEST', spec: 'disc' })
  const sarou = repo.createCharacter({ name: 'Sarouelman', surname: 'Lebabos', class: 'SHAMAN', spec: 'rsham' })
  const alicia = repo.createCharacter({ name: 'Alicia', surname: 'Brisecorne', class: 'PRIEST', spec: 'disc' })
  for (const c of [sokushi, sarou, alicia])
    repo.upsertSignup({ raidId: raid.id, characterId: c.id, status: 'confirmed', source: 'web', force: true })
  const count = (table: string) => (repo.db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  const attended = (raidId = raid.id) =>
    Object.fromEntries(repo.listSignups(raidId).map((su) => [su.character.name, su.attended]))
  return { repo, store, raid, sokushi, sarou, alicia, count, attended }
}

describe('preview', () => {
  it('shows who gets what, the attendance and the bosses, without saving anything', () => {
    const t = setup()
    const p = t.store.preview(t.raid.id, exp())
    expect(p.warnings).toEqual([])
    expect(p.session).toEqual({
      id: SESSION_ID,
      addon: '1.0.0',
      zoneName: 'Cœur du Magma',
      zoneSize: 40,
      startedAt: RAID_START,
      endedAt: '2026-12-10T22:00:00.000Z',
      exportedBy: 'Sokushi Seigen',
      players: 3,
    })
    expect(p.awards.map((a) => [a.playerName, a.character?.id, a.kind, a.bossKey, a.bossName])).toEqual([
      ['Sarouelman Lebabos', t.sarou.id, 'sr', 'lucifron', 'Lucifron'],
      ['Alicia Brisecorne', t.alicia.id, 'ms', 'magmadar', 'Magmadar'],
    ])
    expect(p.awards[1]).toMatchObject({ roll: 87, itemName: 'Bottes d’Arcaniste', itemQuality: 4, itemLevel: 66 })
    expect(p.attendance).toEqual({ seen: 3, toMark: 3, notSignedUp: [] })
    expect(p.bosses).toEqual([
      { key: 'lucifron', name: 'Lucifron', alreadyMarked: false },
      { key: 'magmadar', name: 'Magmadar', alreadyMarked: false },
    ])
    expect(p.reserves).toEqual({ total: 2, unmatched: [] })
    expect(p.replaces).toBeNull()
    expect(p.movesFrom).toBeNull()
    expect(t.count('loot_awards') + t.count('loot_imports') + t.count('loot_reserves')).toBe(0)
  })

  it('warns about the date, the zone, unknown winners, an open session and untraded items', () => {
    const t = setup()
    const week = 7 * 86_400
    const p = t.store.preview(
      t.raid.id,
      exp({
        startedAt: START + week,
        endedAt: null,
        zone: { name: 'Repaire d’Onyxia' },
        players: [['Bran-Dur', 'WARRIOR']],
        bosses: [{ name: 'Onyxia', at: START + week }],
        reserves: [{ item: 18203, player: 'Bran-Dur', class: 'WARRIOR', plus: 0, note: '' }],
        awards: [award(1, { player: 'Bran-Dur', class: 'WARRIOR', at: START + week, traded: false }), award(2, { player: 'Kaelis' })],
      }),
    )
    expect(p.warnings.map((w) => w.code)).toEqual(['date', 'zone', 'unmatched', 'open', 'not_traded'])
    const text = Object.fromEntries(p.warnings.map((w) => [w.code, w.message]))
    expect(text.date).toContain('jeudi 17 décembre 2026 à 20:00')
    expect(text.date).toContain('jeudi 10 décembre 2026 à 20:00')
    expect(text.zone).toContain('« Repaire d’Onyxia », pas dans Cœur du Magma')
    expect(text.unmatched).toContain('2 gagnants ne sont pas dans le roster (Bran Dur et Kaelis)')
    expect(text.not_traded).toContain('1 objet n’avait pas encore été échangé')
    expect(p.attendance).toEqual({ seen: 0, toMark: 0, notSignedUp: ['Bran Dur'] })
    expect(p.reserves.unmatched).toEqual(['Bran Dur'])
    expect(p.bosses).toEqual([])
    expect(p.otherBosses).toEqual(['Onyxia'])
  })

  it('warns about an evening without loot, and one already imported into another raid', () => {
    const t = setup()
    expect(t.store.preview(t.raid.id, exp({ awards: [] })).warnings.map((w) => w.code)).toEqual(['empty'])
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    expect(t.store.preview(t.raid.id, exp()).replaces).toMatchObject({ awards: 2 })
    const other = t.repo.createRaid({ title: 'Cœur du Magma, suite', instance: 'mc', startsAt: '2026-12-11T19:00:00.000Z' })
    const p = t.store.preview(other.id, exp())
    expect(p.warnings.map((w) => w.code)).toEqual(['moved'])
    expect(p.warnings[0]!.message).toContain('« Cœur du Magma » (jeudi 10 décembre 2026 à 20:00)')
    expect(p.movesFrom).toMatchObject({ id: t.raid.id, title: 'Cœur du Magma' })
    expect(p.replaces).toBeNull()
  })
})

describe('importSession', () => {
  it('imports an evening once, however many times it is pasted', () => {
    const t = setup()
    const first = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    expect(first).toMatchObject({ awards: 2, replaced: false, movedFrom: null })
    const ids = first.loot.awards.map((a) => a.id)
    const again = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    expect(again).toMatchObject({ awards: 2, replaced: true, attendanceMarked: 0, bossesMarked: 0 })
    expect(again.loot.awards.map((a) => a.id)).toEqual(ids)
    expect(again.loot.imports).toHaveLength(1)
    expect(t.count('loot_awards')).toBe(2)
    expect(t.count('loot_reserves')).toBe(2)
    expect(again.loot.awards[0]).toMatchObject({
      raidId: t.raid.id,
      sessionId: SESSION_ID,
      source: 'addon',
      itemId: 18203,
      bonusIds: [],
      itemName: 'Brassards d’Eskhandar',
      playerName: 'Sarouelman Lebabos',
      playerClass: 'SHAMAN',
      character: { id: t.sarou.id, name: 'Sarouelman', surname: 'Lebabos' },
      kind: 'sr',
      roll: null,
      bossKey: 'lucifron',
      awardedAt: '2026-12-10T19:26:40.000Z',
      awardedBy: 'Sokushi Seigen',
      traded: true,
      note: null,
      edited: false,
    })
  })

  it('replaces the evening’s awards with the new list and keeps the ones added by hand', () => {
    const t = setup()
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const manual = t.store.addAward(t.raid.id, { itemId: 19019, characterId: t.sokushi.id, kind: 'free' }, 'officer')
    const res = t.store.importSession(
      t.raid.id,
      exp({
        awards: [
          award(1, { player: 'Sokushi-Seigen', class: 'PRIEST', kind: 'ms', roll: 55 }),
          award(3, { item: 17076, name: 'Bonereaver’s Edge', bossName: 'Garr' }),
        ],
        reserves: [],
      }),
      OPTS,
      'officer',
    )
    // The award added by hand is dated with the raid's start, before the evening's first drop.
    expect(res.loot.awards.map((a) => [a.id === manual.id, a.source, a.itemId, a.playerName, a.kind, a.bossKey])).toEqual([
      [true, 'manual', 19019, 'Sokushi Seigen', 'free', null],
      [false, 'addon', 18203, 'Sokushi Seigen', 'ms', 'lucifron'],
      [false, 'addon', 17076, 'Sarouelman Lebabos', 'sr', 'garr'],
    ])
    expect(res.loot.reserves).toEqual([])
    expect(res.loot.imports[0]).toMatchObject({ awards: 2, reserves: 0, players: 3, importedBy: 'officer' })
  })

  it('keeps an officer’s correction and refreshes only what the game knows', () => {
    const t = setup()
    const first = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const bracers = first.loot.awards.find((a) => a.itemId === 18203)!
    t.store.updateAward(bracers.id, { kind: 'os', characterId: t.alicia.id }, 'officer')
    expect(t.store.preview(t.raid.id, exp()).awards[0]).toMatchObject({ keepsCorrection: true, staysRemoved: false })
    // The game now says the bracers are not traded yet, and forgot them on a third export.
    t.store.importSession(t.raid.id, exp({ awards: [award(1, { traded: false }), award(2)] }), OPTS, 'officer')
    expect(t.store.requireAward(bracers.id)).toMatchObject({ kind: 'os', character: { id: t.alicia.id }, traded: false, edited: true })
    t.store.importSession(t.raid.id, exp({ awards: [award(2)] }), OPTS, 'officer')
    expect(t.store.requireAward(bracers.id)).toMatchObject({ kind: 'os', playerName: 'Alicia Brisecorne' })
  })

  it('does not bring back an award an officer removed', () => {
    const t = setup()
    const first = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const boots = first.loot.awards.find((a) => a.itemId === 16800)!
    t.store.deleteAward(boots.id, 'officer')
    expect(() => t.store.requireAward(boots.id)).toThrow(NotFoundError)
    expect(t.store.preview(t.raid.id, exp()).awards[1]).toMatchObject({ staysRemoved: true, keepsCorrection: false })
    const again = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    expect(again.loot.awards.map((a) => a.itemId)).toEqual([18203])
    expect(again.loot.reserves.find((r) => r.itemId === 16800)?.won).toBe(false)
  })

  it('notes the presence of the players the game saw, never over an officer’s choice', () => {
    const t = setup()
    const bran = t.repo.createCharacter({ name: 'Bran', class: 'WARRIOR', spec: 'prot' })
    t.repo.upsertSignup({ raidId: t.raid.id, characterId: bran.id, status: 'confirmed', source: 'web', force: true })
    const sarouSignup = t.repo.listSignups(t.raid.id).find((su) => su.characterId === t.sarou.id)!
    t.repo.setAttendance(t.raid.id, [{ signupId: sarouSignup.id, attended: false }])
    expect(t.store.preview(t.raid.id, exp()).attendance).toEqual({ seen: 3, toMark: 2, notSignedUp: [] })
    const res = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    expect(res.attendanceMarked).toBe(2)
    // Bran was not in the raid group: his presence stays to be decided.
    expect(t.attended()).toEqual({ Sokushi: true, Sarouelman: false, Alicia: true, Bran: null })
  })

  it('leaves attendance and bosses alone when asked to', () => {
    const t = setup()
    const res = t.store.importSession(t.raid.id, exp(), NONE, 'officer')
    expect(res).toMatchObject({ attendanceMarked: 0, bossesMarked: 0 })
    expect(t.attended()).toEqual({ Sokushi: null, Sarouelman: null, Alicia: null })
    expect(t.repo.requireRaid(t.raid.id).bossesKilled).toEqual([])
  })

  it('adds the bosses killed to those already noted, in the instance’s order', () => {
    const t = setup()
    t.repo.updateRaid(t.raid.id, { bossesKilled: ['garr'] })
    const p = t.store.preview(t.raid.id, exp({ bosses: [{ name: 'Magmadar' }, { name: 'Garr' }, { name: 'Lucifron' }] }))
    expect(p.bosses.map((b) => [b.key, b.alreadyMarked])).toEqual([
      ['lucifron', false],
      ['magmadar', false],
      ['garr', true],
    ])
    const res = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    expect(res.bossesMarked).toBe(2)
    expect(t.repo.requireRaid(t.raid.id).bossesKilled).toEqual(['lucifron', 'magmadar', 'garr'])
  })

  it('moves an evening imported into the wrong raid, with its corrections', () => {
    const t = setup()
    const first = t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const bracers = first.loot.awards.find((a) => a.itemId === 18203)!
    t.store.updateAward(bracers.id, { bossKey: 'magmadar', note: 'vu avec le RL' }, 'officer')
    const manual = t.store.addAward(t.raid.id, { itemId: 19019, characterId: t.sokushi.id, kind: 'free' }, 'officer')
    const ony = t.repo.createRaid({ title: 'Onyxia', instance: 'ony', startsAt: RAID_START })
    const res = t.store.importSession(ony.id, exp(), OPTS, 'officer')
    expect(res).toMatchObject({ replaced: false, movedFrom: { id: t.raid.id, title: 'Cœur du Magma' } })
    expect(res.loot.awards.map((a) => a.itemId)).toEqual([18203, 16800])
    // Magmadar is not in Onyxia's Lair: the game's boss (none there either) replaces it.
    expect(t.store.requireAward(bracers.id)).toMatchObject({ raidId: ony.id, bossKey: null, bossName: 'Lucifron', note: 'vu avec le RL' })
    const left = t.store.raidLoot(t.raid.id)
    expect(left.awards.map((a) => a.id)).toEqual([manual.id])
    expect(left.imports).toEqual([])
    expect(left.reserves).toEqual([])
    expect(t.repo.listAudit({ raidId: ony.id })[0]!.details).toContain('déplacé depuis « Cœur du Magma »')
  })

  it('takes the game’s boss names as they are in a custom raid', () => {
    const t = setup()
    const custom = t.repo.createRaid({ title: 'Sortie libre', instance: 'other', startsAt: RAID_START })
    expect(t.store.preview(custom.id, exp()).warnings).toEqual([])
    const res = t.store.importSession(custom.id, exp(), OPTS, 'officer')
    expect(res.loot.awards.map((a) => [a.bossKey, a.bossName])).toEqual([
      [null, 'Lucifron'],
      [null, 'Magmadar'],
    ])
    expect(res.bossesMarked).toBe(0)
  })

  it('writes what it did in the journal', () => {
    const t = setup()
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const entry = t.repo.listAudit({ raidId: t.raid.id }).find((e) => e.action === 'loot.import')
    expect(entry).toMatchObject({ actor: 'officer', details: '2 objets · 3 présences notées · 2 boss' })
  })
})

describe('deleteSession', () => {
  it('removes an imported evening with its reserves, not the awards added by hand', () => {
    const t = setup()
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const manual = t.store.addAward(t.raid.id, { itemId: 19019, characterId: t.sokushi.id, kind: 'free' }, 'officer')
    t.store.deleteSession(t.raid.id, SESSION_ID, 'officer')
    const loot = t.store.raidLoot(t.raid.id)
    expect(loot.awards.map((a) => a.id)).toEqual([manual.id])
    expect(loot.imports).toEqual([])
    expect(t.count('loot_reserves')).toBe(0)
    expect(() => t.store.deleteSession(t.raid.id, SESSION_ID, 'officer')).toThrow(NotFoundError)
  })

  it('goes with its raid, and outlives a deleted character under the name the game gave', () => {
    const t = setup()
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    t.repo.deleteCharacter(t.alicia.id)
    const boots = t.store.raidLoot(t.raid.id).awards.find((a) => a.itemId === 16800)!
    expect(boots).toMatchObject({ character: null, playerName: 'Alicia Brisecorne' })
    t.repo.deleteRaid(t.raid.id)
    expect(t.count('loot_awards') + t.count('loot_imports') + t.count('loot_reserves')).toBe(0)
  })
})

describe('reading', () => {
  it('tells which reserves were won', () => {
    const t = setup()
    const loot = t.store.importSession(t.raid.id, exp(), OPTS, 'officer').loot
    expect(loot.reserves.map((r) => [r.itemId, r.itemName, r.playerName, r.character?.id, r.plus, r.note, r.won])).toEqual([
      [16800, 'Bottes d’Arcaniste', 'Sokushi Seigen', t.sokushi.id, 1, 'pour le set', false],
      [18203, 'Brassards d’Eskhandar', 'Sarouelman Lebabos', t.sarou.id, 0, null, true],
    ])
  })

  it('links a winner to their character once it is added to the roster', () => {
    const t = setup()
    const p = t.store.preview(t.raid.id, exp({ awards: [award(1, { player: 'Nouveau-Venu', class: 'MAGE' })] }))
    expect(p.warnings.map((w) => w.message)).toEqual([
      'Nouveau Venu n’est pas dans le roster : ses objets seront importés sans lien vers une fiche (ils s’y relieront dès que le perso sera ajouté).',
    ])
    const res = t.store.importSession(t.raid.id, exp({ awards: [award(1, { player: 'Nouveau-Venu', class: 'MAGE' })] }), OPTS, 'officer')
    expect(res.loot.awards[0]!.character).toBeNull()
    const venu = t.repo.createCharacter({ name: 'Nouveau', surname: 'Venu', class: 'MAGE', spec: 'frost' })
    expect(t.store.raidLoot(t.raid.id).awards[0]!.character?.id).toBe(venu.id)
    expect(t.store.characterLoot(venu.id).map((a) => a.itemId)).toEqual([18203])
  })

  it('lists a character’s loot newest first, with the raid', () => {
    const t = setup()
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const earlier = t.repo.createRaid({ title: 'Onyxia', instance: 'ony', startsAt: '2026-12-03T19:00:00.000Z' })
    t.store.addAward(earlier.id, { itemId: 17078, characterId: t.alicia.id, kind: 'ms', bossKey: 'onyxia' }, 'officer')
    const loot = t.store.characterLoot(t.alicia.id)
    expect(loot.map((a) => [a.itemId, a.raid.title, a.raid.instance])).toEqual([
      [16800, 'Cœur du Magma', 'mc'],
      [17078, 'Onyxia', 'ony'],
    ])
    expect(t.store.characterLoot(t.sokushi.id)).toEqual([])
  })

  it('gives every award with its raid, the attendance and the characters named', () => {
    const t = setup()
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    const empty = t.repo.createRaid({ title: 'Rien', instance: 'ony', startsAt: '2026-12-03T19:00:00.000Z' })
    const o = t.store.overview()
    expect(o.awards.map((a) => [a.itemId, a.raid.id])).toEqual([
      [16800, t.raid.id],
      [18203, t.raid.id],
    ])
    expect(o.raids).toHaveLength(1)
    expect(o.raids[0]).toMatchObject({ id: t.raid.id, title: 'Cœur du Magma', instance: 'mc', startsAt: RAID_START })
    expect([...o.raids[0]!.attended].sort()).toEqual([t.sokushi.id, t.sarou.id, t.alicia.id].sort())
    expect(o.raids.some((r) => r.id === empty.id)).toBe(false)
    expect(o.characters.map((c) => c.name).sort()).toEqual(['Alicia', 'Sarouelman', 'Sokushi'])
  })

  it('names items from the game, else from Wowhead, and finds the ones Wowhead was never asked about', () => {
    const t = setup()
    t.store.importSession(t.raid.id, exp(), OPTS, 'officer')
    t.repo.putCachedItem({ itemId: 18203, locale: 'fr', name: 'Autre nom', quality: 3, icon: 'inv_bracer_x', itemLevel: 70, tooltip: null })
    t.repo.putCachedItem({ itemId: 19019, locale: 'en', name: 'Thunderfury', quality: 5, icon: 'inv_sword_39', itemLevel: 80, tooltip: null })
    const manual = t.store.addAward(t.raid.id, { itemId: 19019, characterId: t.sokushi.id, kind: 'free' }, 'officer')
    expect(manual).toMatchObject({ itemName: 'Thunderfury', itemQuality: 5, itemIcon: 'inv_sword_39', itemLevel: 80 })
    expect(t.store.raidLoot(t.raid.id).awards.find((a) => a.itemId === 18203)).toMatchObject({
      itemName: 'Brassards d’Eskhandar',
      itemQuality: 4,
      itemLevel: 66,
      itemIcon: 'inv_bracer_x',
    })
    expect(t.store.raidItemIds(t.raid.id).sort()).toEqual([16800, 18203, 19019])
    expect(t.store.itemsNotCached(t.store.raidItemIds(t.raid.id))).toEqual([16800])
  })
})

describe('officers’ corrections', () => {
  it('adds an award for a roster character, a typed name or a stranger', () => {
    const t = setup()
    const past = t.repo.createRaid({ title: 'Onyxia', instance: 'ony', startsAt: '2026-12-03T19:00:00.000Z' })
    const a = t.store.addAward(
      past.id,
      { itemId: 17078, characterId: t.sokushi.id, kind: 'ms', roll: 98, bossKey: 'onyxia', note: '  pour  le heal ' },
      'officer',
    )
    expect(a).toMatchObject({
      source: 'manual',
      sessionId: null,
      playerName: 'Sokushi Seigen',
      playerClass: 'PRIEST',
      character: { id: t.sokushi.id },
      kind: 'ms',
      roll: 98,
      bossKey: 'onyxia',
      bossName: 'Onyxia',
      // Dated with the raid, so it sorts with the evening.
      awardedAt: '2026-12-03T19:00:00.000Z',
      traded: true,
      note: 'pour le heal',
      edited: false,
    })
    const typed = t.store.addAward(past.id, { itemId: 17078, playerName: 'alicia-brisecorne', kind: 'os' }, 'officer')
    expect(typed).toMatchObject({ playerName: 'Alicia Brisecorne', playerClass: 'PRIEST', character: { id: t.alicia.id } })
    const stranger = t.store.addAward(past.id, { itemId: 17078, playerName: 'inconnu  total', playerClass: 'MAGE', kind: 'de' }, 'officer')
    expect(stranger).toMatchObject({ playerName: 'Inconnu Total', playerClass: 'MAGE', character: null, kind: 'de' })
    expect(t.repo.listAudit({ raidId: past.id })[0]).toMatchObject({ action: 'loot.add', details: 'objet 17078 → Inconnu Total' })
  })

  it('refuses an award without a winner, with a boss of another raid or for an unknown character', () => {
    const t = setup()
    expect(() => t.store.addAward(t.raid.id, { itemId: 1, kind: 'ms' }, 'officer')).toThrow(/Choisis le gagnant/)
    expect(() => t.store.addAward(t.raid.id, { itemId: 1, playerName: '  ', kind: 'ms' }, 'officer')).toThrow(ValidationError)
    expect(() => t.store.addAward(t.raid.id, { itemId: 1, characterId: t.sokushi.id, kind: 'ms', bossKey: 'onyxia' }, 'officer')).toThrow(
      'Ce boss n’est pas dans ce raid',
    )
    expect(() => t.store.addAward(t.raid.id, { itemId: 1, characterId: 999, kind: 'ms' }, 'officer')).toThrow(NotFoundError)
    expect(() => t.store.addAward(999, { itemId: 1, characterId: t.sokushi.id, kind: 'ms' }, 'officer')).toThrow(NotFoundError)
    expect(t.count('loot_awards')).toBe(0)
  })

  it('edits and removes awards', () => {
    const t = setup()
    const a = t.store.addAward(t.raid.id, { itemId: 17078, characterId: t.sokushi.id, kind: 'ms', roll: 12, bossKey: 'garr' }, 'officer')
    expect(() => t.store.updateAward(a.id, {}, 'officer')).toThrow('Rien à modifier')
    const edited = t.store.updateAward(a.id, { playerName: 'Sarouelman', kind: 'os', bossKey: null, roll: null, note: 'échange', traded: false }, 'officer')
    expect(edited).toMatchObject({
      character: { id: t.sarou.id },
      playerName: 'Sarouelman Lebabos',
      kind: 'os',
      bossKey: null,
      bossName: null,
      roll: null,
      note: 'échange',
      traded: false,
      edited: true,
    })
    expect(() => t.store.updateAward(a.id, { bossKey: 'onyxia' }, 'officer')).toThrow(ValidationError)
    // Added by hand: gone for good. From the add-on: hidden, so a new import leaves it out.
    t.store.deleteAward(a.id, 'officer')
    expect(t.count('loot_awards')).toBe(0)
    const imported = t.store.importSession(t.raid.id, exp(), OPTS, 'officer').loot.awards[0]!
    t.store.deleteAward(imported.id, 'officer')
    expect(t.repo.db.prepare('SELECT hidden FROM loot_awards WHERE id = ?').get(imported.id)).toEqual({ hidden: 1 })
    expect(() => t.store.deleteAward(imported.id, 'officer')).toThrow(NotFoundError)
    expect(t.repo.listAudit({ raidId: t.raid.id }).map((e) => e.action)).toContain('loot.delete')
  })
})
