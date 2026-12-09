import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RenderQueue } from '../../src/server/discord/render-queue.ts'

function deferred() {
  let resolve!: () => void
  const promise = new Promise<void>((r) => {
    resolve = r
  })
  return { promise, resolve }
}

describe('discord render queue', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  function setup(render: (raidId: number) => Promise<unknown> = async () => {}) {
    const calls: number[] = []
    const errors: [number, unknown][] = []
    const queue = new RenderQueue({
      delayMs: 1500,
      render: (raidId) => {
        calls.push(raidId)
        return render(raidId)
      },
      onError: (raidId, err) => errors.push([raidId, err]),
    })
    return { queue, calls, errors }
  }

  it('coalesces a burst of changes into one trailing render per raid', async () => {
    const { queue, calls } = setup()
    queue.schedule(1)
    await vi.advanceTimersByTimeAsync(500)
    queue.schedule(1)
    queue.schedule(2)
    queue.schedule(1)
    await vi.advanceTimersByTimeAsync(999)
    expect(calls).toEqual([])
    await vi.advanceTimersByTimeAsync(1)
    expect(calls).toEqual([1])
    await vi.advanceTimersByTimeAsync(500)
    expect(calls).toEqual([1, 2])
    expect(queue.pendingCount).toBe(0)
  })

  it('never runs two renders of the same raid at once', async () => {
    const gates = [deferred(), deferred()]
    let running = 0
    let maxRunning = 0
    const { queue, calls } = setup(async () => {
      running++
      maxRunning = Math.max(maxRunning, running)
      await gates[calls.length - 1]!.promise
      running--
    })
    queue.schedule(1)
    await vi.advanceTimersByTimeAsync(1500)
    expect(calls).toEqual([1])
    // A change arrives while the first render is still waiting on Discord.
    queue.schedule(1)
    await vi.advanceTimersByTimeAsync(1500)
    expect(calls).toEqual([1])
    gates[0]!.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(calls).toEqual([1, 1])
    gates[1]!.resolve()
    await vi.advanceTimersByTimeAsync(0)
    expect(maxRunning).toBe(1)
  })

  it('runs exclusive work after the current render and drops the pending one', async () => {
    const gate = deferred()
    const { queue, calls } = setup(() => gate.promise)
    queue.schedule(1)
    await vi.advanceTimersByTimeAsync(1500)
    queue.schedule(1)
    const order: string[] = []
    const result = queue.exclusive(1, async () => {
      order.push('exclusive')
      return 'url'
    })
    await vi.advanceTimersByTimeAsync(0)
    expect(order).toEqual([])
    gate.resolve()
    await expect(result).resolves.toBe('url')
    expect(order).toEqual(['exclusive'])
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls).toEqual([1])
  })

  it('returns exclusive errors to the caller and reports scheduled ones', async () => {
    const { queue, errors } = setup(async () => {
      throw new Error('boom')
    })
    await expect(queue.exclusive(3, async () => Promise.reject(new Error('nope')))).rejects.toThrow('nope')
    queue.schedule(3)
    await vi.advanceTimersByTimeAsync(1500)
    expect(errors.map(([id, err]) => [id, (err as Error).message])).toEqual([[3, 'boom']])
    // The failed render does not block the next one.
    await expect(queue.exclusive(3, async () => 'ok')).resolves.toBe('ok')
  })

  it('flushes pending renders at once and refuses new ones after stop', async () => {
    const { queue, calls } = setup()
    queue.schedule(1)
    queue.schedule(2)
    await queue.flush()
    expect(calls.sort()).toEqual([1, 2])
    queue.stop()
    queue.schedule(4)
    await vi.advanceTimersByTimeAsync(5000)
    expect(calls.sort()).toEqual([1, 2])
  })
})
