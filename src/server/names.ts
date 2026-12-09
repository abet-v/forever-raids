// Character name handling. WoW names are letters only; the game capitalises the first
// letter and lower-cases the rest. Forever characters also have a surname.

const NAME_RE = /^\p{L}{2,24}$/u

/** "sAROUELMAN " → "Sarouelman". Returns null when the value is not a valid name. */
export function normalizeName(raw: string | null | undefined): string | null {
  if (raw == null) return null
  const trimmed = raw.normalize('NFC').trim()
  if (!NAME_RE.test(trimmed)) return null
  const lower = trimmed.toLocaleLowerCase('fr-FR')
  return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1)
}

/** Unique key used to detect duplicates: "sarouelman" or "sarouelman-lebabos". */
export function nameKey(name: string, surname: string | null | undefined): string {
  const n = name.normalize('NFC').trim().toLocaleLowerCase('fr-FR')
  const s = surname?.normalize('NFC').trim().toLocaleLowerCase('fr-FR')
  return s ? `${n}-${s}` : n
}

/**
 * Splits user input such as "Sarouelman Lebabos", "Sarouelman-Lebabos" or "Sarouelman"
 * into a normalized name and optional surname. Returns null when invalid.
 */
export function parseFullName(raw: string): { name: string; surname: string | null } | null {
  const parts = raw.normalize('NFC').trim().split(/[\s\-_.]+/).filter(Boolean)
  if (parts.length === 0 || parts.length > 2) return null
  const name = normalizeName(parts[0])
  if (!name) return null
  if (parts.length === 1) return { name, surname: null }
  const surname = normalizeName(parts[1])
  return surname ? { name, surname } : null
}

export function displayName(c: { name: string; surname: string | null }): string {
  return c.surname ? `${c.name} ${c.surname}` : c.name
}
