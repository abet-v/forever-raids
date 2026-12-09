// Name search of the "add a character" flows: query parsing, matching, ranking and merging
// (pure), Blizzard guild slugs and the bounded cache. Names are invented.

import { describe, expect, it } from 'vitest'
import { guildSlugCandidates } from '../../src/server/gear/battlenet.ts'
import { TtlCache } from '../../src/server/gear/cache.ts'
import {
  matchTier,
  parseQuery,
  rankSuggestions,
  searchRoster,
  type ArmoryEntry,
  type NameQuery,
  type RosterEntry,
} from '../../src/server/gear/name-search.ts'
import { findOnOtherRealm, parseRaiderIoSearch } from '../../src/server/gear/raiderio.ts'
import { rioMatch, testClock } from './fixtures/gear/helpers.ts'

function query(text: string): NameQuery {
  const q = parseQuery(text)
  if (!q) throw new Error(`no query for "${text}"`)
  return q
}

let nextId = 1
function rosterEntry(name: string, surname: string | null, extra: Partial<RosterEntry> = {}): RosterEntry {
  return { id: nextId++, name, surname, class: 'MAGE', level: null, archived: false, ...extra }
}

function armoryEntry(name: string, surname: string | null, extra: Partial<ArmoryEntry> = {}): ArmoryEntry {
  return { name, surname, cls: 'PRIEST', level: 60, ...extra }
}

const names = (list: { name: string; surname: string | null }[]) => list.map((s) => (s.surname ? `${s.name} ${s.surname}` : s.name))

describe('query', () => {
  it('is normalised: NFC, trimmed, single spaces, 50 characters at most', () => {
    expect(parseQuery('  Esteban    Délsol ')).toMatchObject({ text: 'Esteban Délsol', words: ['esteban', 'delsol'], letters: 13 })
    const long = parseQuery('a'.repeat(80))
    expect(long?.text).toHaveLength(50)
  })

  it('needs two letters', () => {
    expect(parseQuery('')).toBeNull()
    expect(parseQuery('  e ')).toBeNull()
    expect(parseQuery('é-')).toBeNull()
    expect(parseQuery('12 3')).toBeNull()
    expect(parseQuery('é d')?.words).toEqual(['e', 'd'])
  })

  it('splits words on anything that is not a letter', () => {
    expect(parseQuery('Esteban-Del')?.words).toEqual(['esteban', 'del'])
    expect(parseQuery('esteban.d')?.words).toEqual(['esteban', 'd'])
  })
})

describe('matching', () => {
  it('wants each typed word to start the first name or the surname', () => {
    expect(matchTier(query('est d'), 'Esteban', 'Delsol')).toBe(1)
    expect(matchTier(query('delso'), 'Esteban', 'Delsol')).toBe(2)
    expect(matchTier(query('del est'), 'Esteban', 'Delsol')).toBe(2)
    expect(matchTier(query('esteban delsol'), 'Esteban', 'Delsol')).toBe(0)
    expect(matchTier(query('steban'), 'Esteban', 'Delsol')).toBeNull()
    expect(matchTier(query('est x'), 'Esteban', 'Delsol')).toBeNull()
    expect(matchTier(query('esteban delsol x'), 'Esteban', 'Delsol')).toBeNull()
  })

  it('ignores accents and case', () => {
    expect(matchTier(query('ELODIE BRULEVENT'), 'Élodie', 'Brûlevent')).toBe(0)
    expect(matchTier(query('ELODIE'), 'Élodie', 'Brûlevent')).toBe(1)
    expect(matchTier(query('élodie brulev'), 'Elodie', 'Brûlevent')).toBe(1)
    expect(matchTier(query('bjorn'), 'Bjørn', 'Crèvecœur')).toBe(1)
    expect(matchTier(query('crevecoeur'), 'Bjørn', 'Crèvecœur')).toBe(2)
  })

  it('matches characters without a surname on the first name', () => {
    expect(matchTier(query('alma'), 'Alma', null)).toBe(0)
    expect(matchTier(query('al'), 'Alma', null)).toBe(1)
    expect(matchTier(query('al ri'), 'Alma', null)).toBeNull()
  })
})

describe('ranking', () => {
  it('puts the roster first, then guild members, then Raider.IO, then archived characters', () => {
    const list = rankSuggestions(query('al'), {
      roster: [rosterEntry('Aldo', 'Zephyr', { archived: true }), rosterEntry('Alvar', 'Moreau')],
      guild: [armoryEntry('Albane', 'Rivière')],
      raiderio: [armoryEntry('Alain', 'Bastide', { level: null })],
    })
    expect(names(list)).toEqual(['Alvar Moreau', 'Albane Rivière', 'Alain Bastide', 'Aldo Zephyr'])
    expect(list.map((s) => s.source)).toEqual(['roster', 'guild', 'raiderio', 'roster'])
    expect(list[3]).toMatchObject({ archived: true })
    expect(list[1]).toMatchObject({ inGuild: true, characterId: null, class: 'PRIEST', level: 60 })
    expect(list[2]).toMatchObject({ inGuild: false, characterId: null })
  })

  it('orders a group by exact name, first-name prefix, surname prefix, then alphabet', () => {
    const list = rankSuggestions(query('mar'), {
      roster: [
        rosterEntry('Zoé', 'Marchal'),
        rosterEntry('Martin', 'Durand'),
        rosterEntry('Mar', null),
        rosterEntry('Éric', 'Martel'),
        rosterEntry('Marc', 'Aubert'),
      ],
    })
    expect(names(list)).toEqual(['Mar', 'Marc Aubert', 'Martin Durand', 'Éric Martel', 'Zoé Marchal'])
  })

  it('sorts accented names the French way', () => {
    const list = rankSuggestions(query('el'), {
      roster: [rosterEntry('Elsa', 'Roy'), rosterEntry('Élise', 'Roy'), rosterEntry('Eliott', 'Roy')],
    })
    expect(names(list)).toEqual(['Eliott Roy', 'Élise Roy', 'Elsa Roy'])
  })

  it('merges one character found by several sources', () => {
    const rosterChar = rosterEntry('Esteban', 'Delsol', { level: null, class: 'MAGE' })
    const list = rankSuggestions(query('est'), {
      roster: [rosterChar, rosterEntry('Estelle', null)],
      guild: [armoryEntry('Esteban', 'Delsol', { level: 58, cls: 'MAGE' }), armoryEntry('Estève', 'Nadal')],
      raiderio: [armoryEntry('ESTEBAN', 'delsol', { level: null }), armoryEntry('Estève', 'Nadal', { level: null }), armoryEntry('Estelle', 'Garnier')],
    })
    expect(names(list)).toEqual(['Esteban Delsol', 'Estelle', 'Estève Nadal', 'Estelle Garnier'])
    // The roster character is in the guild, and takes the guild's level.
    expect(list[0]).toMatchObject({ source: 'roster', characterId: rosterChar.id, inGuild: true, level: 58 })
    // A surname-less roster character is never merged with an armory character.
    expect(list[1]).toMatchObject({ source: 'roster', surname: null, inGuild: false })
    expect(list[2]).toMatchObject({ source: 'guild', inGuild: true })
    expect(list[3]).toMatchObject({ source: 'raiderio' })
  })

  it('keeps the roster level when it has one', () => {
    const list = rankSuggestions(query('est'), {
      roster: [rosterEntry('Esteban', 'Delsol', { level: 60 })],
      guild: [armoryEntry('Esteban', 'Delsol', { level: 12 })],
    })
    expect(list[0]).toMatchObject({ level: 60, inGuild: true })
  })

  it('skips armory names that are not valid character names', () => {
    const list = rankSuggestions(query('al'), {
      roster: [],
      raiderio: [armoryEntry('Al1ce', 'Roy'), armoryEntry('Alix', 'R'), armoryEntry('alix', 'roy')],
    })
    expect(names(list)).toEqual(['Alix Roy'])
  })

  it('returns 10 suggestions by default, 25 at most', () => {
    const roster = Array.from({ length: 40 }, (_, i) => rosterEntry(`Al${'abcdefghijklmnopqrstuvwxyzabcdefghijklmnop'.slice(i, i + 2)}`, 'Roy'))
    expect(rankSuggestions(query('al'), { roster })).toHaveLength(10)
    expect(rankSuggestions(query('al'), { roster }, 3)).toHaveLength(3)
    expect(rankSuggestions(query('al'), { roster }, 100)).toHaveLength(25)
    expect(rankSuggestions(query('al'), { roster }, 0)).toHaveLength(1)
  })

  it('searches the roster alone, archived characters last', () => {
    const roster = [rosterEntry('Agathe', 'Morel', { archived: true }), rosterEntry('Agnès', 'Morel'), rosterEntry('Bruno', 'Agard')]
    expect(names(searchRoster(roster, 'ag'))).toEqual(['Agnès Morel', 'Bruno Agard', 'Agathe Morel'])
    expect(searchRoster(roster, 'a')).toEqual([])
  })
})

describe('Raider.IO search answer', () => {
  it('keeps characters of our region, ruleset and faction only', () => {
    const body = {
      matches: [
        rioMatch('Alain Bastide'),
        rioMatch('Alain Brisson', { region: 'us' }),
        rioMatch('Alain Charron', { realm: 'pvp' }),
        rioMatch('Alain Dumont', { faction: 'horde' }),
        rioMatch('Alain Eymard', { classId: 1, className: 'Warrior' }),
        rioMatch('Alain', {}),
        rioMatch('Alain De La Tour', {}),
        { type: 'guild', name: 'Alain et ses amis', data: { name: 'Alain et ses amis', region: { slug: 'eu' } } },
      ],
    }
    const hits = parseRaiderIoSearch(body, { region: 'eu', realms: ['normal'], faction: 'Alliance' })
    expect(hits).toEqual([
      { name: 'Alain', surname: 'Bastide', cls: 'MAGE' },
      { name: 'Alain', surname: 'Eymard', cls: 'WARRIOR' },
      { name: 'Alain', surname: null, cls: 'MAGE' },
    ])
    expect(parseRaiderIoSearch({ matches: [rioMatch('Alain Charron', { realm: 'rp' })] }, { region: 'eu', realms: ['roleplay', 'rp'], faction: 'Alliance' })).toHaveLength(1)
    expect(parseRaiderIoSearch({ nothing: true }, { region: 'eu', realms: ['normal'], faction: 'Alliance' })).toEqual([])
  })

  it('finds the exact name on another ruleset of our region, in our ruleset slugs', () => {
    const filter = { region: 'eu', realms: ['normal'], name: 'Alain Charron' }
    const others = [rioMatch('Alain Charronet', { realm: 'pvp' }), rioMatch('Alain Charron', { region: 'us', realm: 'pvp' })]
    expect(findOnOtherRealm({ matches: [...others, rioMatch('alain charron', { realm: 'pvp', classId: 1, className: 'Warrior' })] }, filter)).toEqual({
      name: 'alain',
      surname: 'charron',
      cls: 'WARRIOR',
      faction: 'Alliance',
      ruleset: 'pvp',
    })
    const ruleset = (realm: string) => findOnOtherRealm({ matches: [rioMatch('Alain Charron', { realm, faction: 'horde' })] }, filter)
    expect(ruleset('rp')).toMatchObject({ ruleset: 'roleplay', faction: 'Horde' })
    expect(ruleset('pvp-rp')?.ruleset).toBe('roleplay-pvp')
    expect(ruleset('seasonal')?.ruleset).toBe('#seasonal')
    // On our own ruleset, another name or another region: nothing to say.
    expect(ruleset('normal')).toBeNull()
    expect(findOnOtherRealm({ matches: others }, filter)).toBeNull()
    expect(findOnOtherRealm({ matches: [rioMatch('Alain Charron', { realm: 'rp' })] }, { ...filter, realms: ['roleplay', 'rp'] })).toBeNull()
    expect(findOnOtherRealm({ nothing: true }, filter)).toBeNull()
  })
})

describe('guild slugs', () => {
  it('are lower case with dashes, accents kept', () => {
    expect(guildSlugCandidates('Les Gardiens du Phénix')).toEqual(['les-gardiens-du-phénix'])
    expect(guildSlugCandidates('  Les   Gardiens  ')).toEqual(['les-gardiens'])
    expect(guildSlugCandidates('ÉCLAT')).toEqual(['éclat'])
    expect(guildSlugCandidates('   ')).toEqual([])
  })

  it('try apostrophes dropped, then turned into dashes', () => {
    expect(guildSlugCandidates('L’Ordre d’Azur')).toEqual(['lordre-dazur', 'l-ordre-d-azur'])
    expect(guildSlugCandidates("Rock 'n' Roll")).toEqual(['rock-n-roll'])
  })
})

describe('bounded cache', () => {
  it('forgets entries after their lifetime and the least recently used beyond its size', () => {
    const clock = testClock()
    const cache = new TtlCache<string, number>({ maxEntries: 2, ttlMs: 1000, clock })
    cache.set('a', 1)
    cache.set('b', 2)
    expect(cache.get('a')).toBe(1)
    cache.set('c', 3)
    // "b" was the least recently used.
    expect(cache.get('b')).toBeUndefined()
    expect(cache.get('a')).toBe(1)
    expect(cache.size).toBe(2)
    clock.advance(1000)
    expect(cache.get('a')).toBeUndefined()
    expect(cache.get('c')).toBeUndefined()
  })
})
