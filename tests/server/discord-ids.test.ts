import { describe, expect, it } from 'vitest'
import { decodeCustomId, encodeCustomId, type CustomId } from '../../src/server/discord/ids.ts'
import { SIGNUP_STATUSES } from '../../src/shared/types.ts'

describe('discord custom ids', () => {
  const samples: CustomId[] = [
    ...SIGNUP_STATUSES.map((status) => ({ kind: 'status' as const, raidId: 42, status })),
    { kind: 'manage', raidId: 42 },
    { kind: 'newCharacter', raidId: 7, status: 'late' },
    { kind: 'newCharacter', raidId: 7, status: null },
    { kind: 'late', raidId: 1 },
    { kind: 'switchCharacter', raidId: 2147483647 },
    { kind: 'raidSpec', raidId: 9_999_999_999 },
    { kind: 'newCharacterRetry', raidId: 7, status: 'late', name: 'Ysolde', surname: 'Brisetempête' },
    { kind: 'newCharacterRetry', raidId: 7, status: null, name: 'Ombeline', surname: null },
  ]

  it('round-trips every kind', () => {
    for (const id of samples) expect(decodeCustomId(encodeCustomId(id))).toEqual(id)
  })

  it('stays short and unique per message', () => {
    const encoded = samples.map(encodeCustomId)
    for (const value of encoded) expect(value.length).toBeLessThanOrEqual(100)
    expect(encodeCustomId({ kind: 'status', raidId: 12, status: 'confirmed' })).toBe('fr:s:12:confirmed')
    const buttons = SIGNUP_STATUSES.map((status) => encodeCustomId({ kind: 'status', raidId: 3, status }))
    expect(new Set([...buttons, encodeCustomId({ kind: 'manage', raidId: 3 })]).size).toBe(6)
  })

  it('carries the names typed back to the new-character modal, within Discord’s 100 characters', () => {
    const longest = encodeCustomId({
      kind: 'newCharacterRetry',
      raidId: 9_999_999_999,
      status: 'tentative',
      name: 'Aaaaaaaaaaaaaaaaaaaaaaaa',
      surname: 'Éééééééééééééééééééééééé',
    })
    expect(longest.length).toBeLessThanOrEqual(100)
    expect(decodeCustomId(longest)).toMatchObject({ name: 'Aaaaaaaaaaaaaaaaaaaaaaaa', surname: 'Éééééééééééééééééééééééé' })
    // Names are read back normalized, as the modal would have parsed them.
    expect(decodeCustomId('fr:r:3:-:ysolde:BRISETEMPÊTE')).toEqual({
      kind: 'newCharacterRetry',
      raidId: 3,
      status: null,
      name: 'Ysolde',
      surname: 'Brisetempête',
    })
  })

  it('rejects ids it did not produce', () => {
    for (const value of [
      '',
      'raid:1:confirmed',
      'fr:s:1',
      'fr:s:1:maybe',
      'fr:s:0:confirmed',
      'fr:s:-1:confirmed',
      'fr:s:01:confirmed',
      'fr:s:1.5:confirmed',
      'fr:s:abc:confirmed',
      'fr:s:1:confirmed:extra',
      'fr:m:1:extra',
      'fr:n:1',
      'fr:n:1:nope',
      'fr:x:1',
      'fr:s:99999999999:confirmed',
      'fr:r:1:late:Ysolde',
      'fr:r:1:late:Ysolde:Brise:tempête',
      'fr:r:1:maybe:Ysolde:Brisetempête',
      'fr:r:1:late:Ys0lde:Brisetempête',
      'fr:r:1:late:Y:Brisetempête',
      'fr:r:1:late:Ysolde:',
    ])
      expect(decodeCustomId(value), value).toBeNull()
  })
})
