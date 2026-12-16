import { describe, expect, it } from 'vitest'
import { actionLabel, auditSentence } from '../../src/client/features/admin/audit.ts'
import { hasStrat, resolveTab, tabHref } from '../../src/client/features/raid/tabs.ts'
import {
  pickerGroups,
  playerSummary,
  presenceOf,
  roleHint,
  sameRows,
  wingStart,
} from '../../src/client/features/strat/strat.ts'
import { RAIDS } from '../../src/shared/game/raids.ts'
import type { RaidStrat } from '../../src/shared/strat.ts'
import type { Character, ClassKey, Signup, SignupStatus, SpecKey } from '../../src/shared/types.ts'

let nextId = 1
function su(name: string, cls: ClassKey, spec: SpecKey, status: SignupStatus = 'confirmed'): Signup {
  const id = nextId++
  const character: Character = {
    id, name, surname: null, class: cls, spec, offspec: null, race: null, level: 60, discordUserId: null, discordName: null,
    note: null, ilvl: null, gearSource: null, gearUpdatedAt: null, archived: false, createdAt: '', updatedAt: '',
  }
  return { id, raidId: 1, characterId: id, status, spec, comment: null, groupNo: null, groupPos: null, attended: null,
    source: 'web', createdAt: '', updatedAt: '', character }
}

const pick = ({ character: c }: Signup) => ({ id: c.id, name: c.name, surname: c.surname, class: c.class, spec: c.spec })

describe('strat tab', () => {
  it('exists for instances with bosses only', () => {
    expect(tabHref(7, 'strat')).toBe('/raids/7/strat')
    expect(hasStrat({ instance: 'bd' })).toBe(true)
    expect(hasStrat({ instance: 'other' })).toBe(false)
    expect(hasStrat({ instance: 'nope' })).toBe(false)
    expect(resolveTab('strat', false)).toBe('strat')
    expect(resolveTab('strat', false, false, false)).toBe('inscriptions')
  })

  it('heads each Hyjal wing once, at its first boss', () => {
    const bosses = RAIDS.hs!.bosses
    const heads = bosses.map((b, i) => [b.key, wingStart(bosses, i)])
    expect(heads.filter(([, wing]) => wing)).toEqual([
      ['ancient-of-decay', 'Verdant Labyrinth (milieu)'],
      ['anara-chillwind', 'Southern Peaks (droite)'],
      ['old-gloomlurker', 'Undergrove'],
    ])
    expect(RAIDS.bd!.bosses.every((_, i) => wingStart(RAIDS.bd!.bosses, i) === null)).toBe(true)
  })

  it('says how an assigned player stands in the raid', () => {
    const signups = [su('Bigout', 'WARRIOR', 'prot'), su('Kaelis', 'ROGUE', 'combat', 'tentative'), su('Mia', 'MAGE', 'fire', 'absent')]
    expect(signups.map((s) => presenceOf(s.characterId, signups))).toEqual(['present', 'tentative', 'absent'])
    expect(presenceOf(999, signups)).toBe('missing')
  })

  it('lists who does what player by player, the visitor first', () => {
    const bigout = su('Bigout', 'WARRIOR', 'prot')
    const kaelis = su('Kaelis', 'ROGUE', 'combat', 'bench')
    const alicia = su('Alicia', 'PRIEST', 'disc')
    const strat: RaidStrat = {
      raidId: 1,
      instance: 'bd',
      notes: [],
      assignments: [
        { bossKey: 'chillhowl', rows: [{ label: 'Tank 1', characterIds: [bigout.characterId] }], saved: true, from: null, updatedAt: null, updatedBy: null },
        { bossKey: 'amethrax', rows: [{ label: 'Tank rond', characterIds: [bigout.characterId, 404] }], saved: true, from: null, updatedAt: null, updatedBy: null },
        {
          bossKey: 'khalith',
          rows: [
            { label: 'Ralentit Khalith', characterIds: [kaelis.characterId] },
            { label: 'Dissipe le poison', characterIds: [alicia.characterId] },
          ],
          saved: false,
          from: { raidId: 3, title: 'Profondeurs du mardi', startsAt: '2026-12-15T19:30:00.000Z' },
          updatedAt: null,
          updatedBy: null,
        },
      ],
      characters: [bigout, kaelis, alicia].map(pick),
    }
    const summary = playerSummary(strat, [bigout, kaelis, alicia], kaelis.characterId)
    expect(summary.map((p) => [p.character.name, p.presence, p.tasks.map((t) => `${t.bossNo}. ${t.bossName} : ${t.label}`)])).toEqual([
      ['Kaelis', 'bench', ['5. Khalith la Tisseffroi : Ralentit Khalith']],
      ['Alicia', 'present', ['5. Khalith la Tisseffroi : Dissipe le poison']],
      ['Bigout', 'present', ['1. Froidhurle : Tank 1', '3. Améthrax : Tank rond']],
    ])
    expect(playerSummary(strat, [], null).map((p) => p.presence)).toEqual(['missing', 'missing', 'missing'])
  })

  it('offers the sign-ups for a line, the line’s role first, the absent and the taken left out', () => {
    const signups = [
      su('Zorg', 'WARRIOR', 'prot', 'tentative'),
      su('Bigout', 'PALADIN', 'pprot'),
      su('Kaelis', 'ROGUE', 'combat'),
      su('Mia', 'MAGE', 'fire', 'absent'),
      su('Alicia', 'PRIEST', 'disc'),
    ]
    const groups = pickerGroups(signups, [signups[2]!.characterId], 'tank')
    expect(groups.map((g) => [g.role, g.signups.map((s) => s.character.name)])).toEqual([
      ['tank', ['Bigout', 'Zorg']],
      ['healer', ['Alicia']],
    ])
    expect(pickerGroups(signups, []).map((g) => g.role)).toEqual(['tank', 'healer', 'melee'])
  })

  it('finds the role of a default line from its label', () => {
    expect(roleHint('bd', 'amethrax', ' tank rond ')).toBe('tank')
    expect(roleHint('bd', 'elder-tangleclaw', 'Cassent les bulles (distants)')).toBe('ranged')
    expect(roleHint('bd', 'khalith', 'Ralentit Khalith')).toBeUndefined()
    expect(roleHint('bd', 'khalith', 'Autre chose')).toBeUndefined()
  })

  it('compares lines', () => {
    const a = [{ label: 'Tank', characterIds: [1, 2] }]
    expect(sameRows(a, [{ label: 'Tank ', characterIds: [1, 2] }])).toBe(true)
    expect(sameRows(a, [{ label: 'Tank', characterIds: [2, 1] }])).toBe(false)
    expect(sameRows(a, [])).toBe(false)
  })

  it('reads well in the officers’ journal', () => {
    const raid = { name: 'Profondeurs du jeudi', unnamed: false }
    const text = (action: string) =>
      auditSentence(action, 'officer', false, null, raid)
        .map((p) => ('text' in p ? p.text : '[raid]'))
        .join('')
    expect(text('strat.assign')).toBe('a modifié les assignations de [raid]')
    expect(text('strat.copy')).toBe('a repris des assignations d’un autre raid pour [raid]')
    expect(actionLabel('strat.notes', 'officer')).toBe('a modifié les notes de strat')
  })
})
