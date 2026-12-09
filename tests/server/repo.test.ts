import { describe, expect, it } from 'vitest'
import { openDb } from '../../src/server/db.ts'
import { Repo } from '../../src/server/repo.ts'

function setup() {
  const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const raid = repo.createRaid({ title: 'MC du mardi', instance: 'mc', startsAt: new Date(Date.now() + 86400000).toISOString() })
  return { repo, raid }
}

describe('repo', () => {
  it('creates characters and sign-ups', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'sarouelMAN', surname: 'lebabos', class: 'SHAMAN', spec: 'enh' })
    expect(a.name).toBe('Sarouelman')
    expect(a.surname).toBe('Lebabos')
    expect(repo.findCharacterByName('Sarouelman')?.id).toBe(a.id)
    const r1 = repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'confirmed', source: 'web' })
    expect(r1.created).toBe(true)
    const r2 = repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'tentative', comment: 'peut-être', source: 'web' })
    expect(r2.created).toBe(false)
    expect(r2.signup.status).toBe('tentative')
    const list = repo.listRaids({ scope: 'upcoming' })
    expect(list[0]?.counts.tentative).toBe(1)
    expect(() => repo.createCharacter({ name: 'Sarouelman', surname: 'Lebabos', class: 'MAGE', spec: 'fire' })).toThrow()
    expect(() => repo.createCharacter({ name: 'Bob', class: 'MAGE', spec: 'enh' })).toThrow()
  })

  it('keeps one character per Discord user and raid', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire', discordUserId: '1' })
    const b = repo.createCharacter({ name: 'Beta', class: 'PRIEST', spec: 'disc', discordUserId: '1' })
    repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'confirmed', source: 'discord' })
    const res = repo.upsertSignup({ raidId: raid.id, characterId: b.id, status: 'confirmed', source: 'discord' })
    expect(res.replaced.map((s) => s.characterId)).toEqual([a.id])
    expect(repo.listSignups(raid.id).map((s) => s.characterId)).toEqual([b.id])
  })

  it('validates groups and closes raids', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire' })
    const b = repo.createCharacter({ name: 'Beta', class: 'PRIEST', spec: 'disc' })
    const sa = repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'confirmed', source: 'web' }).signup
    const sb = repo.upsertSignup({ raidId: raid.id, characterId: b.id, status: 'confirmed', source: 'web' }).signup
    repo.setGroups(raid.id, [
      { signupId: sa.id, groupNo: 1, groupPos: 0 },
      { signupId: sb.id, groupNo: 1, groupPos: 1 },
    ])
    expect(() => repo.setGroups(raid.id, [{ signupId: sb.id, groupNo: 1, groupPos: 0 }])).toThrow()
    expect(() => repo.setGroups(raid.id, [{ signupId: sb.id, groupNo: 9, groupPos: 0 }])).toThrow()
    repo.updateSignup(sb.id, { status: 'absent' })
    expect(repo.getSignup(sb.id)?.groupNo).toBeNull()
    const closed = repo.closeRaid(raid.id, { attendance: [{ signupId: sa.id, attended: true }, { signupId: sb.id, attended: false }], report: 'GG' })
    expect(closed.status).toBe('done')
    const detail = repo.getCharacterDetail(a.id)!
    expect(detail.attendance.attended).toBe(1)
    expect(detail.attendance.rate).toBe(1)
    expect(repo.getCharacterDetail(b.id)!.attendance.rate).toBe(0)
    expect(() => repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'absent', source: 'web' })).toThrow()
    expect(repo.listRaids({ scope: 'past' })).toHaveLength(1)
  })

  it('stores settings', () => {
    const { repo } = setup()
    expect(repo.getSettings().guildName).toBe('Test')
    repo.updateSettings({ guildName: 'Les Vaillants', reminderMinutes: 30, discordEvents: true })
    expect(repo.getSettings()).toMatchObject({ guildName: 'Les Vaillants', reminderMinutes: 30, discordEvents: true })
  })
})
