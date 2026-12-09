// The add-on's loot code (/butin export): decoding, leniency for Lua-written JSON, refusals.

import { describe, expect, it } from 'vitest'
import { decodeLootCode, encodeLootCode, LOOT_CODE_PREFIX } from '../../src/server/loot/code.ts'
import { ValidationError } from '../../src/server/errors.ts'
import { award, sampleSession, START } from './fixtures/loot.ts'

function errorOf(fn: () => unknown): string {
  try {
    fn()
  } catch (err) {
    expect(err).toBeInstanceOf(ValidationError)
    return (err as Error).message
  }
  throw new Error('no error thrown')
}

describe('decodeLootCode', () => {
  it('reads a code from the add-on', () => {
    const code = encodeLootCode(sampleSession())
    expect(code.startsWith(LOOT_CODE_PREFIX)).toBe(true)
    expect(code).not.toMatch(/[+/=]/)
    const data = decodeLootCode(code)
    expect(data).toEqual(sampleSession())
    expect(data.awards[1]!.kind).toBe('ms')
    expect(data.zone.name).toBe('Cœur du Magma')
  })

  it('accepts standard base64 with padding, line breaks and words around the code', () => {
    const json = JSON.stringify(sampleSession({ exportedBy: 'Ÿvaine ?>>' }))
    const b64 = Buffer.from(json, 'utf8').toString('base64')
    expect(b64).toMatch(/[+/]/)
    const wrapped = `Voici le code :\n${LOOT_CODE_PREFIX}${b64.slice(0, 40)}\n  ${b64.slice(40)}\n merci !`
    expect(decodeLootCode(wrapped).exportedBy).toBe('Ÿvaine ?>>')
    // Words after an unpadded code, and a prefix cut by a line break.
    const code = encodeLootCode(sampleSession())
    expect(decodeLootCode(`${code} merci les gars`).id).toBe('k3f9a2c71b')
    expect(decodeLootCode(`!FR\nL1!${code.slice(6)}\n`).id).toBe('k3f9a2c71b')
  })

  it('forgives what a Lua encoder does: {} for empty lists, missing keys, 0/1 booleans, unknown kinds', () => {
    const award = {
      uid: 'k3f9a2c71b-7',
      item: 19019,
      player: 'Bran',
      kind: 'greed',
      traded: 0,
    }
    const data = decodeLootCode(
      encodeLootCode({
        v: 1,
        id: 'k3f9a2c71b',
        startedAt: START,
        zone: { name: 'Hyjal' },
        players: [{ name: 'Bran', class: 'WARRIOR' }, ['Alicia']],
        bosses: {},
        reserves: {},
        awards: [award],
      }),
    )
    expect(data.endedAt).toBeNull()
    expect(data.zone).toEqual({ name: 'Hyjal', instanceId: null, size: null })
    expect(data.players).toEqual([
      ['Bran', 'WARRIOR'],
      ['Alicia', ''],
    ])
    expect(data.bosses).toEqual([])
    expect(data.reserves).toEqual([])
    expect(data.awards[0]).toEqual({
      uid: 'k3f9a2c71b-7',
      item: 19019,
      itemString: '',
      name: '',
      quality: null,
      ilvl: 0,
      player: 'Bran',
      class: '',
      kind: 'free',
      roll: null,
      boss: null,
      bossName: '',
      // No time: the session's start.
      at: START,
      by: '',
      traded: false,
      note: '',
    })
  })

  it('cuts long texts instead of refusing them, and drops control characters', () => {
    const long = 'x'.repeat(500)
    const data = decodeLootCode(
      encodeLootCode(sampleSession({ exportedBy: `A\u0007B`, awards: [award(1, { note: long })] })),
    )
    expect(data.exportedBy).toBe('A B')
    expect(data.awards[0]!.note).toHaveLength(200)
  })

  it('merges a player listed twice', () => {
    const data = decodeLootCode(
      encodeLootCode(sampleSession({ players: [['Bran Dur', 'WARRIOR'], ['bran dur', 'WARRIOR'], ['Alicia', 'PRIEST']] })),
    )
    expect(data.players.map((p) => p[0])).toEqual(['Bran Dur', 'Alicia'])
  })

  it('says what is wrong with something else pasted', () => {
    expect(errorOf(() => decodeLootCode(''))).toMatch(/commence par !FRL1!/)
    expect(errorOf(() => decodeLootCode('bonjour'))).toMatch(/commence par !FRL1!/)
    expect(errorOf(() => decodeLootCode('!FR1!eyJ2IjoxfQ'))).toMatch(/celui du stuff/)
    expect(errorOf(() => decodeLootCode(`!FRL2!${Buffer.from('{}').toString('base64url')}`))).toMatch(/version plus récente/)
    expect(errorOf(() => decodeLootCode(encodeLootCode(sampleSession({ v: 2 }))))).toMatch(/version plus récente/)
  })

  it('refuses a damaged or cut code', () => {
    const code = encodeLootCode(sampleSession())
    expect(errorOf(() => decodeLootCode(code.slice(0, code.length - 30)))).toMatch(/illisible ou incomplet/)
    expect(errorOf(() => decodeLootCode('!FRL1!'))).toMatch(/illisible ou incomplet/)
    expect(errorOf(() => decodeLootCode('!FRL1!a'))).toMatch(/illisible ou incomplet/)
    expect(errorOf(() => decodeLootCode(`!FRL1!${Buffer.from('[1,2]').toString('base64url')}`))).toMatch(/incomplet ou abîmé/)
    // Not UTF-8.
    expect(errorOf(() => decodeLootCode(`!FRL1!${Buffer.from([0xff, 0xfe, 0x7b]).toString('base64url')}`))).toMatch(
      /illisible ou incomplet/,
    )
  })

  it('names the field that breaks the schema', () => {
    const noUid = sampleSession({ awards: [award(1, { uid: undefined })] })
    expect(errorOf(() => decodeLootCode(encodeLootCode(noUid)))).toMatch(/champ awards\.0\.uid/)
    expect(errorOf(() => decodeLootCode(encodeLootCode(sampleSession({ id: 'abc' }))))).toMatch(/champ id/)
    expect(errorOf(() => decodeLootCode(encodeLootCode(sampleSession({ startedAt: 'hier' }))))).toMatch(/champ startedAt/)
    const badQuality = sampleSession({ awards: [award(1, { quality: 9 })] })
    expect(errorOf(() => decodeLootCode(encodeLootCode(badQuality)))).toMatch(/champ awards\.0\.quality/)
    const noItem = sampleSession({ awards: [award(1, { item: 0 })] })
    expect(errorOf(() => decodeLootCode(encodeLootCode(noItem)))).toMatch(/champ awards\.0\.item/)
    const noPlayer = sampleSession({ awards: [award(1, { player: '  ' })] })
    expect(errorOf(() => decodeLootCode(encodeLootCode(noPlayer)))).toMatch(/champ awards\.0\.player/)
  })

  it('refuses an award listed twice and oversized lists', () => {
    expect(errorOf(() => decodeLootCode(encodeLootCode(sampleSession({ awards: [award(1), award(1)] }))))).toMatch(/deux fois/)
    const players = Array.from({ length: 201 }, (_, i) => [`Joueur${String.fromCharCode(97 + (i % 26))}${i}`, 'MAGE'])
    expect(errorOf(() => decodeLootCode(encodeLootCode(sampleSession({ players }))))).toMatch(/champ players/)
  })
})
