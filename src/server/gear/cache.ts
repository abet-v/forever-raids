// In-memory cache with a lifetime per entry and a size bound (least recently used goes first).

import type { Clock } from './types.ts'

export class TtlCache<K, V> {
  private readonly entries = new Map<K, { value: V; storedAt: number }>()
  private readonly maxEntries: number
  private readonly ttlMs: number
  private readonly clock: Clock

  constructor(opts: { maxEntries: number; ttlMs: number; clock: Clock }) {
    this.maxEntries = opts.maxEntries
    this.ttlMs = opts.ttlMs
    this.clock = opts.clock
  }

  /** The value while it is younger than the lifetime; a hit makes it the most recently used. */
  get(key: K): V | undefined {
    const entry = this.entries.get(key)
    if (!entry) return undefined
    if (this.clock.now() - entry.storedAt >= this.ttlMs) {
      this.entries.delete(key)
      return undefined
    }
    this.entries.delete(key)
    this.entries.set(key, entry)
    return entry.value
  }

  set(key: K, value: V): void {
    this.entries.delete(key)
    this.entries.set(key, { value, storedAt: this.clock.now() })
    while (this.entries.size > this.maxEntries) {
      const oldest = this.entries.keys().next()
      if (oldest.done) break
      this.entries.delete(oldest.value)
    }
  }

  delete(key: K): void {
    this.entries.delete(key)
  }

  get size(): number {
    return this.entries.size
  }
}
