// Recap of a raid: the document an officer publishes after the analysis of the logs, its
// validation, its storage and its routes.

import { describe, expect, it } from 'vitest'
import { createApp } from '../../src/server/app.ts'
import { createAuth } from '../../src/server/auth.ts'
import { loadConfig } from '../../src/server/config.ts'
import { NotFoundError, ValidationError } from '../../src/server/errors.ts'
import { createBus } from '../../src/server/events.ts'
import { recapDocumentSchema, recapProblems } from '../../src/server/recap/schema.ts'
import { RecapStore } from '../../src/server/recap/store.ts'
import { RECAP_LIMITS, type RecapDocument } from '../../src/shared/recap.ts'
import type { LiveEvent } from '../../src/shared/types.ts'
import { testRepo } from './fixtures/gear/helpers.ts'

const OFFICER = 'officer-pass'
const TUESDAY = '2026-12-15T19:30:00.000Z'

/** Made-up recap with one block of each kind (not a real raid of the guild). */
function sample(): RecapDocument {
  return {
    title: 'Améthrax tombe',
    summary: 'Premier kill. **Bravo** à [[Bigout]] et au raid.',
    stats: [
      { label: 'Boss tués', value: '2/8' },
      { label: 'Durée du kill', value: 231, format: 'duration', tone: 'ok' },
    ],
    takeaways: ['Purger plus tôt.', 'Garder [[Bigout]] loin de la mêlée.'],
    source: { label: 'Warcraft Logs', url: 'https://www.warcraftlogs.com/reports/exemple' },
    sections: [
      {
        title: 'Améthrax',
        subtitle: 'Kill au premier essai',
        boss: 'amethrax',
        blocks: [
          { type: 'text', text: 'Ce qui a marché :\n- les tanks\n  - le placement' },
          { type: 'callout', tone: 'warn', title: 'À revoir', text: 'Les géodes.' },
          { type: 'stats', items: [{ label: 'Morts', value: 1, tone: 'bad' }] },
          {
            type: 'table',
            title: 'Consommables',
            columns: [
              { key: 'who', label: 'Joueur', kind: 'player' },
              { key: 'count', label: 'Potions', kind: 'bar' },
            ],
            rows: [
              { who: 'Bigout', count: 3 },
              { who: 'Kaelis', count: null },
            ],
          },
          {
            type: 'bars',
            span: 'half',
            title: 'DPS',
            unit: 'DPS',
            items: [{ label: 'Kaelis', value: 912.4, note: 'Lames' }],
            reference: { value: 800, label: 'Objectif' },
          },
          {
            type: 'chart',
            span: 'half',
            palette: 'ordinal',
            x: { label: 'Temps', format: 'duration' },
            y: { label: 'Vie du boss', format: 'percent', min: 0, max: 100 },
            series: [{ name: 'Pull 1', points: [[0, 100], [60, 52.5], [120, 0]] }],
            markers: [{ x: 90, label: 'Phase 2' }],
          },
          {
            type: 'pulls',
            enrage: 240,
            items: [
              { label: 'Pull 1', outcome: 'wipe', duration: 120, bossHealth: 29.1, deaths: 9, at: '21:23' },
              { outcome: 'kill', duration: 231, bossHealth: 0 },
            ],
          },
          { type: 'timeline', items: [{ at: 95, label: 'Phase 2', detail: 'Les adds arrivent', tone: 'info' }] },
        ],
      },
      {
        title: 'Puits du chagrin',
        boss: 'well-of-sorrow',
        blocks: [
          { type: 'heading', text: 'DPS sur le boss', subtitle: 'Pour battre l’enrage' },
          {
            type: 'bars',
            palette: 'ordinal',
            items: [
              { label: 'Pull 1', value: 2716 },
              { label: 'Kill', value: 3833 },
            ],
          },
        ],
      },
    ],
  }
}

function setup() {
  const repo = testRepo()
  const store = new RecapStore(repo)
  const raid = repo.createRaid({ title: 'Profondeurs du mardi', instance: 'bd', startsAt: TUESDAY })
  return { repo, store, raid }
}

describe('recap document', () => {
  it('accepts every kind of block', () => {
    expect(recapProblems(sample())).toEqual([])
    expect(recapProblems({ title: 'Rien à dire', sections: [] })).toEqual([])
  })

  it('trims text and sets French spaces, nothing more', () => {
    const parsed = recapDocumentSchema.parse({ ...sample(), title: '  De 2 716 à 3 833 : +41 % !  ' })
    expect(parsed.title).toBe('De 2\u202f716 à 3\u202f833\u00a0: +41\u202f%\u202f!')
    expect(parsed.sections[0]!.blocks[0]).toEqual({ type: 'text', text: 'Ce qui a marché\u00a0:\n- les tanks\n  - le placement' })
    expect(recapDocumentSchema.parse({ ...sample(), takeaways: ['  Sous 20 % à 3:15 !  '] }).takeaways).toEqual(['Sous 20\u202f% à 3:15\u202f!'])
    const rest = (doc: RecapDocument) => ({ ...doc, title: '', sections: doc.sections.map((sec) => ({ ...sec, blocks: sec.blocks.slice(1) })) })
    expect(rest(parsed)).toEqual(rest(sample()))
  })

  it('names what is wrong, and where', () => {
    const problems = (change: (doc: RecapDocument) => unknown) => recapProblems(change(sample()))
    const table = (doc: RecapDocument) => doc.sections[0]!.blocks[3] as unknown as Record<string, unknown>
    // A typo fails loudly instead of drawing nothing.
    expect(problems((d) => ({ ...d, titel: 'x' }))).toEqual([expect.stringMatching(/^document : /)])
    expect(problems((d) => {
      table(d).colums = table(d).columns
      return d
    })).toEqual([expect.stringMatching(/^sections\.0\.blocks\.3 : /)])
    expect(problems((d) => ({ ...d, title: '   ' }))).toEqual([expect.stringMatching(/^title : /)])
    expect(problems((d) => {
      d.sections[0]!.blocks.push({ type: 'map' } as never)
      return d
    })).toEqual([expect.stringMatching(/^sections\.0\.blocks\.8\.type : /)])
    expect(problems((d) => ({ ...d, source: { url: 'http://www.warcraftlogs.com/reports/x' } }))).toEqual([
      'source.url : lien https attendu',
    ])
    expect(problems((d) => ({ ...d, stats: Array(RECAP_LIMITS.stats + 1).fill({ label: 'x', value: 1 }) }))).toHaveLength(1)
  })

  it('checks parts, takeaways and the colours of bars', () => {
    const problems = (change: (doc: RecapDocument) => unknown) => recapProblems(change(sample()))
    const part = 'sections.1.blocks'
    expect(problems((d) => {
      d.sections[1]!.blocks[0] = { type: 'heading', text: ' ' }
      return d
    })).toEqual([expect.stringMatching(new RegExp(`^${part}\\.0\\.text : `))])
    expect(problems((d) => {
      ;(d.sections[1]!.blocks[1] as unknown as Record<string, unknown>).palette = 'rainbow'
      return d
    })).toEqual([expect.stringMatching(new RegExp(`^${part}\\.1\\.palette : `))])
    expect(problems((d) => ({ ...d, takeaways: [] }))).toEqual([expect.stringMatching(/^takeaways : /)])
    expect(problems((d) => ({ ...d, takeaways: Array(RECAP_LIMITS.takeaways + 1).fill('Un point') }))).toEqual([
      expect.stringMatching(/^takeaways : /),
    ])
    expect(problems((d) => ({ ...d, takeaways: ['x'.repeat(RECAP_LIMITS.takeaway + 1)] }))).toEqual([
      expect.stringMatching(/^takeaways\.0 : /),
    ])
  })

  it('checks tables against their columns', () => {
    const withTable = (columns: unknown[], rows: unknown[]) =>
      recapProblems({ title: 't', sections: [{ title: 's', blocks: [{ type: 'table', columns, rows }] }] })
    const at = 'sections.0.blocks.0'
    expect(withTable([{ key: 'a', label: 'A' }, { key: 'a', label: 'B' }], [])).toEqual([`${at}.columns.1.key : colonne « a » en double`])
    expect(withTable([{ key: 'a', label: 'A' }], [{ a: 1, b: 2 }])).toEqual([`${at}.rows.0.b : pas de colonne « b »`])
    expect(withTable([{ key: 'n', label: 'N', kind: 'bar' }], [{ n: 1 }, { n: 'beaucoup' }])).toEqual([
      `${at}.rows.1.n : la colonne « n » attend des nombres`,
    ])
    expect(withTable([{ key: 'a b', label: 'A' }], [])).toHaveLength(1)
  })

  it('refuses a chart axis upside down and pulls out of range', () => {
    const doc = sample()
    const chart = doc.sections[0]!.blocks[5] as { y: { min?: number; max?: number } }
    chart.y = { min: 100, max: 0 }
    const pulls = doc.sections[0]!.blocks[6] as { items: { bossHealth: number }[] }
    pulls.items[0]!.bossHealth = 140
    expect(recapProblems(doc)).toEqual([
      'sections.0.blocks.5.y.max : min doit être plus petit que max',
      expect.stringMatching(/^sections\.0\.blocks\.6\.items\.0\.bossHealth : /),
    ])
  })
})

describe('recap store', () => {
  it('publishes, replaces and removes the recap, in the journal', () => {
    const t = setup()
    expect(t.store.get(t.raid.id)).toBeNull()

    const first = t.store.put(t.raid.id, sample(), 'officer')
    expect(first).toMatchObject({ ...sample(), raidId: t.raid.id, updatedBy: 'officer' })
    expect(first.createdAt).toBe(first.updatedAt)
    expect(t.store.get(t.raid.id)).toEqual(first)

    const second = t.store.put(t.raid.id, { title: 'Version courte', sections: [] }, 'officer')
    expect(second).toMatchObject({ title: 'Version courte', sections: [], createdAt: first.createdAt })
    expect(second).not.toHaveProperty('summary')

    expect(t.store.delete(t.raid.id, 'officer')).toBe(true)
    expect(t.store.delete(t.raid.id, 'officer')).toBe(false)
    expect(t.store.get(t.raid.id)).toBeNull()
    const journal = t.repo.listAudit({ raidId: t.raid.id }).map((e) => e.action)
    expect(journal.filter((a) => a.startsWith('recap.')).sort()).toEqual(['recap.delete', 'recap.publish', 'recap.update'])
  })

  it('refuses bosses of another instance and unknown raids', () => {
    const t = setup()
    const doc = sample()
    doc.sections[0]!.boss = 'ragnaros'
    expect(() => t.store.put(t.raid.id, doc, 'officer')).toThrow(ValidationError)
    expect(() => t.store.put(t.raid.id, doc, 'officer')).toThrow(/sections\.0\.boss/)
    expect(t.store.get(t.raid.id)).toBeNull()
    expect(() => t.store.get(999)).toThrow(NotFoundError)
    expect(() => t.store.put(999, sample(), 'officer')).toThrow(NotFoundError)
    expect(() => t.store.delete(999, 'officer')).toThrow(NotFoundError)
  })

  it('refuses a recap too big to store', () => {
    const t = setup()
    const text = 'x'.repeat(RECAP_LIMITS.text)
    const block = { type: 'text' as const, text }
    const sections = Array.from({ length: RECAP_LIMITS.sections }, (_, i) => ({ title: `Partie ${i}`, blocks: [block, block] }))
    expect(() => t.store.put(t.raid.id, { title: 'Trop long', sections }, 'officer')).toThrow(/trop volumineux/i)
  })

  it('goes with its raid, and shows on the raid', () => {
    const t = setup()
    expect(t.repo.getRaidDetail(t.raid.id)!.recapAt).toBeNull()
    const recap = t.store.put(t.raid.id, sample(), 'officer')
    expect(t.repo.getRaidDetail(t.raid.id)!.recapAt).toBe(recap.updatedAt)
    expect(t.repo.listRaids({ scope: 'all' }).find((r) => r.id === t.raid.id)!.recapAt).toBe(recap.updatedAt)
    t.repo.deleteRaid(t.raid.id)
    expect(t.repo.db.prepare('SELECT COUNT(*) AS n FROM raid_recaps').get()).toEqual({ n: 0 })
  })
})

describe('recap routes', () => {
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
    const path = `/raids/${t.raid.id}/recap`
    const none = await t.call('GET', path)
    expect(none).toMatchObject({ status: 200, body: null })
    expect((await t.call('PUT', path, sample())).status).toBe(403)
    expect((await t.call('DELETE', path)).status).toBe(403)
    expect((await t.call('GET', '/raids/999/recap')).status).toBe(404)
    expect(t.events).toEqual([])
  })

  it('publish and remove a recap, and tell open pages', async () => {
    const t = app()
    const officer = await t.login()
    const path = `/raids/${t.raid.id}/recap`

    const saved = await t.call('PUT', path, sample(), officer)
    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({ title: 'Améthrax tombe', raidId: t.raid.id })
    expect(t.events).toEqual([{ type: 'recap', raidId: t.raid.id }])
    expect((await t.call('GET', path)).body).toEqual(saved.body)
    const listed = await t.call('GET', '/raids?scope=all')
    expect(listed.body.find((r: { id: number }) => r.id === t.raid.id).recapAt).toBe(saved.body.updatedAt)
    expect((await t.call('GET', `/raids/${t.raid.id}`)).body.recapAt).toBe(saved.body.updatedAt)

    const removed = await t.call('DELETE', path, undefined, officer)
    expect(removed.body).toEqual({ ok: true, removed: true })
    expect(t.events).toHaveLength(2)
    const again = await t.call('DELETE', path, undefined, officer)
    expect(again.body).toEqual({ ok: true, removed: false })
    expect(t.events).toHaveLength(2)
  })

  it('explain why a document is refused', async () => {
    const t = app()
    const officer = await t.login()
    const path = `/raids/${t.raid.id}/recap`
    const typo = await t.call('PUT', path, { ...sample(), sectoins: [] }, officer)
    expect(typo.status).toBe(400)
    expect(typo.body.message).toMatch(/sectoins/)
    const boss = sample()
    boss.sections[0]!.boss = 'onyxia'
    const wrongBoss = await t.call('PUT', path, boss, officer)
    expect(wrongBoss.status).toBe(400)
    expect(wrongBoss.body.message).toMatch(/onyxia/)
    expect((await t.call('PUT', '/raids/999/recap', sample(), officer)).status).toBe(404)
    expect(t.events).toEqual([])
  })
})
