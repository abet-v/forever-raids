// The loot API: officers import and correct, members read (behind the guild code when set).

import { describe, expect, it } from 'vitest'
import { createApp, parseItemRef } from '../../src/server/app.ts'
import { createAuth } from '../../src/server/auth.ts'
import { loadConfig } from '../../src/server/config.ts'
import { createBus } from '../../src/server/events.ts'
import { encodeLootCode } from '../../src/server/loot/code.ts'
import type { LiveEvent } from '../../src/shared/types.ts'
import { RAID_START, sampleSession, SESSION_ID } from './fixtures/loot.ts'
import { testRepo } from './fixtures/gear/helpers.ts'

const OFFICER = 'officer-pass'
const CODE = encodeLootCode(sampleSession())

function setup(opts: { memberCode?: string | null } = {}) {
  const repo = testRepo()
  const bus = createBus()
  const events: LiveEvent[] = []
  bus.on((e) => events.push(e))
  const config = { ...loadConfig({}), officerPassword: OFFICER, memberCode: opts.memberCode ?? null }
  const auth = createAuth({ secret: 's3cret', officerPassword: OFFICER, memberCode: config.memberCode })
  const app = createApp({ config, repo, bus, auth, discord: null, gear: null })
  const call = async (method: string, path: string, body?: unknown, cookie?: string) => {
    const res = await app.request(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') }
  }
  const login = async (password: string) => (await call('POST', '/login', { password })).setCookie?.split(';')[0] ?? ''
  const raid = repo.createRaid({ title: 'Cœur du Magma', instance: 'mc', startsAt: RAID_START })
  const sarou = repo.createCharacter({ name: 'Sarouelman', surname: 'Lebabos', class: 'SHAMAN', spec: 'rsham' })
  const alicia = repo.createCharacter({ name: 'Alicia', surname: 'Brisecorne', class: 'PRIEST', spec: 'disc' })
  for (const c of [sarou, alicia]) repo.upsertSignup({ raidId: raid.id, characterId: c.id, status: 'confirmed', source: 'web', force: true })
  return { repo, call, login, events, raid, sarou, alicia }
}

describe('loot routes', () => {
  it('keep imports and corrections for officers', async () => {
    const t = setup()
    const r = t.raid.id
    const refused = [
      await t.call('POST', `/raids/${r}/loot/preview`, { code: CODE }),
      await t.call('POST', `/raids/${r}/loot/import`, { code: CODE }),
      await t.call('DELETE', `/raids/${r}/loot/imports/${SESSION_ID}`),
      await t.call('POST', `/raids/${r}/loot`, { item: 19019, characterId: t.sarou.id, kind: 'ms' }),
      await t.call('PATCH', '/loot/1', { kind: 'os' }),
      await t.call('DELETE', '/loot/1'),
    ]
    expect(refused.map((res) => res.status)).toEqual([403, 403, 403, 403, 403, 403])
    expect(t.repo.db.prepare('SELECT count(*) AS n FROM loot_imports').get()).toEqual({ n: 0 })
    // Reading is for everyone in the guild.
    expect((await t.call('GET', `/raids/${r}/loot`)).body).toEqual({ raidId: r, awards: [], reserves: [], imports: [] })
    expect((await t.call('GET', `/characters/${t.sarou.id}/loot`)).body).toEqual([])
    expect((await t.call('GET', '/loot')).body).toEqual({ awards: [], raids: [], characters: [] })
  })

  it('sit behind the guild code when there is one', async () => {
    const t = setup({ memberCode: 'code-guilde' })
    expect((await t.call('GET', '/loot')).status).toBe(401)
    expect((await t.call('GET', `/raids/${t.raid.id}/loot`)).status).toBe(401)
    const member = await t.login('code-guilde')
    expect((await t.call('GET', '/loot', undefined, member)).status).toBe(200)
    expect((await t.call('POST', `/raids/${t.raid.id}/loot/preview`, { code: CODE }, member)).status).toBe(403)
  })

  it('preview a code, then import it and tell open pages', async () => {
    const t = setup()
    const officer = await t.login(OFFICER)
    const r = t.raid.id
    const bad = await t.call('POST', `/raids/${r}/loot/preview`, { code: '!FR1!abcd' }, officer)
    expect(bad.status).toBe(400)
    expect(bad.body.message).toMatch(/celui du stuff/)
    expect((await t.call('POST', `/raids/${r}/loot/preview`, { code: '' }, officer)).status).toBe(400)
    expect((await t.call('POST', '/raids/999/loot/preview', { code: CODE }, officer)).status).toBe(404)

    const preview = await t.call('POST', `/raids/${r}/loot/preview`, { code: CODE }, officer)
    expect(preview.status).toBe(200)
    expect(preview.body.awards).toHaveLength(2)
    expect(preview.body.attendance).toEqual({ seen: 2, toMark: 2, notSignedUp: ['Sokushi Seigen'] })
    expect((await t.call('GET', `/raids/${r}/loot`)).body.awards).toEqual([])
    expect(t.events).toEqual([])

    const imported = await t.call('POST', `/raids/${r}/loot/import`, { code: CODE, markAttendance: false }, officer)
    expect(imported.status).toBe(200)
    expect(imported.body).toMatchObject({ awards: 2, attendanceMarked: 0, bossesMarked: 2, replaced: false })
    expect(imported.body.loot.awards.map((a: { playerName: string }) => a.playerName)).toEqual(['Sarouelman Lebabos', 'Alicia Brisecorne'])
    expect(t.events).toEqual([
      { type: 'loot', raidId: r },
      { type: 'raid', raidId: r },
    ])
    expect(t.repo.listSignups(r).map((su) => su.attended)).toEqual([null, null])

    // Both boxes are ticked unless the officer unticks them.
    const again = await t.call('POST', `/raids/${r}/loot/import`, { code: CODE }, officer)
    expect(again.body).toMatchObject({ replaced: true, attendanceMarked: 2, bossesMarked: 0 })
    expect(t.repo.listAudit({ raidId: r }).filter((e) => e.action === 'loot.import').map((e) => e.actor)).toEqual(['officer', 'officer'])

    const loot = await t.call('GET', `/characters/${t.alicia.id}/loot`)
    expect(loot.body.map((a: { itemId: number; raid: { id: number } }) => [a.itemId, a.raid.id])).toEqual([[16800, r]])
    const all = await t.call('GET', '/loot')
    expect(all.body.awards).toHaveLength(2)
    expect(all.body.raids[0].attended.sort()).toEqual([t.sarou.id, t.alicia.id].sort())

    expect((await t.call('DELETE', `/raids/${r}/loot/imports/pas-un-id!`, undefined, officer)).status).toBe(404)
    const removed = await t.call('DELETE', `/raids/${r}/loot/imports/${SESSION_ID}`, undefined, officer)
    expect(removed.status).toBe(200)
    expect(removed.body).toMatchObject({ awards: [], imports: [] })
  })

  it('let officers add, correct and remove an award', async () => {
    const t = setup()
    const officer = await t.login(OFFICER)
    const r = t.raid.id
    const bad = await t.call('POST', `/raids/${r}/loot`, { item: 'une épée', characterId: t.sarou.id, kind: 'ms' }, officer)
    expect(bad.status).toBe(400)
    expect(bad.body.message).toBe('Donne le numéro de l’objet ou son lien Wowhead (…/item=12345).')
    expect((await t.call('POST', `/raids/${r}/loot`, { item: 17078, kind: 'ms' }, officer)).body.message).toMatch(/Choisis le gagnant/)
    expect((await t.call('POST', `/raids/${r}/loot`, { item: 17078, characterId: t.sarou.id, kind: 'need' }, officer)).status).toBe(400)

    const added = await t.call(
      'POST',
      `/raids/${r}/loot`,
      { item: 'https://www.wowhead.com/classic/fr/item=17078/sabre', playerName: 'Alicia', kind: 'ms', roll: 77, bossKey: 'garr' },
      officer,
    )
    expect(added.status).toBe(201)
    expect(added.body).toMatchObject({ itemId: 17078, character: { id: t.alicia.id }, kind: 'ms', roll: 77, bossName: 'Garr', source: 'manual' })
    expect(t.events).toEqual([{ type: 'loot', raidId: r }])

    const id = added.body.id as number
    expect((await t.call('PATCH', `/loot/${id}`, {}, officer)).body.message).toBe('Rien à modifier')
    const edited = await t.call('PATCH', `/loot/${id}`, { characterId: t.sarou.id, kind: 'os', note: 'échangé' }, officer)
    expect(edited.status).toBe(200)
    expect(edited.body).toMatchObject({ playerName: 'Sarouelman Lebabos', kind: 'os', note: 'échangé', edited: true })
    expect((await t.call('PATCH', '/loot/999', { kind: 'os' }, officer)).status).toBe(404)

    expect((await t.call('DELETE', `/loot/${id}`, undefined, officer)).body).toEqual({ ok: true })
    expect((await t.call('DELETE', `/loot/${id}`, undefined, officer)).status).toBe(404)
    expect((await t.call('GET', `/raids/${r}/loot`)).body.awards).toEqual([])
    expect(t.events.filter((e) => e.type === 'loot')).toHaveLength(3)
  })

  it('answer 404 for an unknown raid or character', async () => {
    const t = setup()
    expect((await t.call('GET', '/raids/999/loot')).status).toBe(404)
    expect((await t.call('GET', '/characters/999/loot')).status).toBe(404)
  })
})

describe('parseItemRef', () => {
  it('reads an item id, a Wowhead link or a game item string', () => {
    expect(parseItemRef(18205)).toBe(18205)
    expect(parseItemRef(' 18205 ')).toBe(18205)
    expect(parseItemRef('https://www.wowhead.com/classic/fr/item=18205/collier-deskhandar')).toBe(18205)
    expect(parseItemRef('https://fr.wowhead.com/item/18205')).toBe(18205)
    expect(parseItemRef('|cffa335ee|Hitem:18205::::::::60:::::|h[Collier]|h|r')).toBe(18205)
  })

  it('refuses anything else', () => {
    expect(() => parseItemRef('Collier d’Eskhandar')).toThrow(/numéro de l’objet/)
    expect(() => parseItemRef('0')).toThrow(/numéro de l’objet/)
    expect(() => parseItemRef('item=99999999')).toThrow(/numéro de l’objet/)
  })
})
