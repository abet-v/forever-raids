import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { QueryClient } from '@tanstack/react-query'
import { LIVE_RETRY_MAX_MS, LIVE_RETRY_MIN_MS, listenLiveUpdates } from '../../src/client/api.ts'

/** Just enough of EventSource: tests play the server and the browser. */
class FakeEventSource {
  static readonly CONNECTING = 0
  static readonly OPEN = 1
  static readonly CLOSED = 2
  static opened: FakeEventSource[] = []

  readonly url: string
  readyState = FakeEventSource.CONNECTING
  private readonly listeners = new Map<string, ((ev: MessageEvent<string>) => void)[]>()

  constructor(url: string) {
    this.url = url
    FakeEventSource.opened.push(this)
  }

  addEventListener(type: string, listener: (ev: MessageEvent<string>) => void) {
    this.listeners.set(type, [...(this.listeners.get(type) ?? []), listener])
  }

  close() {
    this.readyState = FakeEventSource.CLOSED
  }

  emit(type: string, data = '{}') {
    if (type === 'hello') this.readyState = FakeEventSource.OPEN
    for (const listener of this.listeners.get(type) ?? []) listener({ data } as MessageEvent<string>)
  }

  /** A non-200 answer (deploy, proxy error): the browser gives up on this stream. */
  refuse() {
    this.readyState = FakeEventSource.CLOSED
    this.emit('error')
  }

  /** A network cut: the browser reconnects by itself. */
  drop() {
    this.readyState = FakeEventSource.CONNECTING
    this.emit('error')
  }
}

const latest = () => FakeEventSource.opened.at(-1)!

/** The catch-up after a reconnection: every query, through a filter. */
const CATCH_UP = { predicate: expect.any(Function) }

describe('live updates', () => {
  let qc: QueryClient
  let invalidate: ReturnType<typeof vi.spyOn>

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('EventSource', FakeEventSource)
    FakeEventSource.opened = []
    qc = new QueryClient()
    invalidate = vi.spyOn(qc, 'invalidateQueries').mockResolvedValue(undefined)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it('opens a new stream when the browser gives up, waiting 2 s, then twice as long, up to 60 s', () => {
    const stop = listenLiveUpdates(qc)
    expect(FakeEventSource.opened).toHaveLength(1)
    expect(latest().url).toBe('/api/events')
    const waits = [2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000]
    expect(waits[0]).toBe(LIVE_RETRY_MIN_MS)
    waits.forEach((wait, i) => {
      const refused = latest()
      refused.refuse()
      expect(refused.readyState).toBe(FakeEventSource.CLOSED)
      vi.advanceTimersByTime(wait - 1)
      expect(FakeEventSource.opened).toHaveLength(i + 1)
      vi.advanceTimersByTime(1)
      expect(FakeEventSource.opened).toHaveLength(i + 2)
    })
    expect(waits.at(-1)).toBe(LIVE_RETRY_MAX_MS)
    stop()
  })

  it('catches up on what was missed once a stream comes back, and starts the waits over', () => {
    const stop = listenLiveUpdates(qc)
    latest().emit('hello')
    // The first hello: nothing was missed.
    expect(invalidate).not.toHaveBeenCalled()
    latest().refuse()
    vi.advanceTimersByTime(2_000)
    latest().refuse()
    vi.advanceTimersByTime(4_000)
    latest().emit('hello')
    expect(invalidate).toHaveBeenCalledTimes(1)
    expect(invalidate).toHaveBeenCalledWith(CATCH_UP)
    // Back to 2 s.
    latest().refuse()
    vi.advanceTimersByTime(2_000)
    expect(FakeEventSource.opened).toHaveLength(4)
    stop()
  })

  it('catches up when the first stream only opens after failing (page loaded during a deploy)', () => {
    const stop = listenLiveUpdates(qc)
    latest().refuse()
    vi.advanceTimersByTime(2_000)
    latest().emit('hello')
    expect(invalidate).toHaveBeenCalledTimes(1)
    stop()

    // Same when the browser had to reconnect by itself before the first hello.
    const stopAgain = listenLiveUpdates(qc)
    latest().drop()
    latest().emit('hello')
    expect(invalidate).toHaveBeenCalledTimes(2)
    stopAgain()
  })

  it('leaves network cuts to the browser, and catches up when it reconnects', () => {
    const stop = listenLiveUpdates(qc)
    latest().emit('hello')
    latest().drop()
    vi.advanceTimersByTime(LIVE_RETRY_MAX_MS * 2)
    expect(FakeEventSource.opened).toHaveLength(1)
    latest().emit('hello')
    expect(invalidate).toHaveBeenCalledTimes(1)
    stop()
  })

  it('catches up on everything but an armory lookup on screen, which could swap the form being filled', () => {
    const stop = listenLiveUpdates(qc)
    latest().emit('hello')
    latest().refuse()
    vi.advanceTimersByTime(2_000)
    latest().emit('hello')
    const filter = invalidate.mock.calls[0]![0] as { predicate: (q: { queryKey: readonly unknown[] }) => boolean }
    expect(filter.predicate({ queryKey: ['raid', 3] })).toBe(true)
    expect(filter.predicate({ queryKey: ['armory-search', 'eli'] })).toBe(true)
    expect(filter.predicate({ queryKey: ['armory-character', 'Élise', 'Durand'] })).toBe(false)
    stop()
  })

  it('refreshes what a change touches', () => {
    const stop = listenLiveUpdates(qc)
    latest().emit('hello')
    latest().emit('change', JSON.stringify({ type: 'settings' }))
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['config'] })
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ['settings'] })
    latest().emit('change', 'not json')
    expect(invalidate).toHaveBeenCalledTimes(3)
    stop()
  })

  it('stops for good: no stream left open, no reconnection pending', () => {
    const stop = listenLiveUpdates(qc)
    const first = latest()
    stop()
    expect(first.readyState).toBe(FakeEventSource.CLOSED)

    const stopLater = listenLiveUpdates(qc)
    latest().refuse()
    stopLater()
    vi.advanceTimersByTime(LIVE_RETRY_MAX_MS)
    expect(FakeEventSource.opened).toHaveLength(2)
  })

  it('replaces an open stream that went silent (the server pings every 25 s)', () => {
    const stop = listenLiveUpdates(qc)
    const first = latest()
    first.emit('hello')
    vi.advanceTimersByTime(60_000)
    first.emit('ping')
    vi.advanceTimersByTime(60_000)
    expect(latest()).toBe(first)
    vi.advanceTimersByTime(15_000)
    const second = latest()
    expect(second).not.toBe(first)
    expect(first.readyState).toBe(FakeEventSource.CLOSED)
    second.emit('hello')
    expect(invalidate).toHaveBeenCalledWith(CATCH_UP)
    stop()
  })
})
