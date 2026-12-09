// Small French text helpers for the site. The server keeps its own copy in
// src/server/gear/text.ts.

/** A vowel or a mute h: French elides the word before it ("d’Orwen", "d’Hélène"). */
const STARTS_WITH_VOWEL = /^[aeiouyhàâäéèêëîïôöùûüÿæœ]/i

/** True when "de" (or "que", "le"...) loses its vowel before this word. */
export function elides(word: string): boolean {
  return STARTS_WITH_VOWEL.test(word)
}

/** French "de" with elision: "d’Orwen", "de Sarouelman". */
export function deName(name: string): string {
  return elides(name) ? `d’${name}` : `de ${name}`
}
