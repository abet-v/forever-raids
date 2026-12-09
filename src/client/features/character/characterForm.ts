// Character form rules, mirrored from the server (src/server/names.ts) so mistakes show up
// before the request: names are letters only, 2 to 24 of them, capitalised like the game does.

import { DEFAULT_SPEC, specBelongsTo } from '../../../shared/game/specs.ts'
import type { Character, ClassKey, SpecKey } from '../../../shared/types.ts'
import type { CharacterPatchInput } from '../../api.ts'

const NAME_RE = /^\p{L}{2,24}$/u

/** "jAINA" → "Jaina"; null when not a valid name part. */
export function normalizeNamePart(raw: string): string | null {
  const trimmed = raw.normalize('NFC').trim()
  if (!NAME_RE.test(trimmed)) return null
  const lower = trimmed.toLocaleLowerCase('fr-FR')
  return lower.charAt(0).toLocaleUpperCase('fr-FR') + lower.slice(1)
}

export type ParsedName = { ok: true; name: string; surname: string | null } | { ok: false; field: 'name' | 'surname'; error: string }

/**
 * Reads the first-name and surname fields. When the surname is empty and the first field
 * holds two words ("Jaina Portvaillant"), they are split.
 */
export function parseCharacterName(nameRaw: string, surnameRaw: string): ParsedName {
  let first = nameRaw.normalize('NFC').trim()
  let last = surnameRaw.normalize('NFC').trim()
  if (!first) return { ok: false, field: 'name', error: 'Indique le prénom du perso.' }
  if (!last) {
    const parts = first.split(/[\s\-_.]+/).filter(Boolean)
    if (parts.length > 2) return { ok: false, field: 'name', error: 'Un prénom et un nom, pas plus.' }
    if (parts.length === 2) {
      first = parts[0]!
      last = parts[1]!
    }
  }
  const name = normalizeNamePart(first)
  if (!name) return { ok: false, field: 'name', error: 'Le prénom : 2 à 24 lettres, sans espace ni chiffre.' }
  if (!last) return { ok: true, name, surname: null }
  const surname = normalizeNamePart(last)
  if (!surname) return { ok: false, field: 'surname', error: 'Le nom : 2 à 24 lettres, sans espace ni chiffre.' }
  return { ok: true, name, surname }
}

export interface ClassSpecValue {
  cls: ClassKey
  spec: SpecKey
  offspec: SpecKey | null
}

/** Applies a class change: default spec of the new class, no offspec. */
export function withClass(value: ClassSpecValue, cls: ClassKey): ClassSpecValue {
  if (cls === value.cls) return value
  return { cls, spec: DEFAULT_SPEC[cls], offspec: null }
}

/** Applies a main-spec change; an offspec equal to the new main spec is dropped. */
export function withSpec(value: ClassSpecValue, spec: SpecKey): ClassSpecValue {
  return { ...value, spec, offspec: value.offspec === spec ? null : value.offspec }
}

export interface CharacterFormValues extends ClassSpecValue {
  name: string
  surname: string
  note: string
}

/** Form fields of a character as the server has it. */
export function formValues(c: Pick<Character, 'name' | 'surname' | 'class' | 'spec' | 'offspec' | 'note'>): CharacterFormValues {
  return { name: c.name, surname: c.surname ?? '', cls: c.class, spec: c.spec, offspec: c.offspec, note: c.note ?? '' }
}

function sameClassSpec(a: ClassSpecValue, b: ClassSpecValue): boolean {
  return a.cls === b.cls && a.spec === b.spec && a.offspec === b.offspec
}

/**
 * Brings a form being edited in line with a newer copy of the character (someone else saved):
 * fields the user left alone take the new server values, fields they edited keep theirs.
 * Class, spec and offspec move together, so they always stay consistent.
 */
export function rebaseForm(
  values: CharacterFormValues,
  base: CharacterFormValues,
  server: CharacterFormValues,
): CharacterFormValues {
  const pick = (key: 'name' | 'surname' | 'note') => (values[key] === base[key] ? server[key] : values[key])
  const specs = sameClassSpec(values, base) ? server : values
  return { name: pick('name'), surname: pick('surname'), note: pick('note'), cls: specs.cls, spec: specs.spec, offspec: specs.offspec }
}

export type PatchResult = { ok: true; patch: CharacterPatchInput } | { ok: false; field: 'name' | 'surname' | 'spec'; error: string }

/** Only the fields that changed. A class change always carries its spec and offspec. */
export function buildCharacterPatch(
  current: Pick<Character, 'name' | 'surname' | 'class' | 'spec' | 'offspec' | 'note'>,
  form: CharacterFormValues,
): PatchResult {
  const parsed = parseCharacterName(form.name, form.surname)
  if (!parsed.ok) return parsed
  if (!specBelongsTo(form.spec, form.cls)) return { ok: false, field: 'spec', error: 'Choisis une spé de cette classe.' }
  const offspec = form.offspec && form.offspec !== form.spec && specBelongsTo(form.offspec, form.cls) ? form.offspec : null
  const patch: CharacterPatchInput = {}
  if (parsed.name !== current.name) patch.name = parsed.name
  if (parsed.surname !== current.surname) patch.surname = parsed.surname
  if (form.cls !== current.class) {
    patch.class = form.cls
    patch.spec = form.spec
    patch.offspec = offspec
  } else {
    if (form.spec !== current.spec) patch.spec = form.spec
    if (offspec !== current.offspec) patch.offspec = offspec
  }
  const note = form.note.trim() || null
  if (note !== (current.note ?? null)) patch.note = note
  return { ok: true, patch }
}
