import { describe, expect, it } from 'vitest'
import { HttpClient, UpstreamError, type HttpClientOptions } from '../../src/server/gear/http.ts'
import type { Clock } from '../../src/server/gear/types.ts'
import { jsonResponse } from './fixtures/gear/helpers.ts'

/** A clock whose sleeps only end when the test releases them. */
function heldClock() {
  let now = Date.parse('2026-12-09T19:00:00Z')
  const sleeping: { ms: number; wake: () => void }[] = []
  const clock: Clock = {
    now: () => now,
    sleep: (ms) =>
      new Promise<void>((resolve) => {
        sleeping.push({
          ms,
          wake: () => {
            now += ms
            resolve()
          },
        })
      }),
  }
  return {
    clock,
    sleeping,
    advance: (ms: number) => {
      now += ms
    },
  }
}

function client(fetchFn: typeof fetch, clock: Clock, overrides: Partial<HttpClientOptions> = {}): HttpClient {
  return new HttpClient({
    name: 'battle.net',
    fetch: fetchFn,
    clock,
    userAgent: 'test',
    intervalMs: 500,
    timeoutMs: 10_000,
    breaker: { threshold: 3, cooldownMs: 60_000, maxCooldownMs: 15 * 60_000 },
    retries: 0,
    retryDelayMs: 0,
    blockedCooldownMs: 30 * 60_000,
    ...overrides,
  })
}

const tick = () => new Promise((resolve) => setTimeout(resolve, 0))

describe('polite HTTP client', () => {
  it('does not send a request that waited for its turn once a 429 opened the circuit', async () => {
    const { clock, sleeping } = heldClock()
    const sent: string[] = []
    let answerFirst: (res: Response) => void = () => {}
    const fetchFn: typeof fetch = (input) => {
      const url = String(input)
      sent.push(url)
      if (url.endsWith('/a')) return new Promise<Response>((resolve) => (answerFirst = resolve))
      return Promise.resolve(jsonResponse({}))
    }
    const http = client(fetchFn, clock)

    const first = http.send('https://eu.api.blizzard.com/a').catch((err: unknown) => err)
    await tick()
    // The second call waits 500 ms behind the first one.
    const second = http.send('https://eu.api.blizzard.com/b').catch((err: unknown) => err)
    await tick()
    expect(sleeping.map((s) => s.ms)).toEqual([500])

    answerFirst(jsonResponse({}, 429, { 'retry-after': '120' }))
    expect(await first).toMatchObject({ kind: 'rate_limited', retryInMs: 120_000 })
    sleeping.shift()?.wake()
    const err = await second
    expect(err).toBeInstanceOf(UpstreamError)
    expect(err).toMatchObject({ kind: 'open' })
    expect(sent).toEqual(['https://eu.api.blizzard.com/a'])
  })

  it('reads a Retry-After date against its own clock', async () => {
    const { clock, advance } = heldClock()
    const at = new Date(clock.now() + 5 * 60_000).toUTCString()
    const http = client(() => Promise.resolve(jsonResponse({}, 429, { 'retry-after': at })), clock, { intervalMs: 0 })
    expect(await http.send('https://eu.api.blizzard.com/a').catch((e: unknown) => e)).toMatchObject({ kind: 'rate_limited' })
    expect(http.breaker.remainingMs()).toBe(5 * 60_000)
    advance(5 * 60_000)
    expect(http.breaker.remainingMs()).toBe(0)
  })

  it('stays away for the block cooldown after a 403', async () => {
    const { clock } = heldClock()
    let calls = 0
    const http = client(
      () => {
        calls += 1
        return Promise.resolve(new Response('<html>Forbidden</html>', { status: 403 }))
      },
      clock,
      { intervalMs: 0 },
    )
    expect(await http.send('https://oauth.battle.net/token', { method: 'POST' }).catch((e: unknown) => e)).toMatchObject({
      kind: 'blocked',
      status: 403,
    })
    expect(http.breaker.remainingMs()).toBe(30 * 60_000)
    expect(await http.send('https://eu.api.blizzard.com/a').catch((e: unknown) => e)).toMatchObject({ kind: 'open' })
    expect(calls).toBe(1)
  })

  it('never queues a request that cannot wait that long: the queue stays bounded, whatever the number of callers', async () => {
    const { clock, sleeping } = heldClock()
    const sent: string[] = []
    const http = client((input) => {
      sent.push(String(input))
      return Promise.resolve(jsonResponse({}))
    }, clock)
    // 100 callers that wait at most 5 s for their turn, 500 ms apart: 11 turns are taken
    // (now, then 0.5 s ... 5 s), the 89 others are refused at once, without a request.
    const calls = Array.from({ length: 100 }, (_, i) => http.send(`https://eu.api.blizzard.com/${i}`, { maxWaitMs: 5_000 }).catch((e: unknown) => e))
    await tick()
    const refused = (await Promise.all(calls.slice(11))).filter((r) => r instanceof UpstreamError && r.kind === 'busy')
    expect(refused).toHaveLength(89)
    expect(sleeping.map((s) => s.ms)).toEqual([500, 1000, 1500, 2000, 2500, 3000, 3500, 4000, 4500, 5000])
    // Refusing is not a failure of the host: the circuit stays closed.
    expect(http.breaker.remainingMs()).toBe(0)
    expect(() => http.throwIfBusy(5_000)).toThrow(UpstreamError)
    expect(() => http.throwIfBusy(5_500)).not.toThrow()
    expect(() => http.throwIfBusy(undefined)).not.toThrow()

    // Background work that sets no limit still queues (one at a time, by design).
    const background = http.send('https://eu.api.blizzard.com/background').catch((e: unknown) => e)
    await tick()
    expect(sleeping.at(-1)?.ms).toBe(5_500)
    for (const s of sleeping.splice(0)) s.wake()
    await Promise.all([...calls.slice(0, 11), background])
    expect(sent).toHaveLength(12)
  })
})
