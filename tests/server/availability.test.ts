// Availability for the raid weeks and usual raid preferences: storage, the players who have not
// answered, the journal, and the routes.

import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createAuth } from '../../src/server/auth.ts'
import { AvailabilityStore } from '../../src/server/availability/store.ts'
import { loadConfig } from '../../src/server/config.ts'
import { NotFoundError, ValidationError } from '../../src/server/errors.ts'
import { createBus } from '../../src/server/events.ts'
import { addWeeks, emptySlots, raidWeekOf, type SlotAnswer } from '../../src/shared/availability.ts'
import type { LiveEvent } from '../../src/shared/types.ts'
import { testRepo } from './fixtures/gear/helpers.ts'

const OFFICER = 'officer-pass'
const PARIS = 'Europe/Paris'
/** Sunday 20 December 2026, 11:00 in Paris: the week of the 16th, next week is the 23rd. */
const SUNDAY = new Date('2026-12-20T10:00:00Z')

function slots(...ticks: [number, SlotAnswer][]): SlotAnswer[] {
  const out = emptySlots()
  for (const [i, answer] of ticks) out[i] = answer
  return out
}

function setup(now = SUNDAY) {
  const repo = testRepo()
  const store = new AvailabilityStore(repo, { timeZone: PARIS, now: () => now })
  const jaina = repo.createCharacter({ name: 'Jaina', surname: 'Portvaillant', class: 'MAGE', spec: 'frost' })
  const uther = repo.createCharacter({ name: 'Uther', surname: 'Lumière', class: 'PALADIN', spec: 'hpal' })
  return { repo, store, jaina, uther }
}

/** A raid `days` from SUNDAY with these sign-ups. */
function raidWith(t: ReturnType<typeof setup>, days: number, signups: { characterId: number; status: 'confirmed' | 'late' | 'absent' }[]) {
  const raid = t.repo.createRaid({
    title: `Raid ${days}`,
    instance: 'bd',
    startsAt: new Date(SUNDAY.getTime() + days * 86_400_000).toISOString(),
  })
  for (const s of signups)
    t.repo.upsertSignup({ raidId: raid.id, characterId: s.characterId, status: s.status, source: 'officer', force: true })
  return raid
}

describe('availability store', () => {
  it('opens on next week and keeps each player’s answer', () => {
    const t = setup()
    expect(t.store.currentWeek()).toBe('2026-12-16')
    expect(t.store.defaultWeek()).toBe('2026-12-23')

    const saved = t.store.setWeek('2026-12-23', t.jaina.id, { slots: slots([1, 'yes'], [3, 'maybe']), comment: '  après\n21 h  ' }, 'web:Jaina')
    expect(saved).toMatchObject({ week: '2026-12-23', characterId: t.jaina.id, comment: 'après 21 h', updatedBy: 'web:Jaina' })
    expect(saved.slots.slice(0, 4)).toEqual(['no', 'yes', 'no', 'maybe'])
    expect(saved.character.name).toBe('Jaina')

    // Nothing ticked is an answer too: "not available this week".
    t.store.setWeek('2026-12-23', t.uther.id, { slots: emptySlots() }, 'web:Uther')
    const week = t.store.week('2026-12-23')
    expect(week.answers.map((a) => a.character.name)).toEqual(['Jaina', 'Uther'])
    expect(week.answers[1]!.slots.every((s) => s === 'no')).toBe(true)
    // Other weeks are separate.
    expect(t.store.week('2026-12-30').answers).toEqual([])

    expect(t.store.clearWeek('2026-12-23', t.uther.id, 'web:Uther')).toBe(true)
    expect(t.store.clearWeek('2026-12-23', t.uther.id, 'web:Uther')).toBe(false)
    expect(t.store.week('2026-12-23').answers).toHaveLength(1)
  })

  it('takes answers from the current week to twelve weeks ahead', () => {
    const t = setup()
    const answer = { slots: emptySlots() }
    expect(() => t.store.setWeek('2026-12-24', t.jaina.id, answer, 'web')).toThrow(ValidationError)
    expect(() => t.store.setWeek('2026-12-09', t.jaina.id, answer, 'web')).toThrow(/finie/)
    expect(() => t.store.setWeek(addWeeks('2026-12-16', 13), t.jaina.id, answer, 'web')).toThrow(/12 semaines/)
    expect(t.store.setWeek('2026-12-16', t.jaina.id, answer, 'web').week).toBe('2026-12-16')
    expect(t.store.setWeek(addWeeks('2026-12-16', 12), t.jaina.id, answer, 'web').week).toBe('2027-03-10')
    // A past week can still be read.
    expect(t.store.week('2026-12-09').answers).toEqual([])
    expect(() => t.store.week('mercredi')).toThrow(ValidationError)
  })

  it('refuses unknown and archived characters, and hides archived answers', () => {
    const t = setup()
    t.store.setWeek('2026-12-23', t.uther.id, { slots: emptySlots() }, 'web')
    t.repo.updateCharacter(t.uther.id, { archived: true })
    expect(t.store.week('2026-12-23').answers).toEqual([])
    expect(() => t.store.setWeek('2026-12-23', t.uther.id, { slots: emptySlots() }, 'web')).toThrow(/archivé/)
    expect(() => t.store.setWeek('2026-12-23', 999, { slots: emptySlots() }, 'web')).toThrow(NotFoundError)
  })

  it('logs a first answer and changes made by someone else, not a player’s own corrections', () => {
    const t = setup()
    const actions = () => t.repo.listAudit().filter((e) => e.action.startsWith('availability.')).map((e) => [e.actor, e.action, e.details])
    t.store.setWeek('2026-12-23', t.jaina.id, { slots: slots([1, 'yes']) }, 'web:Jaina')
    t.store.setWeek('2026-12-23', t.jaina.id, { slots: slots([1, 'yes'], [3, 'yes']) }, 'web:Jaina')
    t.store.setWeek('2026-12-23', t.jaina.id, { slots: slots([1, 'maybe']) }, 'officer')
    t.store.clearWeek('2026-12-23', t.jaina.id, 'officer')
    expect(actions().reverse()).toEqual([
      ['web:Jaina', 'availability.answer', '2026-12-23'],
      ['officer', 'availability.answer', '2026-12-23'],
      ['officer', 'availability.delete', '2026-12-23'],
    ])
  })

  it('lists the players who raid and have not answered', () => {
    const t = setup()
    const varian = t.repo.createCharacter({ name: 'Varian', surname: 'Wrynn', class: 'WARRIOR', spec: 'prot' })
    const alt = t.repo.createCharacter({ name: 'Jainette', surname: 'Portvaillant', class: 'PRIEST', spec: 'disc' })
    const idle = t.repo.createCharacter({ name: 'Anduin', surname: 'Wrynn', class: 'PRIEST', spec: 'disc' })
    const gone = t.repo.createCharacter({ name: 'Arthas', surname: 'Menethil', class: 'PALADIN', spec: 'ret' })
    // Jaina and her alt share a Discord account.
    t.repo.linkDiscord(t.jaina.id, 'discord-jaina', 'jaina')
    t.repo.linkDiscord(alt.id, 'discord-jaina', 'jaina')
    // One character per player in a raid: Jaina came twice on her main, once on her alt.
    raidWith(t, -12, [{ characterId: alt.id, status: 'confirmed' }])
    raidWith(t, -10, [{ characterId: t.jaina.id, status: 'confirmed' }])
    raidWith(t, -3, [
      { characterId: t.jaina.id, status: 'confirmed' },
      { characterId: t.uther.id, status: 'late' },
      { characterId: idle.id, status: 'absent' },
      { characterId: gone.id, status: 'confirmed' },
    ])
    raidWith(t, 5, [{ characterId: varian.id, status: 'confirmed' }])
    // Too old to count.
    raidWith(t, -40, [{ characterId: idle.id, status: 'confirmed' }])
    t.repo.updateCharacter(gone.id, { archived: true })

    const names = (list: { name: string }[]) => list.map((c) => c.name)
    // One character per Discord account: Jaina, who raided with both, is asked once, for the
    // character she raids with most.
    expect(names(t.store.week('2026-12-23').missing)).toEqual(['Jaina', 'Uther', 'Varian'])
    // Once her alt answered, Jaina is no longer asked for her main.
    t.store.setWeek('2026-12-23', alt.id, { slots: emptySlots() }, 'web')
    expect(names(t.store.week('2026-12-23').missing)).toEqual(['Uther', 'Varian'])
    expect(names(t.store.preferences().missing)).toEqual(['Jaina', 'Uther', 'Varian'])
  })
})

describe('raid preferences', () => {
  it('keep the usual slots, nights, raids and a word', () => {
    const t = setup()
    const saved = t.store.setPreferences(
      t.jaina.id,
      { slots: slots([1, 'yes'], [5, 'maybe']), nights: 2, instances: ['ony', 'bd', 'ony'], comment: 'Pas le dimanche' },
      'web:Jaina',
    )
    expect(saved).toMatchObject({ characterId: t.jaina.id, nights: 2, instances: ['bd', 'ony'], comment: 'Pas le dimanche' })
    expect(t.store.preferences().answers.map((a) => a.character.name)).toEqual(['Jaina'])
    // Saving again replaces everything.
    const again = t.store.setPreferences(t.jaina.id, { slots: emptySlots() }, 'web:Jaina')
    expect(again).toMatchObject({ nights: null, instances: [], comment: null })
    expect(t.store.clearPreferences(t.jaina.id, 'web:Jaina')).toBe(true)
    expect(t.store.preferences().answers).toEqual([])
  })

  it('refuse nights and raids the page does not offer', () => {
    const t = setup()
    expect(() => t.store.setPreferences(t.jaina.id, { slots: emptySlots(), nights: 5 }, 'web')).toThrow(/soirs/)
    expect(() => t.store.setPreferences(t.jaina.id, { slots: emptySlots(), instances: ['ubrs'] }, 'web')).toThrow(/ubrs/)
    expect(() => t.store.setPreferences(t.jaina.id, { slots: emptySlots(), instances: ['mc'] }, 'web')).toThrow(/mc/)
  })
})

describe('availability routes', () => {
  function app() {
    const repo = testRepo()
    const bus = createBus()
    const events: LiveEvent[] = []
    bus.on((e) => events.push(e))
    const config = { ...loadConfig({}), officerPassword: OFFICER, memberCode: null, timezone: PARIS }
    const auth = createAuth({ secret: 's3cret', officerPassword: OFFICER, memberCode: null })
    const server = createApp({ config, repo, bus, auth, discord: null, gear: null })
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
    const jaina = repo.createCharacter({ name: 'Jaina', surname: 'Portvaillant', class: 'MAGE', spec: 'frost' })
    repo.linkDiscord(jaina.id, '123456789', 'jaina')
    // The routes run on the real clock: weeks are taken from it.
    const next = addWeeks(raidWeekOf(new Date(), PARIS), 1)
    return { repo, call, login, events, jaina, next }
  }

  it('give the time zone, and next week’s answers by default', async () => {
    const t = app()
    expect((await t.call('GET', '/config')).body.timeZone).toBe(PARIS)
    const empty = await t.call('GET', '/availability')
    expect(empty).toMatchObject({ status: 200, body: { week: t.next, answers: [], missing: [] } })
    expect((await t.call('GET', '/availability?week=demain')).status).toBe(400)
  })

  it('save an answer for anyone, tell open pages, and hide Discord ids from members', async () => {
    const t = app()
    const path = `/availability/${t.next}/${t.jaina.id}`
    const saved = await t.call('PUT', path, { slots: slots([1, 'yes']), comment: 'Go', actingAs: 'Jaina Portvaillant' })
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ week: t.next, comment: 'Go', updatedBy: 'web:Jaina Portvaillant' })
    expect(saved.body.character.discordUserId).toBe('linked')
    expect(t.events).toEqual([{ type: 'availability', week: t.next }])

    const week = await t.call('GET', `/availability?week=${t.next}`)
    expect(week.body.answers).toHaveLength(1)
    expect(week.body.answers[0].character.discordUserId).toBe('linked')
    const officer = await t.login()
    const seen = await t.call('GET', `/availability?week=${t.next}`, undefined, officer)
    expect(seen.body.answers[0].character.discordUserId).toBe('123456789')

    const removed = await t.call('DELETE', `${path}?actingAs=Jaina`)
    expect(removed.body).toEqual({ ok: true, removed: true })
    expect(t.events).toHaveLength(2)
    expect((await t.call('DELETE', path)).body).toEqual({ ok: true, removed: false })
    expect(t.events).toHaveLength(2)
  })

  it('explain what is refused', async () => {
    const t = app()
    const short = await t.call('PUT', `/availability/${t.next}/${t.jaina.id}`, { slots: ['yes'] })
    expect(short.status).toBe(400)
    expect(short.body.message).toMatch(/slots/)
    const wrongDay = await t.call('PUT', `/availability/2026-12-24/${t.jaina.id}`, { slots: emptySlots() })
    expect(wrongDay.status).toBe(400)
    expect((await t.call('PUT', `/availability/${t.next}/999`, { slots: emptySlots() })).status).toBe(404)
    expect(t.events).toEqual([])
  })

  it('save and remove preferences', async () => {
    const t = app()
    const saved = await t.call('PUT', `/preferences/${t.jaina.id}`, { slots: slots([3, 'yes']), nights: 3, instances: ['hs'] })
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ nights: 3, instances: ['hs'] })
    expect(t.events).toEqual([{ type: 'preferences' }])
    const all = await t.call('GET', '/preferences')
    expect(all.body.answers).toHaveLength(1)
    expect(all.body.answers[0].character.discordUserId).toBe('linked')
    expect((await t.call('PUT', `/preferences/${t.jaina.id}`, { slots: emptySlots(), nights: 9 })).status).toBe(400)
    expect((await t.call('DELETE', `/preferences/${t.jaina.id}`)).body).toEqual({ ok: true, removed: true })
    expect(t.events).toHaveLength(2)
  })
})
