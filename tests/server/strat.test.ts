// Strategy tab: notes per boss rewritten per instance, and who does what on each boss of a raid.

import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createAuth } from '../../src/server/auth.ts'
import { loadConfig } from '../../src/server/config.ts'
import { createBus } from '../../src/server/events.ts'
import { cleanNoteText, StratStore } from '../../src/server/strat/store.ts'
import { RAIDS } from '../../src/shared/game/raids.ts'
import { bossStrat, defaultNotes, defaultTasks, STRATS } from '../../src/shared/game/strats.ts'
import { noteLines, STRAT_LIMITS } from '../../src/shared/strat.ts'
import type { LiveEvent } from '../../src/shared/types.ts'
import { testRepo } from './fixtures/gear/helpers.ts'

const OFFICER = 'officer-pass'
const WEEK_1 = '2026-12-10T19:00:00.000Z'
const WEEK_2 = '2026-12-17T19:00:00.000Z'

function setup() {
  const repo = testRepo()
  const store = new StratStore(repo)
  const raid = repo.createRaid({ title: 'Profondeurs semaine 1', instance: 'bd', startsAt: WEEK_1 })
  const bigout = repo.createCharacter({ name: 'Bigout', surname: 'Lefort', class: 'WARRIOR', spec: 'prot' })
  const kaelis = repo.createCharacter({ name: 'Kaelis', class: 'ROGUE', spec: 'combat' })
  const alicia = repo.createCharacter({ name: 'Alicia', class: 'PRIEST', spec: 'disc' })
  for (const c of [bigout, kaelis, alicia])
    repo.upsertSignup({ raidId: raid.id, characterId: c.id, status: 'confirmed', source: 'web', force: true })
  return { repo, store, raid, bigout, kaelis, alicia }
}

describe('strategy store', () => {
  it('starts from the site’s notes and lines, bosses in the instance’s order', () => {
    const t = setup()
    const st = t.store.raidStrat(t.raid.id)
    const order = RAIDS.bd!.bosses.map((b) => b.key)
    expect(order).toEqual([
      'chillhowl',
      'elder-tangleclaw',
      'amethrax',
      'well-of-sorrow',
      'khalith',
      'ravus-and-darlissa',
      'dellynar-songwood',
      'sonya-darkhallow',
    ])
    expect(RAIDS.bd!.gate).toMatchObject({ beforeBoss: 'ravus-and-darlissa' })
    expect(st.notes.map((n) => n.section)).toEqual(['general', ...order])
    expect(st.notes.every((n) => !n.custom)).toBe(true)
    expect(st.notes[0]!.text).toContain('Berceau-de-l’Hiver')
    expect(st.assignments.map((a) => a.bossKey)).toEqual(order)
    const amethrax = st.assignments.find((a) => a.bossKey === 'amethrax')!
    expect(amethrax).toMatchObject({ saved: false, updatedBy: null })
    expect(amethrax.rows).toEqual([
      { label: 'Tank rond', characterIds: [] },
      { label: 'Tank carré', characterIds: [] },
    ])
    // Every boss has default lines, the three behind the door included.
    expect(st.assignments.every((a) => a.rows.length > 0)).toBe(true)
    expect(st.notes.every((n) => n.text !== '')).toBe(true)
    expect(st.characters).toEqual([])
    expect(st.assignments.every((a) => a.from === null)).toBe(true)
  })

  it('follows the Hyjal guide: Bandalar, the three wings, then the staircase', () => {
    const t = setup()
    const hyjal = t.repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: WEEK_2 })
    const info = RAIDS.hs!
    const order = info.bosses.map((b) => b.key)
    expect(order).toEqual([
      'bandalar',
      'ancient-of-decay',
      'time-lost-battalion',
      'sylvestris-dusksong',
      'anara-chillwind',
      'elder-minderel',
      'tracker-stillwind',
      'old-gloomlurker',
      'gharalis',
      'kathris',
      'council-of-thorns',
      'nythus',
      'the-wild-king',
    ])
    expect(info.bosses.map((b) => b.wing ?? null)).toEqual([
      null,
      ...Array<string>(3).fill('Verdant Labyrinth (milieu)'),
      ...Array<string>(3).fill('Southern Peaks (droite)'),
      ...Array<string>(3).fill('Undergrove'),
      null,
      null,
      null,
    ])
    expect(info.gate).toMatchObject({ beforeBoss: 'council-of-thorns', short: 'Escalier : les 3 ailes finies' })

    const st = t.store.raidStrat(hyjal.id)
    expect(st.notes.map((n) => n.section)).toEqual(['general', ...order])
    expect(st.notes.every((n) => n.text !== '' && !n.custom)).toBe(true)
    expect(st.assignments.every((a) => a.rows.length > 0 && !a.saved)).toBe(true)
    const council = bossStrat('hs', 'council-of-thorns')!
    expect(council.tanks).toBe(4)
    expect(council.tasks.filter((task) => task.role === 'tank')).toHaveLength(4)
    expect(council.tasks).toContainEqual({ label: 'Tir tranquillisant sur Baelin', role: 'ranged' })
  })

  it('has no strategy for a free-form outing', () => {
    const t = setup()
    const other = t.repo.createRaid({ title: 'Sortie', instance: 'other', startsAt: WEEK_1 })
    expect(t.store.raidStrat(other.id)).toMatchObject({ notes: [], assignments: [], characters: [] })
    expect(() => t.store.setNote('other', 'general', 'x', 'officer')).toThrow(/Pas de stratégie/)
  })

  it('saves who does what, cleaned, and goes back to the default lines on reset', () => {
    const t = setup()
    const st = t.store.setAssignments(
      t.raid.id,
      'khalith',
      [
        { label: '  Tank   (Broodweaver) ', characterIds: [t.bigout.id] },
        { label: 'Ralentit Khalith', characterIds: [t.kaelis.id, t.kaelis.id] },
        { label: '', characterIds: [] },
      ],
      'officer',
    )
    const khalith = st.assignments.find((a) => a.bossKey === 'khalith')!
    expect(khalith).toMatchObject({ saved: true, updatedBy: 'officer' })
    expect(khalith.rows).toEqual([
      { label: 'Tank (Broodweaver)', characterIds: [t.bigout.id] },
      { label: 'Ralentit Khalith', characterIds: [t.kaelis.id] },
    ])
    expect(st.characters.map((c) => c.name).sort()).toEqual(['Bigout', 'Kaelis'])
    expect(st.characters.find((c) => c.name === 'Bigout')).toEqual({
      id: t.bigout.id,
      name: 'Bigout',
      surname: 'Lefort',
      class: 'WARRIOR',
      spec: 'prot',
    })
    // An empty list is a choice: no line at all on this boss.
    expect(t.store.setAssignments(t.raid.id, 'chillhowl', [], 'officer').assignments[0]).toMatchObject({ saved: true, rows: [] })
    const reset = t.store.setAssignments(t.raid.id, 'khalith', null, 'officer')
    expect(reset.assignments.find((a) => a.bossKey === 'khalith')).toMatchObject({ saved: false })
    expect(reset.assignments.find((a) => a.bossKey === 'khalith')!.rows[0]).toEqual({ label: 'Tank (Broodweaver)', characterIds: [] })
    expect(t.repo.listAudit({ raidId: t.raid.id }).map((e) => e.action)).toEqual(
      expect.arrayContaining(['strat.assign', 'strat.reset']),
    )
  })

  it('refuses unknown bosses and players, lines without a label and too many lines', () => {
    const t = setup()
    expect(() => t.store.setAssignments(t.raid.id, 'onyxia', [], 'officer')).toThrow(/Boss inconnu/)
    expect(() => t.store.setAssignments(t.raid.id, 'khalith', [{ label: 'Slow', characterIds: [999] }], 'officer')).toThrow(
      /inconnu/,
    )
    expect(() => t.store.setAssignments(t.raid.id, 'khalith', [{ label: ' ', characterIds: [t.kaelis.id] }], 'officer')).toThrow(
      /intitulé/,
    )
    expect(() =>
      t.store.setAssignments(t.raid.id, 'khalith', [{ label: 'x'.repeat(81), characterIds: [] }], 'officer'),
    ).toThrow(/trop long/)
    const many = Array.from({ length: 21 }, (_, i) => ({ label: `Ligne ${i}`, characterIds: [] }))
    expect(() => t.store.setAssignments(t.raid.id, 'khalith', many, 'officer')).toThrow(/20 lignes/)
    expect(() => t.store.setAssignments(999, 'khalith', [], 'officer')).toThrow(/introuvable/)
  })

  it('drops a deleted character from the lines, and the lines go with their raid', () => {
    const t = setup()
    t.store.setAssignments(t.raid.id, 'amethrax', [{ label: 'Tank rond', characterIds: [t.bigout.id, t.alicia.id] }], 'officer')
    t.repo.deleteCharacter(t.alicia.id)
    const st = t.store.raidStrat(t.raid.id)
    expect(st.assignments.find((a) => a.bossKey === 'amethrax')!.rows).toEqual([{ label: 'Tank rond', characterIds: [t.bigout.id] }])
    expect(st.characters.map((c) => c.id)).toEqual([t.bigout.id])
    t.repo.deleteRaid(t.raid.id)
    expect(t.repo.db.prepare('SELECT COUNT(*) AS n FROM raid_assignments').get()).toEqual({ n: 0 })
  })

  it('carries the lines over to the next raids of the instance, boss by boss', () => {
    const t = setup()
    const MID = '2026-12-12T19:00:00.000Z'
    t.store.setAssignments(t.raid.id, 'khalith', [{ label: 'Ralentit Khalith', characterIds: [t.kaelis.id, t.alicia.id] }], 'officer')
    t.store.setAssignments(t.raid.id, 'amethrax', [{ label: 'Tank rond', characterIds: [t.bigout.id] }], 'officer')
    const mid = t.repo.createRaid({ title: 'Profondeurs du samedi', instance: 'bd', startsAt: MID })
    t.store.setAssignments(mid.id, 'amethrax', [{ label: 'Tank rond', characterIds: [t.kaelis.id] }], 'officer')
    const next = t.repo.createRaid({ title: 'Profondeurs semaine 2', instance: 'bd', startsAt: WEEK_2 })
    t.repo.upsertSignup({ raidId: next.id, characterId: t.kaelis.id, status: 'confirmed', source: 'web', force: true })

    const st = t.store.raidStrat(next.id)
    const boss = (strat: typeof st, key: string) => strat.assignments.find((a) => a.bossKey === key)!
    // Each boss takes the latest earlier raid that saved lines for it.
    expect(boss(st, 'amethrax')).toEqual({
      bossKey: 'amethrax',
      rows: [{ label: 'Tank rond', characterIds: [t.kaelis.id] }],
      saved: false,
      from: { raidId: mid.id, title: 'Profondeurs du samedi', startsAt: MID },
      updatedAt: null,
      updatedBy: null,
    })
    // Players not signed up here stay on the lines: the tab says they are not signed up.
    expect(boss(st, 'khalith')).toMatchObject({
      saved: false,
      rows: [{ label: 'Ralentit Khalith', characterIds: [t.kaelis.id, t.alicia.id] }],
      from: { raidId: t.raid.id },
    })
    expect(st.characters.map((c) => c.name).sort()).toEqual(['Alicia', 'Kaelis'])
    // Bosses nobody filled keep the default lines.
    expect(boss(st, 'chillhowl')).toMatchObject({
      saved: false,
      from: null,
      rows: defaultTasks('bd', 'chillhowl').map((task) => ({ label: task.label, characterIds: [] })),
    })

    // Lines saved on the new raid leave the earlier one alone; a reset brings its lines back.
    const own = t.store.setAssignments(next.id, 'khalith', [{ label: 'Ralentit Khalith', characterIds: [t.kaelis.id] }], 'officer')
    expect(boss(own, 'khalith')).toMatchObject({ saved: true, from: { raidId: t.raid.id }, updatedBy: 'officer' })
    expect(boss(t.store.raidStrat(t.raid.id), 'khalith').rows[0]!.characterIds).toEqual([t.kaelis.id, t.alicia.id])
    const reset = t.store.setAssignments(next.id, 'khalith', null, 'officer')
    expect(boss(reset, 'khalith')).toMatchObject({ saved: false, from: { raidId: t.raid.id } })
    expect(boss(reset, 'khalith').rows[0]!.characterIds).toEqual([t.kaelis.id, t.alicia.id])

    // Nothing comes from a later raid, a raid at the same hour or another instance.
    expect(t.store.raidStrat(t.raid.id).assignments.every((a) => a.from === null)).toBe(true)
    const sameHour = t.repo.createRaid({ title: 'Profondeurs groupe 2', instance: 'bd', startsAt: WEEK_1 })
    expect(t.store.raidStrat(sameHour.id).assignments.every((a) => a.from === null && !a.saved)).toBe(true)
    const hyjal = t.repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: WEEK_2 })
    expect(t.store.raidStrat(hyjal.id).assignments.every((a) => a.from === null)).toBe(true)
    // A deleted raid leaves nothing behind.
    t.repo.deleteRaid(mid.id)
    expect(boss(t.store.raidStrat(next.id), 'amethrax')).toMatchObject({
      from: { raidId: t.raid.id },
      rows: [{ label: 'Tank rond', characterIds: [t.bigout.id] }],
    })
  })

  it('keeps notes rewritten by officers, and goes back to the default', () => {
    const t = setup()
    const note = t.store.setNote('bd', 'khalith', '- Kaelis ralentit Khalith\r\n  - relais : Bigout   \n\n', 'officer')
    expect(note).toMatchObject({ section: 'khalith', custom: true, updatedBy: 'officer', text: '- Kaelis ralentit Khalith\n  - relais : Bigout' })
    expect(note.defaultText).toBe(defaultNotes('bd', 'khalith'))
    // Every raid of the instance shows it.
    const other = t.repo.createRaid({ title: 'Profondeurs reroll', instance: 'bd', startsAt: WEEK_2 })
    expect(t.store.raidStrat(other.id).notes.find((n) => n.section === 'khalith')).toMatchObject({ custom: true })

    expect(t.store.setNote('bd', 'khalith', null, 'officer')).toMatchObject({ custom: false, text: defaultNotes('bd', 'khalith') })
    expect(t.store.setNote('bd', 'general', '  ', 'officer')).toMatchObject({ custom: false })
    // Saving the default text as it is keeps following the site's default.
    expect(t.store.setNote('bd', 'amethrax', `${defaultNotes('bd', 'amethrax')}\n`, 'officer')).toMatchObject({ custom: false })
    expect(t.repo.db.prepare('SELECT COUNT(*) AS n FROM strat_notes').get()).toEqual({ n: 0 })
    // A boss without default notes can get some.
    expect(t.store.setNote('ony', 'onyxia', 'À voir en semaine 2', 'officer')).toMatchObject({
      custom: true,
      defaultText: '',
    })

    expect(() => t.store.setNote('bd', 'onyxia', 'x', 'officer')).toThrow(/Section inconnue/)
    expect(() => t.store.setNote('nope', 'general', 'x', 'officer')).toThrow(/Pas de stratégie/)
    expect(() => t.store.setNote('bd', 'general', 'x'.repeat(4001), 'officer')).toThrow(/trop long/)
  })
})

describe('notes text', () => {
  it('reads points and sub-points', () => {
    expect(noteLines('- Priorité :\n  - Feu\n\t- Vent\n• Eau\n* Terre\n\n  - orphelin ?')).toEqual([
      { text: 'Priorité :', depth: 0 },
      { text: 'Feu', depth: 1 },
      { text: 'Vent', depth: 1 },
      { text: 'Eau', depth: 0 },
      { text: 'Terre', depth: 0 },
      { text: 'orphelin ?', depth: 1 },
    ])
    expect(noteLines('  - premier point indenté\nsans tiret')).toEqual([
      { text: 'premier point indenté', depth: 0 },
      { text: 'sans tiret', depth: 0 },
    ])
    expect(noteLines('-\n  \n')).toEqual([])
  })

  it('cleans what officers type without losing the indentation', () => {
    expect(cleanNoteText('\n\n- a  \r\n  - b\t\r\n\n')).toBe('- a\n  - b')
  })

  it('has default notes in the editor’s format for every boss it knows', () => {
    for (const [instance, bosses] of [
      ['bd', RAIDS.bd!.bosses],
      ['hs', RAIDS.hs!.bosses],
    ] as const) {
      for (const boss of bosses) {
        const lines = noteLines(defaultNotes(instance, boss.key))
        expect(lines.length, boss.key).toBeGreaterThan(3)
        expect(cleanNoteText(defaultNotes(instance, boss.key))).toBe(defaultNotes(instance, boss.key))
      }
    }
  })

  it('keeps every default within what officers may save', () => {
    for (const [instance, info] of Object.entries(STRATS)) {
      const keys = RAIDS[instance]!.bosses.map((b) => b.key)
      expect(info.general.length, instance).toBeLessThanOrEqual(STRAT_LIMITS.notes)
      for (const [key, boss] of Object.entries(info.bosses)) {
        expect(keys, `${instance} ${key}`).toContain(key)
        expect(boss.notes.length, key).toBeLessThanOrEqual(STRAT_LIMITS.notes)
        expect(boss.tasks.length, key).toBeLessThanOrEqual(STRAT_LIMITS.rows)
        for (const task of boss.tasks) expect(task.label.length, task.label).toBeLessThanOrEqual(STRAT_LIMITS.label)
        expect(new Set(boss.tasks.map((task) => task.label)).size, key).toBe(boss.tasks.length)
      }
    }
  })
})

describe('strategy routes', () => {
  function app() {
    const t = setup()
    const bus = createBus()
    const events: LiveEvent[] = []
    bus.on((e) => events.push(e))
    const config = { ...loadConfig({}), officerPassword: OFFICER, memberCode: null }
    const auth = createAuth({ secret: 's3cret', officerPassword: OFFICER, memberCode: null })
    const server = createApp({ config, repo: t.repo, bus, auth, discord: null, gear: null })
    const call = async (method: string, path: string, body?: unknown, cookie?: string) => {
      const res = await server.request(`/api${path}`, {
        method,
        headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      const text = await res.text()
      return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') }
    }
    const login = async () => (await call('POST', '/login', { password: OFFICER })).setCookie?.split(';')[0] ?? ''
    return { ...t, call, login, events }
  }

  it('let everyone read and only officers write', async () => {
    const t = app()
    const r = t.raid.id
    const read = await t.call('GET', `/raids/${r}/strat`)
    expect(read.status).toBe(200)
    expect(read.body.notes[0].section).toBe('general')
    const refused = [
      await t.call('PUT', `/raids/${r}/strat/khalith`, { rows: [] }),
      await t.call('PUT', '/strat/bd/khalith', { text: 'x' }),
    ]
    expect(refused.map((res) => res.status)).toEqual([403, 403])
    expect((await t.call('GET', '/raids/999/strat')).status).toBe(404)
    expect(t.events).toEqual([])
  })

  it('save lines and notes, and tell open pages', async () => {
    const t = app()
    const officer = await t.login()
    const r = t.raid.id
    const saved = await t.call('PUT', `/raids/${r}/strat/khalith`, { rows: [{ label: 'Ralentit Khalith', characterIds: [t.kaelis.id] }] }, officer)
    expect(saved.status).toBe(200)
    expect(saved.body.assignments.find((a: { bossKey: string }) => a.bossKey === 'khalith').rows).toEqual([
      { label: 'Ralentit Khalith', characterIds: [t.kaelis.id] },
    ])
    expect(t.events).toEqual([{ type: 'strat', raidId: r }])

    const note = await t.call('PUT', '/strat/bd/khalith', { text: 'Kaelis ralentit Khalith' }, officer)
    expect(note.status).toBe(200)
    expect(note.body).toMatchObject({ custom: true, text: 'Kaelis ralentit Khalith' })
    expect(t.events.at(-1)).toEqual({ type: 'strat-notes', instance: 'bd' })

    // The next raid of the instance starts from these lines.
    const next = t.repo.createRaid({ title: 'Semaine 2', instance: 'bd', startsAt: WEEK_2 })
    const later = await t.call('GET', `/raids/${next.id}/strat`)
    expect(later.body.assignments.find((a: { bossKey: string }) => a.bossKey === 'khalith')).toMatchObject({
      saved: false,
      from: { raidId: r },
      rows: [{ label: 'Ralentit Khalith', characterIds: [t.kaelis.id] }],
    })

    const bad = [
      await t.call('PUT', `/raids/${r}/strat/onyxia`, { rows: [] }, officer),
      await t.call('PUT', `/raids/${r}/strat/khalith`, { rows: [{ label: 'x', characterIds: ['a'] }] }, officer),
      await t.call('PUT', `/raids/${r}/strat/khalith`, {}, officer),
      await t.call('PUT', '/strat/bd/onyxia', { text: 'x' }, officer),
      await t.call('PUT', '/strat/other/general', { text: 'x' }, officer),
    ]
    expect(bad.map((res) => res.status)).toEqual([404, 400, 400, 404, 404])
  })
})
