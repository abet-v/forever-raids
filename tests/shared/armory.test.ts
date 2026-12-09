import { describe, expect, it } from 'vitest'
import { raiderIoRealm, raiderIoUrl } from '../../src/shared/armory.ts'

describe('Raider.IO links', () => {
  it('uses Raider.IO’s own realm slugs for the roleplay rulesets', () => {
    expect(raiderIoRealm('normal')).toBe('normal')
    expect(raiderIoRealm('pvp')).toBe('pvp')
    expect(raiderIoRealm('roleplay')).toBe('rp')
    expect(raiderIoRealm(' Roleplay-PvP ')).toBe('pvp-rp')
    expect(raiderIoUrl('Mélusine', 'Ardent', 'eu', 'roleplay')).toBe('https://forever.raiderio.com/characters/eu/rp/M%C3%A9lusine%20Ardent')
    expect(raiderIoUrl('Mélusine', 'Ardent')).toBe('https://forever.raiderio.com/characters/eu/normal/M%C3%A9lusine%20Ardent')
    expect(raiderIoUrl('Mélusine', null)).toBeNull()
  })
})
