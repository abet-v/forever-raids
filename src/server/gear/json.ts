// Lenient readers for third-party JSON (Battle.net, Raider.IO, Wowhead). A field that is
// missing or has an unexpected type reads as null, so one odd value never breaks a refresh.

export type JsonObject = Record<string, unknown>

export function isObject(v: unknown): v is JsonObject {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/** Follows a path of keys; any missing step gives undefined. */
export function at(v: unknown, ...path: string[]): unknown {
  let cur = v
  for (const key of path) {
    if (!isObject(cur)) return undefined
    cur = cur[key]
  }
  return cur
}

export function num(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

/** A positive integer (ids, levels), else null. */
export function posInt(v: unknown): number | null {
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : num(v)
  return n != null && Number.isInteger(n) && n > 0 ? n : null
}

export function str(v: unknown): string | null {
  if (typeof v !== 'string') return null
  const t = v.trim()
  return t ? t : null
}

export function arr(v: unknown): unknown[] {
  return Array.isArray(v) ? v : []
}

export function intList(v: unknown): number[] {
  return arr(v)
    .map(posInt)
    .filter((n): n is number => n != null)
}
