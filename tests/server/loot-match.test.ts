// Tying what the add-on saw in game to the site: winners to roster characters, boss and zone
// names to the raid's instance.

import { describe, expect, it } from 'vitest'
import {
  classToken,
  displayPlayerName,
  matchBoss,
  matchCharacter,
  matchContext,
  playerKey,
  zoneMatches,
} from '../../src/server/loot/match.ts'
import { testRepo } from './fixtures/gear/helpers.ts'

function roster() {
  const repo = testRepo()
  const sarou = repo.createCharacter({ name: 'Sarouelman', surname: 'Lebabos', class: 'SHAMAN', spec: 'rsham' })
  const brisecorne = repo.createCharacter({ name: 'Alicia', surname: 'Brisecorne', class: 'PRIEST', spec: 'disc' })
  const lamebrune = repo.createCharacter({ name: 'Alicia', surname: 'Lamebrune', class: 'MAGE', spec: 'frost' })
  // Saved before the site asked for surnames.
  const bran = repo.createCharacter({ name: 'Bran', class: 'WARRIOR', spec: 'prot' })
  const kael = repo.createCharacter({ name: 'Kael', surname: 'Vieux', class: 'MAGE', spec: 'fire' })
  repo.updateCharacter(kael.id, { archived: true })
  return { repo, sarou, brisecorne, lamebrune, bran, kael, all: repo.listAllCharacters() }
}

describe('matchCharacter', () => {
  it('finds a full name in the game form, the link form or any case', () => {
    const r = roster()
    const ctx = matchContext(r.all)
    expect(matchCharacter('Sarouelman Lebabos', 'SHAMAN', ctx)?.id).toBe(r.sarou.id)
    expect(matchCharacter('Sarouelman-Lebabos', null, ctx)?.id).toBe(r.sarou.id)
    expect(matchCharacter('  sarouelman   LEBABOS ', '', ctx)?.id).toBe(r.sarou.id)
    expect(matchCharacter('Alicia-Lamebrune', 'PRIEST', ctx)?.id).toBe(r.lamebrune.id)
    expect(matchCharacter('Sarouelman Autrenom', 'SHAMAN', ctx)).toBeNull()
  })

  it('gives a full name to a character saved with its first name only, of the same class', () => {
    const r = roster()
    const ctx = matchContext(r.all)
    expect(matchCharacter('Bran-Dur', 'WARRIOR', ctx)?.id).toBe(r.bran.id)
    expect(matchCharacter('Bran Dur', null, ctx)?.id).toBe(r.bran.id)
    expect(matchCharacter('Bran Dur', 'MAGE', ctx)).toBeNull()
  })

  it('keeps archived characters for their full name, not for a first name alone', () => {
    const r = roster()
    const ctx = matchContext(r.all)
    expect(matchCharacter('Kael-Vieux', 'MAGE', ctx)?.id).toBe(r.kael.id)
    expect(matchCharacter('Kael', 'MAGE', ctx)).toBeNull()
  })

  it('takes a first name alone when only one character has it', () => {
    const r = roster()
    const ctx = matchContext(r.all)
    expect(matchCharacter('Sarouelman', null, ctx)?.id).toBe(r.sarou.id)
    expect(matchCharacter('bran', 'WARRIOR', ctx)?.id).toBe(r.bran.id)
  })

  it('settles a shared first name with the class or the raid’s sign-ups, else gives up', () => {
    const r = roster()
    expect(matchCharacter('Alicia', null, matchContext(r.all))).toBeNull()
    expect(matchCharacter('Alicia', 'MAGE', matchContext(r.all))?.id).toBe(r.lamebrune.id)
    expect(matchCharacter('Alicia', null, matchContext(r.all, [r.brisecorne.id]))?.id).toBe(r.brisecorne.id)
    // Both signed up: the class decides.
    const both = matchContext(r.all, [r.brisecorne.id, r.lamebrune.id])
    expect(matchCharacter('Alicia', null, both)).toBeNull()
    expect(matchCharacter('Alicia', 'PRIEST', both)?.id).toBe(r.brisecorne.id)
  })

  it('ignores what is not a character name', () => {
    const ctx = matchContext(roster().all)
    expect(matchCharacter('', null, ctx)).toBeNull()
    expect(matchCharacter('Bran le Grand', 'WARRIOR', ctx)).toBeNull()
    expect(matchCharacter('B', null, ctx)).toBeNull()
  })
})

describe('player names', () => {
  it('reads the game and link forms the same way', () => {
    expect(displayPlayerName('alicia-brisecorne')).toBe('Alicia Brisecorne')
    expect(displayPlayerName(' Bran ')).toBe('Bran')
    expect(displayPlayerName('Bran  le   Grand')).toBe('Bran le Grand')
    expect(playerKey('Alicia Brisecorne')).toBe(playerKey('ALICIA-brisecorne'))
    expect(playerKey('Alicia Brisecorne')).not.toBe(playerKey('Alicia'))
    expect(playerKey('Bran le Grand')).toBe('bran le grand')
  })

  it('knows the class tokens of the game', () => {
    expect(classToken('PRIEST')).toBe('PRIEST')
    expect(classToken(' priest ')).toBe('PRIEST')
    expect(classToken('MONK')).toBeNull()
    expect(classToken('')).toBeNull()
    expect(classToken(null)).toBeNull()
  })
})

describe('matchBoss', () => {
  it('reads French and English names whatever the accents, case and apostrophes', () => {
    expect(matchBoss('mc', 'Lucifron')?.key).toBe('lucifron')
    expect(matchBoss('mc', 'Golemagg the Incinerator')?.key).toBe('golemagg')
    expect(matchBoss('mc', "golemagg l'incinerateur")?.key).toBe('golemagg')
    expect(matchBoss('bd', "Del'lynar Songwood")?.key).toBe('dellynar-songwood')
    expect(matchBoss('bd', 'Ravus & Darlissa')?.key).toBe('ravus-and-darlissa')
    // The encounter's own name, which the add-on records at the kill.
    expect(matchBoss('bd', 'Tourment des Sayaads')?.key).toBe('ravus-and-darlissa')
    expect(matchBoss('bd', 'Torment of the Sayaad')?.key).toBe('ravus-and-darlissa')
  })

  it('accepts a shorter or longer name when a single boss fits', () => {
    expect(matchBoss('mc', 'Golemagg')?.key).toBe('golemagg')
    expect(matchBoss('mc', 'Sulfuron')?.key).toBe('sulfuron')
    expect(matchBoss('ony', 'Onyxia la Noire')?.key).toBe('onyxia')
    // Two Hyjal bosses are "Ancien ...", and three letters say too little.
    expect(matchBoss('hs', 'Ancien')).toBeNull()
    expect(matchBoss('mc', 'Gar')).toBeNull()
  })

  it('knows the Upper Blackrock Spire kills the game reports, under their names in the client', () => {
    expect(matchBoss('ubrs', 'Pyrogarde Prophète ardent')?.key).toBe('emberseer')
    expect(matchBoss('ubrs', 'Chef de guerre Rend Main-noire')?.key).toBe('rend')
    expect(matchBoss('ubrs', 'La Bête')?.key).toBe('the-beast')
    expect(matchBoss('ubrs', 'Général Drakkisath')?.key).toBe('drakkisath')
    expect(matchBoss('ubrs', 'Seigneur Valthalak')?.key).toBe('valthalak')
    expect(matchBoss('ubrs', 'Warchief Rend Blackhand')?.key).toBe('rend')
    // Lower Blackrock Spire shares the map, not the list.
    expect(matchBoss('ubrs', 'Seigneur Wyrmthalak')).toBeNull()
  })

  it('finds nothing outside the instance', () => {
    expect(matchBoss('mc', 'Onyxia')).toBeNull()
    expect(matchBoss('other', 'Lucifron')).toBeNull()
    expect(matchBoss('mc', '')).toBeNull()
    expect(matchBoss('mc', null)).toBeNull()
  })
})

describe('zoneMatches', () => {
  it('compares the zone the game saw with the raid’s instance', () => {
    expect(zoneMatches('mc', 'Cœur du Magma')).toBe(true)
    expect(zoneMatches('mc', 'Molten Core')).toBe(true)
    expect(zoneMatches('ony', "Repaire d'Onyxia")).toBe(true)
    expect(zoneMatches('mc', 'Repaire d’Onyxia')).toBe(false)
    // The game names the whole map, upper and lower parts alike.
    expect(zoneMatches('ubrs', 'Pic Rochenoire')).toBe(true)
    expect(zoneMatches('ubrs', 'Blackrock Spire')).toBe(true)
    expect(zoneMatches('ubrs', 'Profondeurs de Rochenoire')).toBe(false)
  })

  it('has nothing to say about a custom raid or an unknown zone', () => {
    expect(zoneMatches('other', 'Orgrimmar')).toBe(true)
    expect(zoneMatches('mc', '')).toBe(true)
  })
})
