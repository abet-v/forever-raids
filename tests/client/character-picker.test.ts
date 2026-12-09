import { describe, expect, it } from 'vitest'
import {
  armoryClassSpec,
  armorySpec,
  canSearchArmory,
  defaultOptionIndex,
  fullNameTarget,
  hasExactSuggestion,
  mergeSuggestions,
  nameMatchScore,
  NOT_FOUND_HINT,
  optionKey,
  pickState,
  PROBLEM_TEXT,
  resolutionKey,
  resolvePick,
  rosterSuggestions,
  searchOptions,
  searchTerm,
  stillMatching,
  talentsWhere,
  typedPrefill,
  UNAVAILABLE_HINT,
  type LookupAnswer,
  type PickerState,
  type RosterEntry,
  type SearchOption,
} from '../../src/client/features/character/picker.ts'
import type { ArmoryCharacter, ArmorySuggestion, ClassKey } from '../../src/shared/types.ts'

let nextId = 1
function entry(name: string, surname: string | null, cls: ClassKey, opts: { level?: number | null; archived?: boolean } = {}): RosterEntry {
  return { id: nextId++, name, surname, class: cls, level: opts.level === undefined ? 60 : opts.level, archived: opts.archived }
}

function suggestion(name: string, surname: string | null, extra: Partial<ArmorySuggestion> = {}): ArmorySuggestion {
  return {
    name,
    surname,
    class: 'MAGE',
    level: 60,
    inGuild: false,
    characterId: null,
    archived: false,
    source: 'raiderio',
    ...extra,
  }
}

function armoryCharacter(extra: Partial<ArmoryCharacter> = {}): ArmoryCharacter {
  return {
    name: 'Isaure',
    surname: 'Valombre',
    class: 'PRIEST',
    level: 60,
    race: 'Humaine',
    faction: 'Alliance',
    guild: { name: 'Les Veilleurs du Gué', slug: 'les-veilleurs-du-gué' },
    inGuild: true,
    detectedSpec: 'shadow',
    avatarUrl: 'https://render.example/avatar.jpg',
    characterId: null,
    source: 'battlenet',
    problem: null,
    problemMessage: null,
    ...extra,
  }
}

const ROSTER = [
  entry('Éléonore', 'Clairval', 'PRIEST'),
  entry('Brug', 'Fendroc', 'WARRIOR'),
  entry('Aldric', null, 'MAGE', { level: null }),
  entry('Dhorin', 'Barbefer', 'SHAMAN'),
  entry('Elric', 'Morvent', 'ROGUE'),
  entry('Mirelle', 'Elsweyr', 'DRUID'),
]

const names = (list: readonly ArmorySuggestion[]) => list.map((s) => (s.surname ? `${s.name} ${s.surname}` : s.name))

describe('search text', () => {
  it('collapses spaces and caps the length', () => {
    expect(searchTerm('  Éléonore   Clairval ')).toBe('Éléonore Clairval')
    expect(searchTerm('a'.repeat(80))).toHaveLength(50)
  })

  it('asks the server from two letters on', () => {
    expect(canSearchArmory('é')).toBe(false)
    expect(canSearchArmory(' é1 ')).toBe(false)
    expect(canSearchArmory('él')).toBe(true)
  })
})

describe('roster matches', () => {
  it('scores the exact name, then name prefixes, then any prefix, then any substring', () => {
    expect(nameMatchScore('Éléonore', 'Clairval', 'eleonore clairval')).toBe(0)
    expect(nameMatchScore('Aldric', null, 'ALDRIC')).toBe(0)
    expect(nameMatchScore('Éléonore', 'Clairval', 'élé')).toBe(1)
    expect(nameMatchScore('Éléonore', 'Clairval', 'eleonore clair')).toBe(1)
    expect(nameMatchScore('Éléonore', 'Clairval', 'clair')).toBe(2)
    expect(nameMatchScore('Éléonore', 'Clairval', 'clairval eleonore')).toBe(2)
    expect(nameMatchScore('Éléonore', 'Clairval', 'onore')).toBe(3)
    expect(nameMatchScore('Éléonore', 'Clairval', 'zz')).toBeNull()
    expect(nameMatchScore('Éléonore', 'Clairval', '   ')).toBeNull()
  })

  it('reads the armory slug form and drops apostrophes', () => {
    expect(nameMatchScore('Dhorin', 'Barbefer', 'dhorin-barbefer')).toBe(0)
    expect(nameMatchScore('Dhorin', 'Barbefer', "d'horin")).toBe(1)
  })

  it('lists the best matches first, then by name', () => {
    expect(names(rosterSuggestions(ROSTER, 'el'))).toEqual(['Éléonore Clairval', 'Elric Morvent', 'Mirelle Elsweyr'])
    const tiers = [
      entry('Ilro', 'Damar', 'HUNTER'),
      entry('Ambre', 'Rocheval', 'PALADIN'),
      entry('Rosalind', 'Vey', 'MAGE'),
      entry('Romuald', null, 'WARLOCK'),
    ]
    // First names starting with it, then surnames, then anywhere.
    expect(names(rosterSuggestions(tiers, 'ro'))).toEqual(['Romuald', 'Rosalind Vey', 'Ambre Rocheval', 'Ilro Damar'])
    // Same tier: alphabetical, accents aside.
    expect(names(rosterSuggestions(ROSTER, 'r'))).toEqual([
      'Aldric',
      'Brug Fendroc',
      'Dhorin Barbefer',
      'Éléonore Clairval',
      'Elric Morvent',
      'Mirelle Elsweyr',
    ])
    expect(rosterSuggestions(ROSTER, 'r', 2)).toHaveLength(2)
    expect(rosterSuggestions(ROSTER, '')).toEqual([])
  })

  it('turns roster characters into suggestions marked as on the site', () => {
    const [aldric] = rosterSuggestions(ROSTER, 'ald')
    expect(aldric).toEqual({
      name: 'Aldric',
      surname: null,
      class: 'MAGE',
      level: null,
      inGuild: false,
      characterId: ROSTER[2]!.id,
      archived: false,
      source: 'roster',
    })
  })
})

describe('merging roster and server suggestions', () => {
  const local = rosterSuggestions(ROSTER, 'el')
  const eleonoreId = ROSTER[0]!.id

  it('keeps the roster first and adds what the server found, in its order', () => {
    const merged = mergeSuggestions(local, [
      suggestion('Elwin', 'Doucerive', { source: 'guild', inGuild: true }),
      suggestion('Elara', 'Brisevent'),
    ])
    expect(names(merged)).toEqual(['Éléonore Clairval', 'Elric Morvent', 'Mirelle Elsweyr', 'Elwin Doucerive', 'Elara Brisevent'])
  })

  it('shows a character once, with the guild membership the server knows', () => {
    const merged = mergeSuggestions(local, [
      suggestion('Éléonore', 'Clairval', { source: 'roster', characterId: eleonoreId, inGuild: true, class: 'PRIEST' }),
      suggestion('Elric', 'Morvent', { source: 'guild', inGuild: true }),
      suggestion('ELRIC', 'morvent', { source: 'raiderio' }),
    ])
    expect(names(merged)).toEqual(['Éléonore Clairval', 'Elric Morvent', 'Mirelle Elsweyr'])
    expect(merged[0]).toMatchObject({ characterId: eleonoreId, inGuild: true, source: 'roster' })
    expect(merged[1]).toMatchObject({ inGuild: true, source: 'roster' })
  })

  it('adds archived roster characters the local list does not have', () => {
    const merged = mergeSuggestions([], [suggestion('Elsa', 'Ventrouge', { source: 'roster', characterId: 99, archived: true })])
    expect(merged).toEqual([expect.objectContaining({ characterId: 99, archived: true })])
  })

  it('caps the list', () => {
    const many = Array.from({ length: 30 }, (_, i) => suggestion('Elo', `Nom${'a'.repeat(i % 20)}b${i}`))
    expect(mergeSuggestions(local, many, 10)).toHaveLength(10)
  })

  it('keys rows by identity, unique once merged, so the highlight survives new results', () => {
    const merged = mergeSuggestions(local, [suggestion('Elwin', 'Doucerive'), suggestion('ÉLWIN', 'doucerive'), suggestion('Elara', 'Brisevent')])
    const keys = searchOptions(merged, 'elara brisevent x', { lookup: true, rosterOnly: false }).map(optionKey)
    expect(new Set(keys).size).toBe(keys.length)
    expect(keys[0]).toBe(`id:${eleonoreId}`)
    expect(keys).toContain('name:elwin doucerive')
    const withLookup = searchOptions(merged, 'isaure valombre', { lookup: true, rosterOnly: false })
    expect(withLookup.map(optionKey).at(-1)).toBe('lookup')
  })

  it('keeps older answers only while they still match the text', () => {
    const older = [suggestion('Elwin', 'Doucerive'), suggestion('Elara', 'Brisevent')]
    expect(names(stillMatching(older, 'elw'))).toEqual(['Elwin Doucerive'])
    expect(stillMatching(older, 'zzz')).toEqual([])
  })
})

describe('names that differ by their accents only (two characters on the armory)', () => {
  const lookupMode = { lookup: true, rosterOnly: false }
  // The roster has "Elise Durand"; "Élise Durand" is another character, in the guild.
  const elise = rosterSuggestions([entry('Elise', 'Durand', 'PRIEST')], 'elise durand')
  const eliseId = elise[0]!.characterId
  const remote = [
    suggestion('Elise', 'Durand', { source: 'roster', characterId: eliseId, class: 'PRIEST' }),
    suggestion('Élise', 'Durand', { source: 'guild', inGuild: true, class: 'MAGE', level: 42 }),
  ]

  it('keeps both rows, each with its own data', () => {
    const merged = mergeSuggestions(elise, remote)
    expect(names(merged)).toEqual(['Elise Durand', 'Élise Durand'])
    expect(merged[0]).toMatchObject({ characterId: eliseId, inGuild: false, class: 'PRIEST' })
    expect(merged[1]).toMatchObject({ characterId: null, inGuild: true, class: 'MAGE', level: 42 })
    const keys = searchOptions(merged, 'élise durand', lookupMode).map(optionKey)
    expect(new Set(keys).size).toBe(keys.length)
  })

  it('lets Enter pick the row spelt as typed, accents included', () => {
    const merged = mergeSuggestions(elise, remote)
    const accented = searchOptions(merged, 'Élise Durand', lookupMode)
    expect(pickState(accented[defaultOptionIndex(accented, 'Élise Durand')]!, 'Élise Durand')).toMatchObject({
      step: 'lookup',
      target: { name: 'Élise', surname: 'Durand' },
    })
    const plain = searchOptions(merged, 'elise durand', lookupMode)
    expect(pickState(plain[defaultOptionIndex(plain, 'elise durand')]!, 'elise durand')).toMatchObject({ step: 'roster', characterId: eliseId })
  })

  it('still takes a name typed without its accents for the only character it can be', () => {
    const rio = [suggestion('Évangéline', 'Lumebrune', { class: 'PRIEST' })]
    expect(hasExactSuggestion(rio, 'evangeline lumebrune')).toBe(true)
    expect(searchOptions(rio, 'evangeline lumebrune', lookupMode)).toHaveLength(1)
    expect(defaultOptionIndex(searchOptions(rio, 'evangeline lumebrune', lookupMode), 'evangeline lumebrune')).toBe(0)
  })

  it('does not guess between two such characters: the lookup row stays, and Enter picks nothing', () => {
    const twins = [suggestion('Nïght', 'Arrow', { class: 'HUNTER' }), suggestion('Níght', 'Arrow', { class: 'MAGE' })]
    const options = searchOptions(twins, 'night arrow', lookupMode)
    expect(options.map((o) => o.kind)).toEqual(['suggestion', 'suggestion', 'lookup'])
    expect(defaultOptionIndex(options, 'night arrow')).toBe(-1)
    // Typed with the accent of one of them: that one.
    const exact = searchOptions(twins, 'Níght Arrow', lookupMode)
    expect(exact).toHaveLength(2)
    expect(defaultOptionIndex(exact, 'Níght Arrow')).toBe(1)
  })
})

describe('the last row: armory lookup or manual entry', () => {
  const lookupMode = { lookup: true, rosterOnly: false }

  it('reads a full name typed in one field', () => {
    expect(fullNameTarget('isaure valombre')).toEqual({ name: 'Isaure', surname: 'Valombre' })
    expect(fullNameTarget('Isaure-Valombre')).toEqual({ name: 'Isaure', surname: 'Valombre' })
    expect(fullNameTarget('Isaure')).toBeNull()
    expect(fullNameTarget('Isaure de Valombre')).toBeNull()
    expect(fullNameTarget('Isaure Val0mbre')).toBeNull()
  })

  it('offers the lookup for a full name no suggestion carries', () => {
    const options = searchOptions([suggestion('Isaure', 'Valmont')], 'isaure valombre', lookupMode)
    expect(options).toHaveLength(2)
    expect(options[1]).toEqual({ kind: 'lookup', target: { name: 'Isaure', surname: 'Valombre' } })
  })

  it('leaves it out when a suggestion has that name, accents and case aside', () => {
    expect(hasExactSuggestion([suggestion('Éléonore', 'Clairval')], 'eleonore CLAIRVAL')).toBe(true)
    expect(searchOptions([suggestion('Éléonore', 'Clairval')], 'eleonore clairval', lookupMode)).toHaveLength(1)
  })

  it('needs a surname, and never shows for roster-only searches', () => {
    expect(searchOptions([], 'isaure', lookupMode)).toEqual([])
    expect(searchOptions([], 'isaure valombre', { lookup: true, rosterOnly: true })).toEqual([])
  })

  it('offers manual entry instead when the armory cannot be asked', () => {
    const noLookup = { lookup: false, rosterOnly: false }
    expect(searchOptions([], 'isaure valombre', noLookup)).toEqual([
      { kind: 'manual', prefill: { name: 'Isaure', surname: 'Valombre', cls: null } },
    ])
    expect(searchOptions([], 'isaure', noLookup)).toEqual([{ kind: 'manual', prefill: { name: 'Isaure', surname: '', cls: null } }])
    expect(searchOptions([], 'i', noLookup)).toEqual([])
    expect(searchOptions([suggestion('Aldric', null)], 'aldric', noLookup)).toHaveLength(1)
  })

  it('prefills the manual form with what was typed, even when it is not valid', () => {
    expect(typedPrefill(' isaure  valombre ')).toEqual({ name: 'Isaure', surname: 'Valombre', cls: null })
    expect(typedPrefill('Isaure de Valombre')).toEqual({ name: 'Isaure de Valombre', surname: '', cls: null })
  })

  it('lets Enter pick the exact name, or the last row when it is alone', () => {
    const exact = searchOptions([suggestion('Elwin', 'Doucerive'), suggestion('Elwin', 'Doux')], 'elwin doux', lookupMode)
    expect(defaultOptionIndex(exact, 'elwin doux')).toBe(1)
    const lookupOnly = searchOptions([], 'isaure valombre', lookupMode)
    expect(defaultOptionIndex(lookupOnly, 'isaure valombre')).toBe(0)
    // A suggestion that only starts like the text is not a sure pick.
    const partial = searchOptions([suggestion('Isaure', 'Valombrine')], 'isaure valombre', lookupMode)
    expect(defaultOptionIndex(partial, 'isaure valombre')).toBe(-1)
  })
})

describe('picking a row', () => {
  const pick = (option: SearchOption) => pickState(option, 'typed text')

  it('goes to the roster character, the lookup, or the manual form', () => {
    const rosterRow = suggestion('Brug', 'Fendroc', { source: 'roster', characterId: 7 })
    expect(pick({ kind: 'suggestion', suggestion: rosterRow })).toEqual({
      step: 'roster',
      text: 'typed text',
      characterId: 7,
      suggestion: rosterRow,
    })
    const guildRow = suggestion('Elwin', 'Doucerive', { source: 'guild', class: 'HUNTER' })
    expect(pick({ kind: 'suggestion', suggestion: guildRow })).toEqual({
      step: 'lookup',
      text: 'typed text',
      target: { name: 'Elwin', surname: 'Doucerive' },
      suggestion: guildRow,
    })
    expect(pick({ kind: 'lookup', target: { name: 'Isaure', surname: 'Valombre' } })).toMatchObject({
      step: 'lookup',
      suggestion: null,
    })
    expect(pick({ kind: 'manual', prefill: { name: 'Isaure', surname: '', cls: null } })).toMatchObject({
      step: 'manual',
      notice: null,
    })
  })

  it('cannot ask the armory without a surname: manual form with the class preset', () => {
    const state = pick({ kind: 'suggestion', suggestion: suggestion('Aldric', null, { class: 'WARLOCK' }) })
    expect(state).toMatchObject({ step: 'manual', prefill: { name: 'Aldric', surname: '', cls: 'WARLOCK' }, notice: { tone: 'info' } })
  })
})

describe('turning a lookup into what the form shows', () => {
  const lookupState: PickerState = {
    step: 'lookup',
    text: 'elwin',
    target: { name: 'Elwin', surname: 'Doucerive' },
    suggestion: suggestion('Elwin', 'Doucerive', { source: 'guild', class: 'HUNTER' }),
  }
  const answer = (a: Partial<LookupAnswer>): LookupAnswer => ({ data: undefined, error: null, fetching: false, ...a })

  it('waits for the armory', () => {
    expect(resolvePick(lookupState, answer({ fetching: true }))).toEqual({
      kind: 'loading',
      target: { name: 'Elwin', surname: 'Doucerive' },
    })
  })

  it('shows a character found and not on the site yet', () => {
    const character = armoryCharacter()
    expect(resolvePick(lookupState, answer({ data: { status: 'found', character } }))).toEqual({ kind: 'found', character })
  })

  it('treats a character the site already has as existing', () => {
    const character = armoryCharacter({ characterId: 12, problem: 'wrong_faction', problemMessage: 'Horde' })
    expect(resolvePick(lookupState, answer({ data: { status: 'found', character } }))).toMatchObject({
      kind: 'existing',
      characterId: 12,
      character,
    })
  })

  it('blocks a character of the other faction or ruleset, with the server’s explanation', () => {
    const horde = armoryCharacter({ problem: 'wrong_faction', problemMessage: 'Ce perso est de la Horde.' })
    expect(resolvePick(lookupState, answer({ data: { status: 'found', character: horde } }))).toMatchObject({
      kind: 'blocked',
      message: 'Ce perso est de la Horde.',
    })
    const pvp = armoryCharacter({ problem: 'wrong_ruleset', problemMessage: null })
    expect(resolvePick(lookupState, answer({ data: { status: 'found', character: pvp } }))).toMatchObject({
      kind: 'blocked',
      message: PROBLEM_TEXT.wrong_ruleset,
    })
  })

  it('falls back to the manual form, prefilled from the name and the suggestion’s class', () => {
    const notFound = resolvePick(lookupState, answer({ data: { status: 'not_found', message: 'Introuvable.' } }))
    expect(notFound).toEqual({
      kind: 'manual',
      prefill: { name: 'Elwin', surname: 'Doucerive', cls: 'HUNTER' },
      notice: { tone: 'warn', message: 'Introuvable.', retry: false, hint: NOT_FOUND_HINT },
    })
    // The server's message says when to try again; the hint says what to do meanwhile.
    const unavailable = resolvePick(lookupState, answer({ data: { status: 'unavailable', message: '' } }))
    expect(unavailable).toMatchObject({ kind: 'manual', notice: { tone: 'info', retry: true, hint: UNAVAILABLE_HINT } })
    expect(unavailable.kind === 'manual' && unavailable.notice?.message).toBeTruthy()
  })

  it('offers a retry after a failed request, and keeps the manual form while it runs', () => {
    const error = Object.assign(new Error('Trop de recherches, réessaie dans un instant'), { status: 429 })
    const failed = resolvePick(lookupState, answer({ error }))
    expect(failed).toMatchObject({
      kind: 'manual',
      prefill: { cls: 'HUNTER' },
      notice: { tone: 'bad', message: 'Trop de recherches, réessaie dans un instant', retry: true },
    })
    // A retry (or a refetch of any kind) after the error: the form being filled stays, same key.
    const retrying = resolvePick(lookupState, answer({ error, fetching: true }))
    expect(retrying).toEqual(failed)
    expect(resolutionKey(retrying)).toBe(resolutionKey(failed))
    // The first attempt, no error yet: waiting.
    expect(resolvePick(lookupState, answer({ fetching: true }))).toMatchObject({ kind: 'loading' })
  })

  it('passes the other steps through', () => {
    expect(resolvePick({ step: 'search', text: '' }, answer({}))).toEqual({ kind: 'search' })
    const rosterRow = suggestion('Brug', 'Fendroc', { characterId: 3 })
    expect(resolvePick({ step: 'roster', text: 'b', characterId: 3, suggestion: rosterRow }, answer({}))).toEqual({
      kind: 'existing',
      characterId: 3,
      character: null,
      suggestion: rosterRow,
    })
  })

  it('keys the follow-up form on the character, so it starts over for another one', () => {
    const a = resolvePick(lookupState, answer({ data: { status: 'found', character: armoryCharacter() } }))
    const b = resolvePick(lookupState, answer({ data: { status: 'found', character: armoryCharacter({ name: 'Iseult' }) } }))
    expect(resolutionKey(a)).not.toBe(resolutionKey(b))
    expect(resolutionKey(a)).toBe(resolutionKey(resolvePick(lookupState, answer({ data: { status: 'found', character: armoryCharacter() } }))))
  })
})

describe('specs from the armory', () => {
  it('says where the talents were read', () => {
    expect(talentsWhere({ source: 'battlenet' })).toBe('sur l’armurerie')
    expect(talentsWhere({ source: 'raiderio' })).toBe('sur Raider.IO')
  })

  it('starts on the spec the talents show, else the class default', () => {
    expect(armorySpec({ class: 'PRIEST', detectedSpec: 'shadow' })).toBe('shadow')
    expect(armorySpec({ class: 'PRIEST', detectedSpec: null })).toBe('disc')
    // A spec of another class (stale or wrong detection) is not kept.
    expect(armorySpec({ class: 'PRIEST', detectedSpec: 'frost' })).toBe('disc')
    expect(armoryClassSpec({ class: 'SHAMAN', detectedSpec: 'enh' })).toEqual({ cls: 'SHAMAN', spec: 'enh', offspec: null })
  })
})
