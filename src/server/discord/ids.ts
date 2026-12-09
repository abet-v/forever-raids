// custom_id of every button, select and modal the bot sends. Buttons on announcements outlive
// restarts, so they carry everything needed to handle a click:
// "fr:<kind>:<raidId>[:<status>[:<first name>:<surname>]]".

import { SIGNUP_STATUSES, type SignupStatus } from '../../shared/types.ts'
import { normalizeName } from '../names.ts'

export type CustomId =
  /** Status button of an announcement. */
  | { kind: 'status'; raidId: number; status: SignupStatus }
  /** "Perso / spé" button of an announcement. */
  | { kind: 'manage'; raidId: number }
  /** Modal for a member without a linked character; status null only links or creates the character. */
  | { kind: 'newCharacter'; raidId: number; status: SignupStatus | null }
  /** Modal asking a late player when they will arrive. */
  | { kind: 'late'; raidId: number }
  /** Select of the confirmation: play another of my characters. */
  | { kind: 'switchCharacter'; raidId: number }
  /** Select of the confirmation: spec played in this raid. */
  | { kind: 'raidSpec'; raidId: number }
  /**
   * Button under the answer to the new-character modal when the armory did not give the class:
   * the modal again, with the names typed (letters only, so they never contain the separator).
   */
  | { kind: 'newCharacterRetry'; raidId: number; status: SignupStatus | null; name: string; surname: string | null }

const PREFIX = 'fr'
const NO_STATUS = '-'

const KIND_CODES = {
  status: 's',
  manage: 'm',
  newCharacter: 'n',
  late: 'l',
  switchCharacter: 'c',
  raidSpec: 'p',
  newCharacterRetry: 'r',
} as const satisfies Record<CustomId['kind'], string>

/** Discord's limit on custom_id. */
export const CUSTOM_ID_MAX = 100

export function encodeCustomId(id: CustomId): string {
  const base = `${PREFIX}:${KIND_CODES[id.kind]}:${id.raidId}`
  if (id.kind === 'status') return `${base}:${id.status}`
  if (id.kind === 'newCharacter') return `${base}:${id.status ?? NO_STATUS}`
  if (id.kind === 'newCharacterRetry') return `${base}:${id.status ?? NO_STATUS}:${id.name}:${id.surname ?? NO_STATUS}`
  return base
}

function parseRaidId(raw: string | undefined): number | null {
  if (!raw || !/^[1-9]\d{0,9}$/.test(raw)) return null
  const n = Number(raw)
  return Number.isSafeInteger(n) ? n : null
}

function parseStatus(raw: string | undefined): SignupStatus | null {
  return SIGNUP_STATUSES.find((s) => s === raw) ?? null
}

/** Returns null for ids the bot did not produce (or produced by an incompatible version). */
export function decodeCustomId(value: string): CustomId | null {
  const parts = value.split(':')
  if (parts[0] !== PREFIX) return null
  const raidId = parseRaidId(parts[2])
  if (raidId == null) return null
  const extra = parts[3]
  switch (parts[1]) {
    case KIND_CODES.status: {
      const status = parseStatus(extra)
      return status && parts.length === 4 ? { kind: 'status', raidId, status } : null
    }
    case KIND_CODES.newCharacter: {
      if (parts.length !== 4) return null
      if (extra === NO_STATUS) return { kind: 'newCharacter', raidId, status: null }
      const status = parseStatus(extra)
      return status ? { kind: 'newCharacter', raidId, status } : null
    }
    case KIND_CODES.manage:
      return parts.length === 3 ? { kind: 'manage', raidId } : null
    case KIND_CODES.late:
      return parts.length === 3 ? { kind: 'late', raidId } : null
    case KIND_CODES.switchCharacter:
      return parts.length === 3 ? { kind: 'switchCharacter', raidId } : null
    case KIND_CODES.raidSpec:
      return parts.length === 3 ? { kind: 'raidSpec', raidId } : null
    case KIND_CODES.newCharacterRetry: {
      if (parts.length !== 6) return null
      const status = extra === NO_STATUS ? null : parseStatus(extra)
      if (extra !== NO_STATUS && !status) return null
      const name = normalizeName(parts[4])
      const surname = parts[5] === NO_STATUS ? null : normalizeName(parts[5])
      if (!name || (parts[5] !== NO_STATUS && !surname)) return null
      return { kind: 'newCharacterRetry', raidId, status, name, surname }
    }
    default:
      return null
  }
}
