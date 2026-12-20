// Saves as the player clicks: one request at a time, the latest value only. A value that arrives
// while a request runs waits for it, and replaces any older value still waiting, so the server
// always ends up with the last click whatever the order the answers come back in.

import { useEffect, useMemo, useRef, useState } from 'react'

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

/** The queue itself, without React (tested in tests/client/availability.test.ts). */
export class SaveQueue<T> {
  private save: (value: T) => Promise<unknown>
  private readonly onState: (state: SaveState, error: unknown) => void
  private waiting: { value: T } | null = null
  private failed: { value: T } | null = null
  private running: Promise<void> | null = null

  constructor(save: (value: T) => Promise<unknown>, onState: (state: SaveState, error: unknown) => void) {
    this.save = save
    this.onState = onState
  }

  /** The latest save function (it closes over props that change). */
  setSave(save: (value: T) => Promise<unknown>): void {
    this.save = save
  }

  /** Saves this value, after the request running, if any. */
  push(value: T): void {
    this.waiting = { value }
    this.failed = null
    this.pump()
  }

  /** Sends the value that failed again. */
  retry(): void {
    if (!this.failed) return
    this.waiting = this.failed
    this.failed = null
    this.pump()
  }

  /** A request runs or a value waits: what the server has may still change. */
  busy(): boolean {
    return this.running != null || this.waiting != null
  }

  /** Resolves once nothing runs or waits. */
  async idle(): Promise<void> {
    while (this.running) await this.running
  }

  private pump(): void {
    if (this.running) return
    this.running = this.run().finally(() => {
      this.running = null
    })
  }

  private async run(): Promise<void> {
    while (this.waiting) {
      const next = this.waiting
      this.waiting = null
      this.onState('saving', null)
      try {
        await this.save(next.value)
      } catch (err) {
        // A newer value waiting tries again on its own; otherwise keep this one for retry().
        if (!this.waiting) {
          this.failed = next
          this.onState('error', err)
          return
        }
        continue
      }
    }
    this.onState('saved', null)
  }
}

export interface Autosave<T> {
  state: SaveState
  error: unknown
  push: (value: T) => void
  retry: () => void
  busy: () => boolean
}

export function useAutosave<T>(save: (value: T) => Promise<unknown>): Autosave<T> {
  const [view, setView] = useState<{ state: SaveState; error: unknown }>({ state: 'idle', error: null })
  const queue = useRef<SaveQueue<T> | null>(null)
  if (!queue.current) queue.current = new SaveQueue(save, (state, error) => setView({ state, error }))
  const q = queue.current
  useEffect(() => {
    q.setSave(save)
  })
  const actions = useMemo(
    () => ({ push: (value: T) => q.push(value), retry: () => q.retry(), busy: () => q.busy() }),
    [q],
  )
  return { ...view, ...actions }
}
