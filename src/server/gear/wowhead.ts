// Item names (French and English), quality, icon and item level from Wowhead's tooltip JSON
// for Forever, cached in item_cache. Blizzard's profiles dropped item levels in late November
// 2026, so Wowhead's <!--ilvl--> marker is the fallback. A failure here never fails a refresh:
// the item keeps whatever its source gave.

import type { CachedItem, Repo } from '../repo.ts'
import type { GearItem } from '../../shared/types.ts'
import { UpstreamError, type HttpClient } from './http.ts'
import { at, num, str } from './json.ts'
import type { Clock, DraftItem, Logger } from './types.ts'

const DAY_MS = 24 * 60 * 60_000
/** A found item is refetched after 7 days. */
export const ITEM_TTL_MS = 7 * DAY_MS
/** An id Wowhead does not know is asked again after a day. */
export const MISSING_ITEM_TTL_MS = DAY_MS

export type ItemLocale = 'fr' | 'en'

const NETHER_URL = 'https://nether.wowhead.com/forever/tooltip/item'

function netherUrl(itemId: number, locale: ItemLocale): string {
  return locale === 'fr' ? `${NETHER_URL}/${itemId}?locale=2` : `${NETHER_URL}/${itemId}`
}

/** "...<!--ilvl-->64..." → 64. */
export function itemLevelFromTooltip(html: string | null): number | null {
  const m = html ? /<!--ilvl-->\s*(\d+)/.exec(html) : null
  return m?.[1] ? Number(m[1]) : null
}

/** True when the tooltip's slot line says two-handed ("Two-Hand", "Deux mains"); null without tooltip. */
export function twoHandFromTooltip(html: string | null): boolean | null {
  if (!html) return null
  return />\s*(?:Two-Hand|Deux mains)\s*</i.test(html)
}

/** Fields of a nether tooltip response worth caching; null when the body is not one. */
/**
 * Wowhead writes an item it has no translation for as the English name in brackets,
 * e.g. "[Amplifying Cloak]": show the plain name.
 */
export function cleanItemName(name: string | null | undefined): string | null {
  if (!name) return null
  const m = /^\[(.+)\]$/.exec(name.trim())
  return (m ? m[1]!.trim() : name.trim()) || null
}

export function parseNetherItem(body: unknown): Omit<CachedItem, 'itemId' | 'locale' | 'fetchedAt'> | null {
  const name = cleanItemName(str(at(body, 'name')))
  if (!name) return null
  const tooltip = str(at(body, 'tooltip'))
  const quality = num(at(body, 'quality'))
  return {
    name,
    quality: quality != null && Number.isInteger(quality) && quality >= 0 && quality <= 7 ? quality : null,
    icon: str(at(body, 'icon'))?.toLowerCase() ?? null,
    itemLevel: itemLevelFromTooltip(tooltip),
    tooltip,
  }
}

export interface ItemData {
  fr: CachedItem | null
  en: CachedItem | null
}

export interface EnricherOptions {
  repo: Repo
  http: HttpClient
  clock: Clock
  log: Logger
  /** Parallel requests. */
  concurrency: number
}

export class ItemEnricher {
  private readonly options: EnricherOptions

  constructor(options: EnricherOptions) {
    this.options = options
  }

  /** Cached data for these items, refetching what is missing or stale. Never throws. */
  async lookup(itemIds: readonly number[]): Promise<Map<number, ItemData>> {
    const { repo, clock } = this.options
    const ids = [...new Set(itemIds)]
    const cache: Record<ItemLocale, Map<number, CachedItem>> = {
      fr: safeRead(() => repo.getCachedItems(ids, 'fr'), this.options.log),
      en: safeRead(() => repo.getCachedItems(ids, 'en'), this.options.log),
    }
    const now = clock.now()
    const todo: { id: number; locale: ItemLocale }[] = []
    for (const id of ids)
      for (const locale of ['fr', 'en'] as const) {
        const cached = cache[locale].get(id)
        if (!cached || isStale(cached, now)) todo.push({ id, locale })
      }

    let next = 0
    const worker = async () => {
      while (next < todo.length) {
        const task = todo[next++]
        if (!task) break
        const fresh = await this.fetchOne(task.id, task.locale)
        if (fresh) cache[task.locale].set(task.id, fresh)
      }
    }
    await Promise.all(Array.from({ length: Math.min(this.options.concurrency, todo.length) }, worker))

    return new Map(ids.map((id) => [id, { fr: cache.fr.get(id) ?? null, en: cache.en.get(id) ?? null }]))
  }

  /** Fetches and caches one item; null when Wowhead could not be reached (the stale copy stays). */
  private async fetchOne(itemId: number, locale: ItemLocale): Promise<CachedItem | null> {
    const { http, repo, clock, log } = this.options
    if (http.breaker.remainingMs() > 0) return null
    try {
      const res = await http.send(netherUrl(itemId, locale))
      const parsed = res.status === 200 ? parseNetherItem(res.body) : null
      // 404 is Wowhead saying the id is unknown: remember it for a day.
      if (!parsed && res.status !== 404) {
        log.warn(`wowhead: unexpected answer for item ${itemId} (${locale}, HTTP ${res.status})`)
        return null
      }
      const row = parsed ?? { name: null, quality: null, icon: null, itemLevel: null, tooltip: null }
      const item: CachedItem = { itemId, locale, ...row, fetchedAt: new Date(clock.now()).toISOString() }
      try {
        repo.putCachedItem({ itemId, locale, ...row })
      } catch (err) {
        log.warn(`wowhead: could not cache item ${itemId}`, err)
      }
      return item
    } catch (err) {
      if (err instanceof UpstreamError) log.warn(`wowhead: item ${itemId} (${locale}) unavailable: ${err.kind}`)
      else log.warn(`wowhead: item ${itemId} (${locale}) failed`, err)
      return null
    }
  }
}

function isStale(item: CachedItem, now: number): boolean {
  const fetched = Date.parse(item.fetchedAt)
  if (Number.isNaN(fetched)) return true
  return now - fetched >= (item.name ? ITEM_TTL_MS : MISSING_ITEM_TTL_MS)
}

function safeRead(read: () => Map<number, CachedItem>, log: Logger): Map<number, CachedItem> {
  try {
    return read()
  } catch (err) {
    log.warn('wowhead: item cache unreadable', err)
    return new Map()
  }
}

/**
 * Fills each item with Wowhead data where its source left a gap. The source wins: Battle.net's
 * French names carry the random suffix ("Cape jazeran de la bête") that Wowhead's lack, and
 * an add-on's item level is the one the game computed.
 */
export function applyItemData(items: readonly DraftItem[], data: ReadonlyMap<number, ItemData>): { items: GearItem[]; mainHandIsTwoHand: boolean } {
  let mainHandIsTwoHand = false
  const out = items.map((item): GearItem => {
    const d = data.get(item.itemId)
    const fr = d?.fr ?? null
    const en = d?.en ?? null
    if (item.slot === 'mainhand') mainHandIsTwoHand = item.twoHand ?? twoHandFromTooltip(en?.tooltip ?? fr?.tooltip ?? null) ?? false
    return {
      slot: item.slot,
      itemId: item.itemId,
      name: item.name ?? cleanItemName(en?.name),
      nameFr: item.nameFr ?? cleanItemName(fr?.name),
      quality: item.quality ?? fr?.quality ?? en?.quality ?? null,
      icon: item.icon ?? fr?.icon ?? en?.icon ?? null,
      itemLevel: item.itemLevel ?? fr?.itemLevel ?? en?.itemLevel ?? null,
      enchantId: item.enchantId,
      enchant: item.enchant,
      suffixId: item.suffixId,
      extra: item.extra,
    }
  })
  return { items: out, mainHandIsTwoHand }
}
