import { describe, expect, it } from 'vitest'
import { HttpClient } from '../../src/server/gear/http.ts'
import type { DraftItem } from '../../src/server/gear/types.ts'
import {
  ITEM_TTL_MS,
  ItemEnricher,
  MISSING_ITEM_TTL_MS,
  applyItemData,
  itemLevelFromTooltip,
  parseNetherItem,
  twoHandFromTooltip,
} from '../../src/server/gear/wowhead.ts'
import {
  SAGEBLADE,
  WARDEN_STAFF,
  fakeFetch,
  fixture,
  jsonResponse,
  testClock,
  testLog,
  testRepo,
  wowheadRoute,
  type Route,
} from './fixtures/gear/helpers.ts'

function enricher(...routes: Route[]) {
  const repo = testRepo()
  const clock = testClock()
  const log = testLog()
  const http = fakeFetch(...routes)
  const client = new HttpClient({
    name: 'wowhead',
    fetch: http.fetch,
    clock,
    userAgent: 'test',
    intervalMs: 0,
    timeoutMs: 5000,
    breaker: { threshold: 3, cooldownMs: 300_000, maxCooldownMs: 1_800_000 },
    retries: 0,
    retryDelayMs: 0,
  })
  return { repo, clock, log, http, enricher: new ItemEnricher({ repo, http: client, clock, log, concurrency: 4 }) }
}

function draft(slot: DraftItem['slot'], itemId: number, extra: Partial<DraftItem> = {}): DraftItem {
  return {
    slot,
    itemId,
    name: null,
    nameFr: null,
    quality: null,
    icon: null,
    itemLevel: null,
    enchantId: null,
    enchant: null,
    suffixId: null,
    extra: [],
    twoHand: null,
    ...extra,
  }
}

describe('nether tooltips', () => {
  it('reads name, quality, icon and item level', () => {
    expect(parseNetherItem(fixture('wowhead-22383-fr.json'))).toMatchObject({
      name: 'Lame feuille-de-saule',
      quality: 4,
      icon: 'inv_sword_51',
      itemLevel: 64,
    })
    expect(parseNetherItem({ error: 'Entity not found' })).toBeNull()
    expect(itemLevelFromTooltip('<span>Item Level <!--ilvl-->38</span>')).toBe(38)
    expect(itemLevelFromTooltip(null)).toBeNull()
  })

  it('tells two-handers apart in English and French', () => {
    expect(twoHandFromTooltip(String(fixture('wowhead-943-en.json').tooltip))).toBe(true)
    expect(twoHandFromTooltip(String(fixture('wowhead-943-fr.json').tooltip))).toBe(true)
    expect(twoHandFromTooltip(String(fixture('wowhead-22383-en.json').tooltip))).toBe(false)
    expect(twoHandFromTooltip(null)).toBeNull()
  })
})

describe('item enrichment', () => {
  it('fetches both locales once, caches them and reuses the cache', async () => {
    const { enricher: e, http, repo } = enricher(wowheadRoute({ 22383: SAGEBLADE }))
    const data = await e.lookup([22383, 22383, 943])
    expect(data.get(22383)?.fr?.name).toBe('Lame feuille-de-saule')
    expect(data.get(22383)?.en?.name).toBe('Sageblade')
    expect(data.get(943)?.fr?.itemLevel).toBe(60)
    expect(http.calls.map((c) => c.url.href).sort()).toEqual([
      'https://nether.wowhead.com/forever/tooltip/item/22383',
      'https://nether.wowhead.com/forever/tooltip/item/22383?locale=2',
      'https://nether.wowhead.com/forever/tooltip/item/943',
      'https://nether.wowhead.com/forever/tooltip/item/943?locale=2',
    ])
    expect(repo.getCachedItems([22383, 943], 'fr').size).toBe(2)
    await e.lookup([22383, 943])
    expect(http.calls).toHaveLength(4)
  })

  it('refetches after 7 days, and unknown ids after a day', async () => {
    const { enricher: e, http, clock } = enricher(
      (url) => (url.pathname.endsWith('/404404') ? jsonResponse({ error: 'Entity not found' }, 404) : undefined),
      wowheadRoute(),
    )
    await e.lookup([22383, 404404])
    expect(http.calls).toHaveLength(4)
    clock.advance(MISSING_ITEM_TTL_MS - 60_000)
    await e.lookup([22383, 404404])
    expect(http.calls).toHaveLength(4)
    clock.advance(2 * 60_000)
    await e.lookup([22383, 404404])
    // Only the unknown id is asked again.
    expect(http.calls).toHaveLength(6)
    expect(http.calls.slice(4).every((c) => c.url.pathname.endsWith('/404404'))).toBe(true)
    clock.advance(ITEM_TTL_MS)
    await e.lookup([22383])
    expect(http.calls).toHaveLength(8)
  })

  it('never throws: a failed item keeps its stale copy or nothing', async () => {
    let down = false
    const { enricher: e, http, clock, log } = enricher(
      (url) => (down && url.hostname === 'nether.wowhead.com' ? jsonResponse({}, 502) : undefined),
      wowheadRoute({ 22383: SAGEBLADE }),
    )
    await e.lookup([22383])
    down = true
    clock.advance(ITEM_TTL_MS + 1)
    const data = await e.lookup([22383, 1, 2, 3, 4])
    expect(data.get(22383)?.fr?.name).toBe('Lame feuille-de-saule')
    expect(data.get(1)).toEqual({ fr: null, en: null })
    // The circuit opened after three failures: the remaining requests were not sent.
    expect(http.calls.length).toBeLessThan(2 + 10)
    expect(log.lines.some((l) => l.includes('unavailable'))).toBe(true)
  })

  it('lets the source win and fills the gaps', async () => {
    const { enricher: e } = enricher(wowheadRoute({ 22383: SAGEBLADE, 943: WARDEN_STAFF }))
    const items = [
      draft('mainhand', 943),
      draft('back', 9898, { nameFr: 'Cape jazeran de la bête', extra: [12752] }),
      draft('head', 22383, { itemLevel: 70, quality: 3 }),
    ]
    const { items: out, mainHandIsTwoHand } = applyItemData(items, await e.lookup(items.map((i) => i.itemId)))
    expect(mainHandIsTwoHand).toBe(true)
    expect(out[1]).toMatchObject({ nameFr: 'Cape jazeran de la bête', name: 'Item 9898', extra: [12752], icon: 'inv_test_9898' })
    expect(out[2]).toMatchObject({ itemLevel: 70, quality: 3, name: 'Sageblade', nameFr: 'Lame feuille-de-saule' })
    // A source that says one-handed wins over the tooltip.
    expect(applyItemData([draft('mainhand', 943, { twoHand: false })], await e.lookup([943])).mainHandIsTwoHand).toBe(false)
  })
})
