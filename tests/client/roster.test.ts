import { describe, expect, it } from 'vitest'
import {
  attendanceTone,
  defaultSortDir,
  EMPTY_FILTERS,
  filterRoster,
  foldText,
  hasFilters,
  roleSummary,
  sortRoster,
  type RosterRow,
} from '../../src/client/features/character/roster.ts'
import {
  buildCharacterPatch,
  formValues,
  normalizeNamePart,
  parseCharacterName,
  rebaseForm,
  withClass,
  withSpec,
} from '../../src/client/features/character/characterForm.ts'
import { ATTENDANCE_MARK_HINTS, attendanceMark } from '../../src/client/features/character/raidHistory.ts'
import type { ClassKey, SpecKey } from '../../src/shared/types.ts'

let nextId = 1
function row(
  name: string,
  cls: ClassKey,
  spec: SpecKey,
  opts: Partial<Pick<RosterRow, 'surname' | 'ilvl' | 'discordName' | 'offspec'>> & { rate?: number | null; attended?: number } = {},
): RosterRow {
  return {
    id: nextId++,
    name,
    surname: opts.surname ?? null,
    class: cls,
    spec,
    offspec: opts.offspec ?? null,
    ilvl: opts.ilvl ?? null,
    discordName: opts.discordName ?? null,
    attendance: { eligible: 4, attended: opts.attended ?? 0, signedUp: 0, rate: opts.rate ?? null },
  }
}

const ROSTER = [
  row('Éléonore', 'PRIEST', 'disc', { surname: 'Clairval', ilvl: 58, rate: 0.5, attended: 2 }),
  row('Brug', 'WARRIOR', 'prot', { surname: 'Fendroc', ilvl: 63, rate: 1, attended: 4, discordName: 'brugou' }),
  row('alric', 'MAGE', 'frost', { ilvl: null, rate: null }),
  row('Dhorin', 'SHAMAN', 'rsham', { surname: 'Barbefer', ilvl: 61, rate: 0.75, attended: 3, offspec: 'enh' }),
  row('Kael', 'HUNTER', 'sv', { ilvl: 61, rate: 0.75, attended: 3 }),
]

describe('roster search and filters', () => {
  it('folds accents and case', () => {
    expect(foldText('  Éléonore ')).toBe('eleonore')
  })

  it('finds by first name, surname, both, or Discord name', () => {
    const names = (q: string) => filterRoster(ROSTER, { ...EMPTY_FILTERS, q }).map((c) => c.name)
    expect(names('eleo')).toEqual(['Éléonore'])
    expect(names('barbe')).toEqual(['Dhorin'])
    expect(names('dhorin barbefer')).toEqual(['Dhorin'])
    expect(names('brugou')).toEqual(['Brug'])
    expect(names('zzz')).toEqual([])
    expect(names('')).toHaveLength(ROSTER.length)
  })

  it('accepts the armory slug form "prenom-nom"', () => {
    const names = (q: string) => filterRoster(ROSTER, { ...EMPTY_FILTERS, q }).map((c) => c.name)
    expect(names('dhorin-barbefer')).toEqual(['Dhorin'])
    expect(names('Éléonore_Clairval')).toEqual(['Éléonore'])
  })

  it('filters by class and by main-spec role (Survival is melee)', () => {
    expect(filterRoster(ROSTER, { ...EMPTY_FILTERS, cls: 'SHAMAN' }).map((c) => c.name)).toEqual(['Dhorin'])
    expect(filterRoster(ROSTER, { ...EMPTY_FILTERS, role: 'healer' }).map((c) => c.name)).toEqual(['Éléonore', 'Dhorin'])
    expect(filterRoster(ROSTER, { ...EMPTY_FILTERS, role: 'melee' }).map((c) => c.name)).toEqual(['Kael'])
    expect(filterRoster(ROSTER, { q: 'e', cls: 'PRIEST', role: 'healer' }).map((c) => c.name)).toEqual(['Éléonore'])
  })

  it('knows when filters are active', () => {
    expect(hasFilters(EMPTY_FILTERS)).toBe(false)
    expect(hasFilters({ ...EMPTY_FILTERS, q: '  ' })).toBe(false)
    expect(hasFilters({ ...EMPTY_FILTERS, role: 'tank' })).toBe(true)
  })
})

describe('roster sorting', () => {
  it('sorts names alphabetically, ignoring case and accents', () => {
    expect(sortRoster(ROSTER, 'name', 'asc').map((c) => c.name)).toEqual(['alric', 'Brug', 'Dhorin', 'Éléonore', 'Kael'])
    expect(sortRoster(ROSTER, 'name', 'desc').map((c) => c.name)).toEqual(['Kael', 'Éléonore', 'Dhorin', 'Brug', 'alric'])
  })

  it('sorts item levels with unknown values last in both directions, ties by name', () => {
    expect(sortRoster(ROSTER, 'ilvl', 'desc').map((c) => c.name)).toEqual(['Brug', 'Dhorin', 'Kael', 'Éléonore', 'alric'])
    expect(sortRoster(ROSTER, 'ilvl', 'asc').map((c) => c.name)).toEqual(['Éléonore', 'Dhorin', 'Kael', 'Brug', 'alric'])
  })

  it('sorts attendance by rate, then raids attended', () => {
    expect(sortRoster(ROSTER, 'attendance', 'desc').map((c) => c.name)).toEqual(['Brug', 'Dhorin', 'Kael', 'Éléonore', 'alric'])
    expect(sortRoster(ROSTER, 'attendance', 'asc')[0]?.name).toBe('Éléonore')
  })

  it('does not mutate the input', () => {
    const before = ROSTER.map((c) => c.id)
    sortRoster(ROSTER, 'ilvl', 'desc')
    expect(ROSTER.map((c) => c.id)).toEqual(before)
  })

  it('picks a natural first direction', () => {
    expect(defaultSortDir('name')).toBe('asc')
    expect(defaultSortDir('ilvl')).toBe('desc')
    expect(defaultSortDir('attendance')).toBe('desc')
  })
})

describe('roster summary', () => {
  it('counts main-spec roles', () => {
    expect(roleSummary(ROSTER)).toEqual({ tank: 1, healer: 2, melee: 1, ranged: 1 })
  })

  it('colours attendance', () => {
    expect(attendanceTone(null)).toBe('none')
    expect(attendanceTone(0.9)).toBe('ok')
    expect(attendanceTone(0.75)).toBe('ok')
    expect(attendanceTone(0.6)).toBe('warn')
    expect(attendanceTone(0.2)).toBe('bad')
  })
})

describe('character form', () => {
  it('normalises names like the game', () => {
    expect(normalizeNamePart('jAINA')).toBe('Jaina')
    expect(normalizeNamePart('éLODIE')).toBe('Élodie')
    expect(normalizeNamePart('A')).toBeNull()
    expect(normalizeNamePart('Jaina2')).toBeNull()
  })

  it('splits "Prénom Nom" typed in the first field', () => {
    expect(parseCharacterName('jaina portvaillant', '')).toEqual({ ok: true, name: 'Jaina', surname: 'Portvaillant' })
    expect(parseCharacterName('Jaina', '')).toEqual({ ok: true, name: 'Jaina', surname: null })
    expect(parseCharacterName('Jaina', 'portvaillant')).toEqual({ ok: true, name: 'Jaina', surname: 'Portvaillant' })
    expect(parseCharacterName('a b c', '')).toMatchObject({ ok: false, field: 'name' })
    expect(parseCharacterName('', 'Nom')).toMatchObject({ ok: false, field: 'name' })
    expect(parseCharacterName('Jaina', 'Port Vaillant')).toMatchObject({ ok: false, field: 'surname' })
  })

  it('changes class with a default spec and no offspec', () => {
    const v = { cls: 'SHAMAN' as const, spec: 'rsham', offspec: 'enh' }
    expect(withClass(v, 'SHAMAN')).toBe(v)
    expect(withClass(v, 'MAGE')).toEqual({ cls: 'MAGE', spec: 'frost', offspec: null })
    expect(withSpec(v, 'enh')).toEqual({ cls: 'SHAMAN', spec: 'enh', offspec: null })
    expect(withSpec(v, 'ele')).toEqual({ cls: 'SHAMAN', spec: 'ele', offspec: 'enh' })
  })

  it('builds a patch with the changed fields only', () => {
    const current = { name: 'Dhorin', surname: 'Barbefer', class: 'SHAMAN' as const, spec: 'rsham', offspec: 'enh', note: null }
    const form = { name: 'Dhorin', surname: 'Barbefer', cls: 'SHAMAN' as const, spec: 'rsham', offspec: 'enh', note: '' }
    expect(buildCharacterPatch(current, form)).toEqual({ ok: true, patch: {} })
    expect(buildCharacterPatch(current, { ...form, surname: '', note: ' main heal ' })).toEqual({
      ok: true,
      patch: { surname: null, note: 'main heal' },
    })
    expect(buildCharacterPatch(current, { ...form, spec: 'enh', offspec: 'enh' })).toEqual({
      ok: true,
      patch: { spec: 'enh', offspec: null },
    })
    expect(buildCharacterPatch(current, { ...form, cls: 'PALADIN', spec: 'hpal', offspec: null })).toEqual({
      ok: true,
      patch: { class: 'PALADIN', spec: 'hpal', offspec: null },
    })
    expect(buildCharacterPatch(current, { ...form, cls: 'PALADIN' })).toMatchObject({ ok: false, field: 'spec' })
    expect(buildCharacterPatch(current, { ...form, name: 'D' })).toMatchObject({ ok: false, field: 'name' })
  })

  it('reads the form fields of a character', () => {
    expect(formValues({ name: 'Kael', surname: null, class: 'HUNTER', spec: 'sv', offspec: null, note: null })).toEqual({
      name: 'Kael',
      surname: '',
      cls: 'HUNTER',
      spec: 'sv',
      offspec: null,
      note: '',
    })
  })
})

describe('character form and concurrent edits', () => {
  const before = { name: 'Dhorin', surname: 'Barbefer', class: 'SHAMAN' as const, spec: 'rsham', offspec: 'enh', note: null }
  // An officer switched Dhorin to Elemental while the player was typing a note.
  const after = { ...before, spec: 'ele', offspec: 'rsham' }

  it('lets untouched fields follow the server, so saving does not revert the other change', () => {
    const base = formValues(before)
    const typing = { ...base, note: 'Dispo le jeudi' }
    const rebased = rebaseForm(typing, base, formValues(after))
    expect(rebased).toEqual({ ...formValues(after), note: 'Dispo le jeudi' })
    expect(buildCharacterPatch(after, rebased)).toEqual({ ok: true, patch: { note: 'Dispo le jeudi' } })
    // Without the rebase the stale spec would have gone back to the server.
    expect(buildCharacterPatch(after, typing)).toMatchObject({ ok: true, patch: { spec: 'rsham', offspec: 'enh' } })
  })

  it('keeps what the user edited, and moves class, spec and offspec together', () => {
    const base = formValues(before)
    const editing = { ...base, spec: 'enh', offspec: null, surname: 'Barbe' }
    const server = formValues({ ...before, class: 'PALADIN', spec: 'hpal', offspec: null, note: 'note officier' })
    expect(rebaseForm(editing, base, server)).toEqual({
      name: 'Dhorin',
      surname: 'Barbe',
      cls: 'SHAMAN',
      spec: 'enh',
      offspec: null,
      note: 'note officier',
    })
  })

  it('changes nothing when the server copy is the same', () => {
    const base = formValues(before)
    const editing = { ...base, note: 'x' }
    expect(rebaseForm(editing, base, base)).toEqual(editing)
  })
})

describe('raid history marks', () => {
  const now = Date.parse('2026-12-10T20:00:00Z')
  const entry = (raidStatus: 'planned' | 'done' | 'cancelled', startsAt: string, attended: boolean | null) => ({ raidStatus, startsAt, attended })

  it('reads attendance, then why there is no mark yet', () => {
    expect(attendanceMark(entry('done', '2026-12-09T20:00:00Z', true), now)).toBe('present')
    expect(attendanceMark(entry('done', '2026-12-09T20:00:00Z', false), now)).toBe('absent')
    expect(attendanceMark(entry('done', '2026-12-09T20:00:00Z', null), now)).toBe('unrecorded')
    expect(attendanceMark(entry('planned', '2026-12-12T20:00:00Z', null), now)).toBe('upcoming')
    // Planned raid already started or past: waiting for the officers, not "à venir".
    expect(attendanceMark(entry('planned', '2026-12-08T20:00:00Z', null), now)).toBe('unrecorded')
    expect(attendanceMark(entry('cancelled', '2026-12-08T20:00:00Z', null), now)).toBe('cancelled')
    expect(ATTENDANCE_MARK_HINTS.upcoming).toBe('Raid à venir')
  })
})
