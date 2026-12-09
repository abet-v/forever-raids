// Regression tests for the issues found by the cross-cutting review (2026-11-29).

import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createAuth, loginKey } from '../../src/server/auth.ts'
import { loadConfig } from '../../src/server/config.ts'
import { openDb } from '../../src/server/db.ts'
import { createBus } from '../../src/server/events.ts'
import { Repo } from '../../src/server/repo.ts'

const OFFICER = 'officer-pass'

function setup(opts: { memberCode?: string | null; officerPassword?: string | null; secret?: string; repo?: Repo } = {}) {
  const repo = opts.repo ?? new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const config = { ...loadConfig({}), officerPassword: opts.officerPassword ?? OFFICER, memberCode: opts.memberCode ?? null }
  const auth = createAuth({ secret: opts.secret ?? 's3cret', officerPassword: config.officerPassword, memberCode: config.memberCode })
  const app = createApp({ config, repo, bus: createBus(), auth, discord: null, gear: null })
  const call = async (method: string, path: string, body?: unknown, cookie?: string) => {
    const res = await app.request(`/api${path}`, {
      method,
      headers: { 'Content-Type': 'application/json', ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const text = await res.text()
    return { status: res.status, body: text ? JSON.parse(text) : null, setCookie: res.headers.get('set-cookie') }
  }
  const login = async (password: string) => {
    const res = await call('POST', '/login', { password })
    return res.setCookie?.split(';')[0] ?? ''
  }
  return { repo, call, login }
}

const soon = () => new Date(Date.now() + 86_400_000).toISOString()

describe('absence reasons stay with officers', () => {
  it('are hidden from every member-visible response', async () => {
    const { repo, call, login } = setup()
    const raid = repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: soon() })
    const signed = await call('POST', `/raids/${raid.id}/signups`, {
      character: { name: 'Alicia', class: 'PRIEST', spec: 'disc' },
      status: 'absent',
      comment: 'rendez-vous médical',
    })
    expect(signed.status).toBe(201)
    expect(signed.body.signup.comment).toBeNull()
    const id = signed.body.signup.id
    // Empty patch: refused, no longer a way to read the row.
    expect((await call('PATCH', `/signups/${id}`, {})).status).toBe(400)
    expect((await call('PATCH', `/signups/${id}`, { actingAs: 'Nosy' })).status).toBe(400)
    expect((await call('GET', `/raids/${raid.id}`)).body.signups[0].comment).toBeNull()
    // Officers still see it.
    const officer = await login(OFFICER)
    expect((await call('GET', `/raids/${raid.id}`, undefined, officer)).body.signups[0].comment).toBe('rendez-vous médical')
  })

  it('are dropped when the player comes back', async () => {
    const { repo } = setup()
    const raid = repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: soon() })
    const ch = repo.createCharacter({ name: 'Alicia', class: 'PRIEST', spec: 'disc' })
    repo.upsertSignup({ raidId: raid.id, characterId: ch.id, status: 'absent', comment: 'chimio mardi', source: 'web' })
    const back = repo.upsertSignup({ raidId: raid.id, characterId: ch.id, status: 'confirmed', source: 'discord' })
    expect(back.signup.comment).toBeNull()
    repo.upsertSignup({ raidId: raid.id, characterId: ch.id, status: 'absent', comment: 'malade', source: 'web' })
    const late = repo.updateSignup(back.signup.id, { status: 'late' }, 'officer', { force: true })
    expect(late.comment).toBeNull()
  })
})

describe('sessions', () => {
  it('end when the credential that granted them changes', async () => {
    const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
    const first = setup({ repo, memberCode: 'code-1', officerPassword: 'pw-1' })
    const officer = await first.login('pw-1')
    const member = await first.login('code-1')
    expect((await first.call('GET', '/settings', undefined, officer)).status).toBe(200)
    // Same secret and database, rotated credentials.
    const second = setup({ repo, memberCode: 'code-2', officerPassword: 'pw-2' })
    expect((await second.call('GET', '/settings', undefined, officer)).status).toBe(401)
    expect((await second.call('GET', '/raids', undefined, member)).status).toBe(401)
    // Officer password removed: officer cookies grant nothing.
    const third = setup({ repo, officerPassword: null })
    expect((await third.call('GET', '/config', undefined, officer)).body.role).toBeNull()
  })

  it('leaving officer mode keeps the member access behind a guild code', async () => {
    const { call, login } = setup({ memberCode: 'code' })
    const officer = await login(OFFICER)
    const out = await call('POST', '/logout', undefined, officer)
    const member = out.setCookie?.split(';')[0] ?? ''
    expect(member).toMatch(/^fr_session=.+/)
    expect((await call('GET', '/config', undefined, member)).body.role).toBe('member')
  })

  it('rate-limits IPv6 clients per /64', () => {
    expect(loginKey('2a01:e0a:1f2:3d40:1234:5678:9abc:def0')).toBe(loginKey('2a01:e0a:1f2:3d40::1'))
    expect(loginKey('1.2.3.4')).toBe('1.2.3.4')
  })
})

describe('Discord ids', () => {
  it('are only shown to officers', async () => {
    const { repo, call, login } = setup()
    const ch = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire', discordUserId: '111111111111111111' })
    expect((await call('GET', '/characters')).body[0].discordUserId).toBe('linked')
    expect((await call('GET', `/characters/${ch.id}`)).body.discordUserId).toBe('linked')
    expect((await call('GET', '/characters/search?q=al')).body[0].discordUserId).toBe('linked')
    const officer = await login(OFFICER)
    expect((await call('GET', '/characters', undefined, officer)).body[0].discordUserId).toBe('111111111111111111')
    expect((await call('GET', '/config')).body.discord.inviteUrl).toBeNull()
  })
})

describe('sign-up rules', () => {
  it('close 12 hours after the start, except for officers', () => {
    const { repo } = setup()
    const raid = repo.createRaid({ title: 'Ony', instance: 'ony', startsAt: new Date(Date.now() - 13 * 3_600_000).toISOString() })
    const ch = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire' })
    expect(() => repo.upsertSignup({ raidId: raid.id, characterId: ch.id, status: 'confirmed', source: 'web' })).toThrow(/passé/)
    expect(repo.upsertSignup({ raidId: raid.id, characterId: ch.id, status: 'confirmed', source: 'officer', force: true }).created).toBe(true)
  })

  it('keep a returning player’s spec when they retype their name', async () => {
    const { repo, call } = setup()
    const raid = repo.createRaid({ title: 'Ony', instance: 'ony', startsAt: soon() })
    const taylor = repo.createCharacter({ name: 'Taylor', surname: 'Cyrus', class: 'PALADIN', spec: 'pprot' })
    repo.upsertSignup({ raidId: raid.id, characterId: taylor.id, status: 'tentative', source: 'web' })
    // The form presets the class default (Sacré) and sends it inside `character`.
    const res = await call('POST', `/raids/${raid.id}/signups`, {
      character: { name: 'Taylor', surname: 'Cyrus', class: 'PALADIN', spec: 'hpal' },
      status: 'confirmed',
    })
    expect(res.body.signup.spec).toBe('pprot')
  })

  it('complete a surname-less character instead of duplicating it', async () => {
    const { repo, call } = setup()
    const raid = repo.createRaid({ title: 'Ony', instance: 'ony', startsAt: soon() })
    const esteban = repo.createCharacter({ name: 'Esteban', class: 'WARRIOR', spec: 'prot' })
    const res = await call('POST', `/raids/${raid.id}/signups`, {
      character: { name: 'Esteban', surname: 'Delsol', class: 'WARRIOR', spec: 'prot' },
      status: 'confirmed',
    })
    expect(res.body.signup.characterId).toBe(esteban.id)
    expect(repo.getCharacter(esteban.id)?.surname).toBe('Delsol')
    expect(repo.listCharacters()).toHaveLength(1)
  })

  it('archiving a character removes it from upcoming raids only', () => {
    const { repo } = setup()
    const next = repo.createRaid({ title: 'Ony', instance: 'ony', startsAt: soon() })
    const past = repo.createRaid({ title: 'Old', instance: 'ony', startsAt: new Date(Date.now() - 3 * 86_400_000).toISOString() })
    const ch = repo.createCharacter({ name: 'Iota', class: 'PRIEST', spec: 'disc' })
    repo.upsertSignup({ raidId: next.id, characterId: ch.id, status: 'confirmed', source: 'web' })
    repo.upsertSignup({ raidId: past.id, characterId: ch.id, status: 'confirmed', source: 'officer', force: true })
    repo.updateCharacter(ch.id, { archived: true }, 'officer')
    expect(repo.listSignups(next.id)).toHaveLength(0)
    expect(repo.listSignups(past.id)).toHaveLength(1)
  })

  it('moves every sign-up to the new class after a class fix', () => {
    const { repo } = setup()
    const past = repo.createRaid({ title: 'Old', instance: 'ony', startsAt: new Date(Date.now() - 3 * 86_400_000).toISOString() })
    const ch = repo.createCharacter({ name: 'Kappa', class: 'MAGE', spec: 'fire' })
    const su = repo.upsertSignup({ raidId: past.id, characterId: ch.id, status: 'confirmed', source: 'officer', force: true }).signup
    repo.closeRaid(past.id, { attendance: [{ signupId: su.id, attended: true }] }, 'officer')
    repo.updateCharacter(ch.id, { class: 'WARLOCK', spec: 'destro' }, 'officer')
    expect(repo.getSignup(su.id)?.spec).toBe('destro')
    expect(repo.updateSignup(su.id, { attended: false }, 'officer', { force: true }).attended).toBe(false)
  })

  it('finds surnames starting with an accented capital', () => {
    const { repo } = setup()
    repo.createCharacter({ name: 'Alpha', surname: 'Écarlate', class: 'MAGE', spec: 'fire' })
    expect(repo.searchCharacters('écarl').map((c) => c.name)).toEqual(['Alpha'])
    expect(repo.searchCharacters('Écarl').map((c) => c.name)).toEqual(['Alpha'])
  })
})
