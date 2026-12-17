// Récap tab: numbers and durations in French, chart scales and colours, players named in a
// recap, its text, the layout of its blocks, and where the tab sits in the raid page.

import { describe, expect, it } from 'vitest'
import {
  blockEdges,
  blockSpans,
  formatDuration,
  formatTick,
  formatValue,
  nameKey,
  niceTicks,
  playerIndex,
  SERIES_COLORS,
  seriesColors,
  leaderPath,
  spreadLabels,
  valueAt,
  type RecapCharacter,
} from '../../src/client/features/recap/format.ts'
import { parseRich } from '../../src/client/features/recap/RichText.tsx'
import { canSeeReport, defaultTab, resolveTab, tabHref } from '../../src/client/features/raid/tabs.ts'
import { frenchSpaces, recapHeadingIds, recapSectionIds } from '../../src/shared/recap.ts'

/** Narrow no-break space: between thousands, and before a unit or %. */
const S = '\u202f'
/** No-break space: before k and M in compact figures (as Intl writes them). */
const NB = '\u00a0'

describe('recap numbers', () => {
  it('writes durations as minutes and seconds', () => {
    expect(formatDuration(219.9)).toBe('3:40')
    expect(formatDuration(59.4)).toBe('0:59')
    expect(formatDuration(3960)).toBe(`1${S}h${S}06`)
    expect(formatDuration(-3)).toBe('0:00')
  })

  it('writes values the French way, as the document asks', () => {
    expect(formatValue(842098)).toBe(`842${S}098`)
    expect(formatValue(3509.4)).toBe(`3${S}509,4`)
    expect(formatValue(914, { unit: 'DPS' })).toBe(`914${S}DPS`)
    expect(formatValue(29.1, { format: 'percent' })).toBe(`29,1${S}%`)
    expect(formatValue(4.2, { format: 'percent', decimals: 0 })).toBe(`4${S}%`)
    expect(formatValue(51086, { format: 'compact' })).toBe(`51,1${NB}k`)
    expect(formatValue(231, { format: 'duration' })).toBe('3:51')
  })

  it('keeps axis ticks short', () => {
    expect(formatTick(12000)).toBe(`12${NB}k`)
    expect(formatTick(2500)).toBe(`2${S}500`)
    expect(formatTick(0.5, {}, 0.5)).toBe('0,5')
    expect(formatTick(120, { format: 'duration' })).toBe('2:00')
    expect(formatTick(50, { format: 'percent' })).toBe(`50${S}%`)
  })
})

describe('chart scales', () => {
  it('lands on round values', () => {
    expect(niceTicks(0, 100)).toEqual({ min: 0, max: 100, step: 20, values: [0, 20, 40, 60, 80, 100] })
    expect(niceTicks(2716, 3833, 4).values).toEqual([2500, 3000, 3500, 4000])
    expect(niceTicks(0.1, 0.9, 4).values).toEqual([0, 0.2, 0.4, 0.6, 0.8, 1])
    expect(niceTicks(0, 9, 4).values).toEqual([0, 2.5, 5, 7.5, 10])
  })

  it('counts time in minutes on a fight', () => {
    expect(niceTicks(0, 235, 5, 'duration').values).toEqual([0, 60, 120, 180, 240])
    expect(niceTicks(0, 40, 4, 'duration').step).toBe(10)
  })

  it('survives a flat or reversed range', () => {
    expect(niceTicks(5, 5).values.length).toBeGreaterThan(1)
    expect(niceTicks(0, 0).values).toContain(0)
    expect(niceTicks(10, 0).values).toEqual(niceTicks(0, 10).values)
    expect(niceTicks(Number.NaN, 1)).toEqual({ min: 0, max: 1, step: 1, values: [0, 1] })
  })

  it('reads a series between its points, never past its ends', () => {
    const hp: [number, number][] = [[0, 100], [60, 50], [120, 0]]
    expect(valueAt(hp, 30)).toBe(75)
    expect(valueAt(hp, 60)).toBe(50)
    expect(valueAt(hp, 120)).toBe(0)
    expect(valueAt(hp, -1)).toBeNull()
    expect(valueAt(hp, 121)).toBeNull()
    expect(valueAt([], 0)).toBeNull()
  })
})

describe('series colours', () => {
  it('gives series their colour in a fixed order', () => {
    expect(seriesColors(3)).toEqual(SERIES_COLORS.slice(0, 3))
    expect(seriesColors(3)).toEqual(seriesColors(5).slice(0, 3))
  })

  it('brightens pull after pull, the last the brightest', () => {
    expect(seriesColors(1, 'ordinal')).toEqual(['#f8c970'])
    expect(seriesColors(4, 'ordinal')).toEqual(['#7b5e22', '#ab8741', '#c49d50', '#f8c970'])
    expect(new Set(seriesColors(6, 'ordinal')).size).toBe(6)
  })
})

describe('players named in a recap', () => {
  const c = (id: number, name: string, surname: string | null): RecapCharacter => ({ id, name, surname, class: 'PRIEST', spec: 'holy' })
  const pape = c(1, 'Le', 'Pape')
  const cassoulet = c(2, 'Le', 'Cassoulet')
  const waut = c(3, 'Waut', 'Brisenuit')
  const thorns = c(4, 'Thorns', 'Azraël')
  const otherWaut = c(5, 'Waut', null)
  const benched = c(6, 'Patah', 'Krep')

  it('compares names without case nor accents', () => {
    expect(nameKey('  Guerrier   Puissant ')).toBe('guerrier puissant')
    expect(nameKey('Thorns AZRAËL')).toBe('thorns azrael')
  })

  it('finds a player by full name, or by a first name nobody else has', () => {
    const find = playerIndex([pape, cassoulet, waut, thorns], [otherWaut, benched, pape])
    expect(find('Le Pape')).toBe(pape)
    expect(find('le cassoulet')).toBe(cassoulet)
    expect(find('Thorns Azrael')).toBe(thorns)
    // Two players of the raid answer to "Le".
    expect(find('Le')).toBeNull()
    // The raid's Waut wins over the roster's.
    expect(find('Waut')).toBe(waut)
    expect(find('Patah')).toBe(benched)
    expect(find('Personne')).toBeNull()
  })
})

describe('recap text', () => {
  it('reads paragraphs, points and sub-points', () => {
    const text = [
      'Premier essai',
      'sur deux lignes.',
      '',
      'À revoir :',
      '- les tanks',
      '  - le placement',
      '    au fond de la salle',
      '- les soigneurs',
    ].join('\n')
    expect(parseRich(text)).toEqual([
      { type: 'p', text: 'Premier essai sur deux lignes.' },
      { type: 'p', text: 'À revoir :' },
      {
        type: 'ul',
        items: [
          { text: 'les tanks', depth: 0 },
          { text: 'le placement au fond de la salle', depth: 1 },
          { text: 'les soigneurs', depth: 0 },
        ],
      },
    ])
  })

  it('never starts a list with a sub-point', () => {
    expect(parseRich('  - perdu\r\n- trouvé')).toEqual([
      { type: 'ul', items: [{ text: 'perdu', depth: 0 }, { text: 'trouvé', depth: 0 }] },
    ])
  })
})

describe('recap typography', () => {
  it('keeps numbers, units and French punctuation on one line', () => {
    expect(frenchSpaces('de 2 716 à 3 833 : +41 % !')).toBe(`de 2${S}716 à 3${S}833${NB}: +41${S}%${S}!`)
    expect(frenchSpaces('« Puits » ; enfin ?')).toBe(`«${NB}Puits${NB}»${S}; enfin${S}?`)
  })

  it('leaves times, links and plain words alone', () => {
    for (const text of ['Pull 2 21:33', 'https://example.com/a', '10 morts', 'Note: rien', '- un point\n  - un sous-point'])
      expect(frenchSpaces(text)).toBe(text)
  })
})

describe('recap layout', () => {
  type Kind = 'full' | 'half' | undefined | 'H'
  const blocks = (list: Kind[]) =>
    list.map((k) => (k === 'H' ? { type: 'heading' as const, span: undefined } : { type: 'text' as const, span: k }))

  it('pairs half blocks two by two, a lone half block takes the whole width', () => {
    const spans = (...list: Kind[]) => blockSpans(blocks(list))
    expect(spans('half', 'half', undefined, 'half')).toEqual(['half', 'half', 'full', 'full'])
    expect(spans('half', 'full', 'half', 'half')).toEqual(['full', 'full', 'half', 'half'])
    expect(spans('half', 'half', 'half')).toEqual(['half', 'half', 'full'])
    expect(spans()).toEqual([])
  })

  it('never pairs across a heading, and a heading takes the whole width', () => {
    expect(blockSpans(blocks(['half', 'H', 'half', 'half']))).toEqual(['full', 'full', 'half', 'half'])
    expect(blockSpans([{ type: 'heading', span: 'half' }, { type: 'text', span: 'half' }])).toEqual(['full', 'full'])
  })

  it('tells which blocks open or close their section or part', () => {
    const edges = (...list: Kind[]) => blockEdges(blocks(list)).map((e) => `${e.first ? 'F' : '-'}${e.last ? 'L' : '-'}`)
    // A half pair is one row: both blocks open the section.
    expect(edges('half', 'half', 'full', 'half')).toEqual(['F-', 'F-', '--', '-L'])
    expect(edges('full', 'half', 'half')).toEqual(['F-', '-L', '-L'])
    expect(edges('full')).toEqual(['FL'])
    // The row before a heading closes a part: the heading's rule follows it.
    expect(edges('H', 'full', 'half', 'half', 'H', 'full')).toEqual(['F-', '--', '-L', '-L', '--', '-L'])
    expect(edges()).toEqual([])
  })

  it('gives each section its own anchor', () => {
    const ids = recapSectionIds(
      ['Puits du chagrin', 'Puits du chagrin', 'Puits du chagrin 2', 'Énorme !', '???'].map((title) => ({ title })),
    )
    expect(ids).toEqual([
      'recap-puits-du-chagrin',
      'recap-puits-du-chagrin-2',
      'recap-puits-du-chagrin-2-2',
      'recap-enorme',
      'recap-section-5',
    ])
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('gives each heading of a section an anchor under the section’s', () => {
    const ids = recapHeadingIds('recap-puits', [
      { type: 'text', text: 'Avant' },
      { type: 'heading', text: 'DPS sur le boss' },
      { type: 'heading', text: 'DPS sur le boss' },
      { type: 'heading', text: '!!!' },
    ])
    expect(ids).toEqual([null, 'recap-puits--dps-sur-le-boss', 'recap-puits--dps-sur-le-boss-2', 'recap-puits--partie-4'])
  })

  it('spreads end labels that would overlap around their lines, inside the plot', () => {
    // Two lines ending together: one name above, one below.
    expect(spreadLabels([155, 156, 205, 220], 13, 10, 230)).toEqual([149, 162, 205, 220])
    // Past the bottom: the group moves up as a whole.
    expect(spreadLabels([220, 221, 222], 13, 10, 225)).toEqual([199, 212, 225])
    expect(spreadLabels([5, 6], 13, 10, 225)).toEqual([10, 23])
    // A group that grows reaches back to the one above it.
    expect(spreadLabels([100, 110, 111], 10, 0, 300)).toEqual([97, 107, 117])
    expect(spreadLabels([], 13, 0, 100)).toEqual([])
  })

  it('routes leaders around the end dots of other lines', () => {
    // Beside its dot: a level run from under the dot.
    expect(leaderPath(100, 50, 160, 53, [])).toBe('M100,53H160')
    // Off its dot's height: down from the dot's edge, then level.
    expect(leaderPath(100, 50, 160, 66, [])).toBe('M100,56V66H160')
    expect(leaderPath(100, 50, 160, 40, [])).toBe('M100,44V40H160')
    // A dot on the way breaks the run; one far from its height does not.
    expect(leaderPath(100, 50, 160, 53, [[120, 55], [140, 80]])).toBe('M100,53H112M128,53H160')
    // Two dots close together make one break, and a break may reach the label.
    expect(leaderPath(100, 50, 160, 53, [[120, 55], [130, 50]])).toBe('M100,53H112M138,53H160')
    expect(leaderPath(100, 50, 160, 53, [[155, 53]])).toBe('M100,53H147')
    // To a label left of the dot.
    expect(leaderPath(100, 50, 40, 53, [[70, 50]])).toBe('M100,53H78M62,53H40')
  })
})

describe('recap tab', () => {
  it('is public once the raid is done or a recap is out, for officers all along', () => {
    expect(canSeeReport({ status: 'planned' }, false)).toBe(false)
    expect(canSeeReport({ status: 'planned', recapAt: null }, false)).toBe(false)
    expect(canSeeReport({ status: 'planned', recapAt: '2026-12-16T09:00:00.000Z' }, false)).toBe(true)
    expect(canSeeReport({ status: 'done' }, false)).toBe(true)
    expect(canSeeReport({ status: 'planned' }, true)).toBe(true)
  })

  it('opens a finished raid on its recap', () => {
    expect(defaultTab({ status: 'done' }, true)).toBe('recap')
    expect(defaultTab({ status: 'done' }, false)).toBe('inscriptions')
    expect(defaultTab({ status: 'planned' }, true)).toBe('inscriptions')
    expect(tabHref(7, 'recap', 'recap')).toBe('/raids/7')
    expect(tabHref(7, 'inscriptions', 'recap')).toBe('/raids/7/inscriptions')
    expect(resolveTab(undefined, true, false, true, 'recap')).toBe('recap')
    expect(resolveTab('inscriptions', true, false, true, 'recap')).toBe('inscriptions')
    expect(resolveTab('nope', true, false, true, 'recap')).toBe('recap')
  })

  it('keeps old Bilan links working', () => {
    expect(resolveTab('bilan', true)).toBe('recap')
    expect(resolveTab('bilan', false)).toBe('inscriptions')
    expect(resolveTab('recap', false)).toBe('inscriptions')
    expect(resolveTab('constructor', true)).toBe('inscriptions')
  })
})
