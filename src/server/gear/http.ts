// Polite HTTP client for the third-party services: requests are spaced out per host, time out,
// and a circuit breaker stops calling a host that rate-limits us or keeps failing. Battle.net
// blocked a site's IP on 2026-11-28 after about 9 requests per second, so this is not optional.

import { HttpError } from '../errors.ts'
import { minutesFrom } from './text.ts'
import type { Clock } from './types.ts'

/** Spaces request starts at least `intervalMs` apart, across every caller sharing it. */
class Pacer {
  private readonly intervalMs: number
  private readonly clock: Clock
  private nextAt = 0

  constructor(intervalMs: number, clock: Clock) {
    this.intervalMs = intervalMs
    this.clock = clock
  }

  /** How long a request asked now would wait for its turn. */
  delayMs(): number {
    return this.intervalMs <= 0 ? 0 : Math.max(0, this.nextAt - this.clock.now())
  }

  /**
   * Waits for the next turn. With maxWaitMs, a turn further away than that is not taken: false
   * at once, and the queue stays as it was (it cannot grow past that wait for such callers).
   */
  async wait(maxWaitMs?: number): Promise<boolean> {
    if (this.intervalMs <= 0) return true
    const now = this.clock.now()
    const at = Math.max(now, this.nextAt)
    if (maxWaitMs != null && at - now > maxWaitMs) return false
    this.nextAt = at + this.intervalMs
    if (at > now) await this.clock.sleep(at - now)
    return true
  }
}

export interface BreakerOptions {
  /** Consecutive failures that open the circuit. */
  threshold: number
  /** First cooldown; it doubles each time the circuit opens again, up to maxCooldownMs. */
  cooldownMs: number
  maxCooldownMs: number
}

const MAX_OPEN_MS = 60 * 60_000

/** Opens after repeated failures (or at once on a rate limit) and fails fast while open. */
export class CircuitBreaker {
  private readonly options: BreakerOptions
  private readonly clock: Clock
  private failures = 0
  private trips = 0
  private openUntil = 0

  constructor(options: BreakerOptions, clock: Clock) {
    this.options = options
    this.clock = clock
  }

  /** Milliseconds before the circuit closes again; 0 when closed. */
  remainingMs(): number {
    return Math.max(0, this.openUntil - this.clock.now())
  }

  success(): void {
    this.failures = 0
    this.trips = 0
  }

  failure(): void {
    this.failures += 1
    if (this.failures >= this.options.threshold) this.trip()
  }

  /** Opens now, for at least `minMs` (a Retry-After, a block), capped at one hour. */
  trip(minMs = 0): void {
    const backoff = Math.min(this.options.cooldownMs * 2 ** this.trips, this.options.maxCooldownMs)
    this.trips += 1
    this.failures = 0
    const wait = Math.max(backoff, Math.min(minMs, MAX_OPEN_MS))
    this.openUntil = Math.max(this.openUntil, this.clock.now() + wait)
  }
}

/** 'busy': our own queue for the host is too long for the caller's maxWaitMs (nothing was sent). */
export type UpstreamFailure = 'timeout' | 'network' | 'server' | 'rate_limited' | 'blocked' | 'open' | 'busy' | 'bad_response'

/** A call that did not get a usable answer. Sources turn it into a French HttpError. */
export class UpstreamError extends Error {
  readonly kind: UpstreamFailure
  readonly host: string
  readonly retryInMs: number
  readonly status: number | null

  constructor(kind: UpstreamFailure, host: string, opts: { retryInMs?: number; status?: number | null; cause?: unknown } = {}) {
    super(`${host}: ${kind}${opts.status ? ` (${opts.status})` : ''}`, { cause: opts.cause })
    this.kind = kind
    this.host = host
    this.retryInMs = opts.retryInMs ?? 0
    this.status = opts.status ?? null
  }
}

export interface HttpClientOptions {
  /** Host label, for logs and errors. */
  name: string
  fetch: typeof fetch
  clock: Clock
  userAgent: string
  /** Gap between request starts. */
  intervalMs: number
  timeoutMs: number
  breaker: BreakerOptions
  /** Extra attempts for GET requests on a 5xx or a network error. */
  retries: number
  /** Backoff before a retry, doubled at each attempt. */
  retryDelayMs: number
  /** A 403 means our IP is blocked (Battle.net, a Cloudflare challenge): open the circuit for this long. */
  blockedCooldownMs?: number
}

export interface HttpResult {
  status: number
  /** Parsed JSON body; undefined when the body is not JSON. */
  body: unknown
}

export interface RequestOptions {
  method?: 'GET' | 'POST'
  headers?: Record<string, string>
  body?: string
  /**
   * Longest wait for a turn (requests to a host are spaced out): a request that would wait
   * longer fails at once with UpstreamError 'busy'. Someone waiting on the answer (a lookup, a
   * search) sets it, so a flood of such requests can never build an endless queue; background
   * work that has nobody waiting may leave it unset.
   */
  maxWaitMs?: number
}

/** Longest wait for a turn of a request someone is waiting on (a lookup, a guild check). */
export const INTERACTIVE_WAIT_MS = 5_000
/** Longest wait for a turn of optional background work (gear of a new character, a manual refresh). */
export const BACKGROUND_WAIT_MS = 30_000

const DEFAULT_RETRY_AFTER_MS = 60_000

function retryAfterMs(res: Response, now: number): number {
  const raw = res.headers.get('retry-after')?.trim()
  if (!raw) return DEFAULT_RETRY_AFTER_MS
  const seconds = Number(raw)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const date = Date.parse(raw)
  return Number.isNaN(date) ? DEFAULT_RETRY_AFTER_MS : Math.max(0, date - now)
}

function isTimeout(err: unknown): boolean {
  const name = typeof err === 'object' && err !== null && 'name' in err ? err.name : null
  return name === 'TimeoutError' || name === 'AbortError'
}

export class HttpClient {
  readonly name: string
  private readonly options: HttpClientOptions
  private readonly pacer: Pacer
  readonly breaker: CircuitBreaker

  constructor(options: HttpClientOptions) {
    this.name = options.name
    this.options = options
    this.pacer = new Pacer(options.intervalMs, options.clock)
    this.breaker = new CircuitBreaker(options.breaker, options.clock)
  }

  /**
   * Sends a request and returns any status below 500 (except 429, and 403 when it means a
   * block) with its JSON body, for the caller to interpret. Everything else throws
   * UpstreamError.
   */
  async send(url: string, req: RequestOptions = {}): Promise<HttpResult> {
    const method = req.method ?? 'GET'
    const attempts = method === 'GET' ? 1 + this.options.retries : 1
    for (let attempt = 1; ; attempt++) {
      this.throwIfOpen()
      if (!(await this.pacer.wait(req.maxWaitMs))) throw new UpstreamError('busy', this.name, { retryInMs: this.pacer.delayMs() })
      // The circuit may have opened while this request waited for its turn (a 429 on another call).
      this.throwIfOpen()
      let res: Response
      let text: string
      try {
        res = await this.options.fetch(url, {
          method,
          headers: { 'User-Agent': this.options.userAgent, Accept: 'application/json', ...req.headers },
          body: req.body,
          signal: AbortSignal.timeout(this.options.timeoutMs),
        })
        text = await res.text()
      } catch (err) {
        this.breaker.failure()
        const kind = isTimeout(err) ? 'timeout' : 'network'
        // A timeout is not retried: the host is slow and a retry would double the wait.
        if (kind === 'network' && attempt < attempts && this.breaker.remainingMs() === 0) {
          await this.options.clock.sleep(this.options.retryDelayMs * 2 ** (attempt - 1))
          continue
        }
        throw new UpstreamError(kind, this.name, { cause: err })
      }
      if (res.status === 429) {
        const wait = retryAfterMs(res, this.options.clock.now())
        this.breaker.trip(wait)
        throw new UpstreamError('rate_limited', this.name, { status: 429, retryInMs: this.breaker.remainingMs() })
      }
      if (res.status === 403 && this.options.blockedCooldownMs) {
        this.breaker.trip(this.options.blockedCooldownMs)
        throw new UpstreamError('blocked', this.name, { status: 403, retryInMs: this.breaker.remainingMs() })
      }
      if (res.status >= 500) {
        this.breaker.failure()
        if (attempt < attempts && this.breaker.remainingMs() === 0) {
          await this.options.clock.sleep(this.options.retryDelayMs * 2 ** (attempt - 1))
          continue
        }
        throw new UpstreamError('server', this.name, { status: res.status })
      }
      this.breaker.success()
      let body: unknown
      try {
        body = text ? JSON.parse(text) : undefined
      } catch {
        body = undefined
      }
      return { status: res.status, body }
    }
  }

  /**
   * Throws UpstreamError 'busy' when a request asked now would wait longer than maxWaitMs for
   * its turn, for a caller with other work to do first (a token request). Not a failure of the
   * host: the circuit breaker is left alone, as in send().
   */
  throwIfBusy(maxWaitMs: number | undefined): void {
    const delay = this.pacer.delayMs()
    if (maxWaitMs != null && delay > maxWaitMs) throw new UpstreamError('busy', this.name, { retryInMs: delay })
  }

  private throwIfOpen(): void {
    const open = this.breaker.remainingMs()
    if (open > 0) throw new UpstreamError('open', this.name, { retryInMs: open })
  }
}

/**
 * French HttpError for a failed call. `label` names the service in a sentence
 * ("L’armurerie de Blizzard", "Raider.IO"); codes start with `prefix`.
 */
export function upstreamHttpError(err: UpstreamError, label: string, prefix: string): HttpError {
  const minutes = minutesFrom(err.retryInMs)
  switch (err.kind) {
    case 'timeout':
      return new HttpError(504, `${prefix}_timeout`, `${label} met trop de temps à répondre. Réessaie dans quelques minutes.`)
    case 'rate_limited':
      return new HttpError(503, `${prefix}_busy`, `${label} nous demande de ralentir. Réessaie dans ${minutes} min.`)
    case 'blocked':
      return new HttpError(503, `${prefix}_blocked`, `${label} refuse nos requêtes pour le moment. Réessaie dans ${minutes} min.`)
    case 'open':
      return new HttpError(503, `${prefix}_busy`, `${label} est indisponible pour le moment. Réessaie dans ${minutes} min.`)
    case 'busy':
      // Our own queue, not the host: the host is not said to be overloaded.
      return new HttpError(503, `${prefix}_busy`, `${label} : trop de demandes en attente, réessaie dans une minute.`)
    case 'bad_response':
      return new HttpError(502, `${prefix}_bad_response`, `${label} a renvoyé une réponse inattendue`)
    case 'network':
    case 'server':
      return new HttpError(502, `${prefix}_unavailable`, `${label} ne répond pas pour le moment. Réessaie dans quelques minutes.`)
  }
}
