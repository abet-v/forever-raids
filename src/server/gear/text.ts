// Game text cleanup and small French text helpers.

/**
 * Resolves the escape codes the game leaves in display strings, e.g. a rogue poison's
 * "Instant Poison VI (85 |4Charge:Charges;)" becomes "Instant Poison VI (85 Charges)".
 * - |4singular:plural; agrees with the closest number before it: below 2 takes the singular
 *   (French counts 0 and 1 as singular), otherwise the plural; with no number, the singular.
 * - colours (|cAARRGGBB, |cn...: and |r), textures (|T...|t, |A...|a) are dropped, links
 *   (|H...|h[text]|h) keep their text, |n becomes a space.
 */
export function cleanGameText(raw: string): string {
  const plurals = raw.replace(/\|4([^:;|]*):([^;|]*);/g, (_match, one: string, many: string, offset: number, whole: string) => {
    const before = whole.slice(0, offset)
    const found = /(\d+(?:[.,]\d+)?)\D*$/.exec(before)
    const n = found?.[1] ? Number(found[1].replace(',', '.')) : Number.NaN
    return Number.isNaN(n) || Math.abs(n) < 2 ? one : many
  })
  return plurals
    .replace(/\|c[0-9a-fA-F]{8}/g, '')
    .replace(/\|cn[^:|]*:/g, '')
    .replace(/\|r/g, '')
    .replace(/\|T[^|]*\|t/g, '')
    .replace(/\|A[^|]*\|a/g, '')
    .replace(/\|H[^|]*\|h(.*?)\|h/g, '$1')
    .replace(/\|n/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

/** "Enchanté : Révélation" → "Révélation". Returns null for an empty text. */
export function enchantLabel(displayString: string | null): string | null {
  if (!displayString) return null
  const text = cleanGameText(displayString).replace(/^(?:enchanté|enchanted)\s*:\s*/i, '')
  return text || null
}

const STARTS_WITH_VOWEL = /^[aeiouyhàâäéèêëîïôöùûüÿæœ]/i

/** French "de" with elision: "d’Esteban", "de Sarouelman". */
export function deName(name: string): string {
  return STARTS_WITH_VOWEL.test(name) ? `d’${name}` : `de ${name}`
}

/** French "que" with elision: "qu’Éloïse", "que Sarouelman". */
export function queName(name: string): string {
  return STARTS_WITH_VOWEL.test(name) ? `qu’${name}` : `que ${name}`
}

/** "Esteban Delsol", or the first name alone. */
export function fullName(name: string, surname: string | null | undefined): string {
  return surname ? `${name} ${surname}` : name
}

/** Minutes for a "réessaie dans N min" message, at least 1. */
export function minutesFrom(ms: number): number {
  return Math.max(1, Math.ceil(ms / 60_000))
}
