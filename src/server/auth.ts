import crypto from 'node:crypto'
import type { Context, MiddlewareHandler } from 'hono'
import { getCookie, setCookie, deleteCookie } from 'hono/cookie'
import { ForbiddenError, UnauthorizedError } from './errors.ts'
import type { SessionRole } from '../shared/types.ts'

export const SESSION_COOKIE = 'fr_session'
const OFFICER_TTL_S = 60 * 60 * 24 * 30 // 30 days
const MEMBER_TTL_S = 60 * 60 * 24 * 365 // 1 year

interface SessionPayload {
  role: SessionRole
  exp: number
}

export interface Auth {
  sign(role: SessionRole): { value: string; maxAge: number }
  verify(token: string | undefined): SessionRole | null
  /** Constant-time password check; returns the role it grants, or null. */
  checkPassword(password: string): SessionRole | null
  officerEnabled: boolean
  memberCodeRequired: boolean
}

function b64url(buf: Buffer | string): string {
  return Buffer.from(buf).toString('base64url')
}

function safeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a).digest()
  const hb = crypto.createHash('sha256').update(b).digest()
  return crypto.timingSafeEqual(ha, hb)
}

export function createAuth(opts: { secret: string; officerPassword: string | null; memberCode: string | null }): Auth {
  // Each role's MAC key is derived from the credential that grants it: changing
  // OFFICER_PASSWORD logs officers out, changing MEMBER_CODE logs members out, and changing
  // SESSION_SECRET logs everyone out.
  const keyFor = (role: SessionRole) =>
    crypto
      .createHmac('sha256', opts.secret)
      .update(`${role}:${(role === 'officer' ? opts.officerPassword : opts.memberCode) ?? ''}`)
      .digest()
  const mac = (role: SessionRole, data: string) => crypto.createHmac('sha256', keyFor(role)).update(data).digest('base64url')
  return {
    officerEnabled: opts.officerPassword != null,
    memberCodeRequired: opts.memberCode != null,
    sign(role) {
      const maxAge = role === 'officer' ? OFFICER_TTL_S : MEMBER_TTL_S
      const payload: SessionPayload = { role, exp: Math.floor(Date.now() / 1000) + maxAge }
      const body = b64url(JSON.stringify(payload))
      return { value: `${body}.${mac(role, body)}`, maxAge }
    },
    verify(token) {
      if (!token) return null
      const dot = token.indexOf('.')
      if (dot <= 0) return null
      const body = token.slice(0, dot)
      const sig = token.slice(dot + 1)
      let payload: SessionPayload
      try {
        payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as SessionPayload
      } catch {
        return null
      }
      if (payload?.role !== 'officer' && payload?.role !== 'member') return null
      // A role whose credential is gone grants nothing.
      if (payload.role === 'officer' && !opts.officerPassword) return null
      if (!safeEqual(sig, mac(payload.role, body))) return null
      if (typeof payload.exp !== 'number' || payload.exp * 1000 < Date.now()) return null
      return payload.role
    },
    checkPassword(password) {
      if (opts.officerPassword && safeEqual(password, opts.officerPassword)) return 'officer'
      if (opts.memberCode && safeEqual(password, opts.memberCode)) return 'member'
      return null
    },
  }
}

export type AppVariables = {
  role: SessionRole | null
}

export type AppEnv = { Variables: AppVariables }

/** Reads the session cookie into c.var.role. */
export function sessionMiddleware(auth: Auth): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    c.set('role', auth.verify(getCookie(c, SESSION_COOKIE)))
    await next()
  }
}

export function setSession(c: Context, auth: Auth, role: SessionRole, secure: boolean): void {
  const { value, maxAge } = auth.sign(role)
  setCookie(c, SESSION_COOKIE, value, { httpOnly: true, secure, sameSite: 'Lax', path: '/', maxAge })
}

export function clearSession(c: Context): void {
  deleteCookie(c, SESSION_COOKIE, { path: '/' })
}

export function isOfficer(c: Context<AppEnv>): boolean {
  return c.var.role === 'officer'
}

/** Guard for officer-only routes. */
export function requireOfficer(): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (c.var.role !== 'officer') throw new ForbiddenError()
    await next()
  }
}

/** When a member code is configured, every API call except login/config needs a session. */
export function requireMember(auth: Auth): MiddlewareHandler<AppEnv> {
  return async (c, next) => {
    if (auth.memberCodeRequired && c.var.role == null) throw new UnauthorizedError('Code de guilde requis')
    await next()
  }
}

/** Actor string recorded in the audit log. */
export function actorOf(c: Context<AppEnv>, claimed?: string | null): string {
  const base = c.var.role === 'officer' ? 'officer' : 'web'
  return claimed ? `${base}:${claimed.slice(0, 40)}` : base
}

/**
 * Rate-limit key of a client address. An IPv6 client can rotate through the 2^64 addresses of
 * its /64, so IPv6 addresses count per /64 network.
 */
export function loginKey(ip: string): string {
  if (!ip.includes(':')) return ip
  const [head = '', tail = ''] = ip.split('::')
  const h = head ? head.split(':') : []
  const tl = tail ? tail.split(':') : []
  const groups = ip.includes('::') ? [...h, ...Array<string>(Math.max(0, 8 - h.length - tl.length)).fill('0'), ...tl] : h
  return `${groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, '')).join(':')}::/64`
}

/** Fixed-window rate limiter. Expired windows are pruned on a timer, not on every call. */
export function createRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; reset: number }>()
  const prune = setInterval(() => {
    const now = Date.now()
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k)
  }, windowMs)
  prune.unref()
  return (key: string): boolean => {
    const now = Date.now()
    const cur = hits.get(key)
    if (!cur || cur.reset < now) {
      hits.set(key, { count: 1, reset: now + windowMs })
      return true
    }
    cur.count += 1
    return cur.count <= limit
  }
}
