import { describe, expect, it } from 'vitest'
import {
  CLOSED_TEXT,
  SIGNUP_GRACE_MS,
  actingAsName,
  answerKey,
  buildRoster,
  checkCharacterName,
  closedReason,
  defaultAttended,
  discordMessageUrl,
  explainSignupError,
  fullName,
  logUrlError,
  replacedNotice,
  reportChanges,
  takesComment,
  targetState,
  type ReportFields,
  type ReportFormValues,
} from '../../src/client/features/raid/roster.ts'
import { canSeeReport, resolveTab, tabHref } from '../../src/client/features/raid/tabs.ts'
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

describe('closedReason', () => {
  const startsAt = '2026-12-02T20:00:00.000Z'
  const before = new Date('2026-12-02T12:00:00.000Z')

  it('explains why sign-ups are closed', () => {
    expect(closedReason({ status: 'planned', signupsLocked: false, startsAt }, before)).toBeNull()
    expect(closedReason({ status: 'planned', signupsLocked: true, startsAt }, before)).toBe('locked')
    expect(closedReason({ status: 'done', signupsLocked: false, startsAt }, before)).toBe('done')
    expect(closedReason({ status: 'cancelled', signupsLocked: true, startsAt }, before)).toBe('cancelled')
  })

  it('closes sign-ups 12 h after the start, like the server and the Discord buttons', () => {
    expect(SIGNUP_GRACE_MS).toBe(12 * 60 * 60 * 1000)
    const raid = { status: 'planned' as const, signupsLocked: false, startsAt }
    const after = (ms: number) => new Date(Date.parse(startsAt) + ms)
    // Still open while the raid runs, and up to 12 h after its start.
    expect(closedReason(raid, after(3 * 60 * 60 * 1000))).toBeNull()
    expect(closedReason(raid, after(SIGNUP_GRACE_MS))).toBeNull()
    expect(closedReason(raid, after(SIGNUP_GRACE_MS + 1))).toBe('past')
    expect(CLOSED_TEXT.past).toBe('Ce raid est passé : les inscriptions sont closes.')
    // The other reasons say more.
    expect(closedReason({ ...raid, signupsLocked: true }, after(SIGNUP_GRACE_MS + 1))).toBe('locked')
    expect(closedReason({ ...raid, status: 'done' }, after(SIGNUP_GRACE_MS + 1))).toBe('done')
  })
})

describe('buildRoster', () => {
  it('puts present players in role columns and the rest in sections', () => {
    const roster = buildRoster([
      su('Tank', 'WARRIOR', 'prot'),
      su('Heal', 'PRIEST', 'disc', 'late'),
      su('Surv', 'HUNTER', 'sv'),
      su('Mm', 'HUNTER', 'mm'),
      su('Shock', 'PALADIN', 'shock'),
      su('Maybe', 'MAGE', 'frost', 'tentative'),
      su('Sub', 'ROGUE', 'combat', 'bench'),
      su('Away', 'DRUID', 'bear', 'absent'),
    ])
    expect(roster.present).toBe(5)
    expect(roster.byRole.tank.map((s) => s.character.name)).toEqual(['Tank'])
    expect(roster.byRole.healer.map((s) => s.character.name)).toEqual(['Heal'])
    expect(roster.byRole.melee.map((s) => s.character.name)).toEqual(['Surv', 'Shock'])
    expect(roster.byRole.ranged.map((s) => s.character.name)).toEqual(['Mm'])
    expect(roster.tentative.map((s) => s.character.name)).toEqual(['Maybe'])
    expect(roster.bench.map((s) => s.character.name)).toEqual(['Sub'])
    expect(roster.absent.map((s) => s.character.name)).toEqual(['Away'])
  })

  it('compares role counts with the guideline', () => {
    expect(targetState(1, [2, 3])).toBe('low')
    expect(targetState(2, [2, 3])).toBe('ok')
    expect(targetState(4, [2, 3])).toBe('high')
    expect(targetState(4, undefined)).toBeNull()
  })

  it('defaults attendance to the planned presence', () => {
    expect(defaultAttended({ status: 'confirmed', attended: null })).toBe(true)
    expect(defaultAttended({ status: 'late', attended: null })).toBe(true)
    expect(defaultAttended({ status: 'bench', attended: null })).toBe(false)
    expect(defaultAttended({ status: 'bench', attended: true })).toBe(true)
    expect(defaultAttended({ status: 'confirmed', attended: false })).toBe(false)
  })

  it('asks for a comment unless the player simply comes', () => {
    expect(takesComment('confirmed')).toBe(false)
    expect(takesComment(null)).toBe(false)
    expect(takesComment('late')).toBe(true)
    expect(takesComment('absent')).toBe(true)
  })
})

describe('checkCharacterName', () => {
  it('normalises a first name and a surname', () => {
    expect(checkCharacterName(' esteban ', 'DELSOL')).toEqual({ ok: true, name: 'Esteban', surname: 'Delsol' })
    expect(checkCharacterName('éloïse', '')).toEqual({ ok: true, name: 'Éloïse', surname: null })
  })

  it('splits a full name typed in the first field', () => {
    expect(checkCharacterName('Esteban Delsol', '')).toEqual({ ok: true, name: 'Esteban', surname: 'Delsol' })
    expect(checkCharacterName('Esteban-Delsol', '')).toEqual({ ok: true, name: 'Esteban', surname: 'Delsol' })
  })

  it('rejects what the server would refuse', () => {
    expect(checkCharacterName('', '')).toMatchObject({ ok: false, field: 'name' })
    expect(checkCharacterName('E', '')).toMatchObject({ ok: false, field: 'name' })
    expect(checkCharacterName('Ana Maria Lopez', '')).toMatchObject({ ok: false, field: 'name' })
    expect(checkCharacterName('Esteban', 'Del Sol')).toMatchObject({ ok: false, field: 'surname' })
    expect(checkCharacterName('Esteban2', '')).toMatchObject({ ok: false, field: 'name' })
  })

  it('formats full names', () => {
    expect(fullName({ name: 'Esteban', surname: 'Delsol' })).toBe('Esteban Delsol')
    expect(fullName({ name: 'Esteban', surname: null })).toBe('Esteban')
  })

  it('says who a sign-up replaced', () => {
    expect(replacedNotice([])).toBeNull()
    expect(replacedNotice([su('Nyx', 'ROGUE', 'assa')])).toBe('Nyx ne compte plus pour ce raid : un seul perso par compte Discord.')
  })
})

describe('explainSignupError', () => {
  const apiError = (status: number, message: string) => Object.assign(new Error(message), { status, code: 'x' })

  it('adds hints for the known sign-up errors', () => {
    const taken = explainSignupError(apiError(400, 'Esteban est déjà dans le roster avec une autre classe'))
    expect(taken.message).toBe('Esteban est déjà dans le roster avec une autre classe')
    expect(taken.hint).toMatch(/« Changer »/)
    expect(explainSignupError(apiError(400, 'Nom de personnage invalide (lettres uniquement)')).hint).toMatch(/lettres/)
    expect(explainSignupError(apiError(409, 'Esteban Delsol existe déjà dans le roster')).hint).toMatch(/recréer/)
    expect(explainSignupError(apiError(409, 'Esteban est archivé')).hint).toMatch(/réactiver/)
  })

  it('flags closed raids so the page refreshes', () => {
    for (const msg of [
      'Les inscriptions de ce raid sont fermées',
      'Ce raid est annulé',
      'Ce raid est terminé',
      'Ce raid est passé, les inscriptions sont closes',
    ])
      expect(explainSignupError(apiError(409, msg))).toMatchObject({ refresh: true, hint: expect.stringMatching(/officier/) })
    expect(explainSignupError(apiError(500, 'Erreur interne'))).toEqual({ message: 'Erreur interne', hint: null, refresh: false })
    expect(explainSignupError('boom').message).toBe('boom')
  })

  it('explains a raid or a character deleted meanwhile', () => {
    expect(explainSignupError(apiError(404, 'Raid introuvable'))).toMatchObject({ refresh: true, hint: expect.stringMatching(/supprimé/) })
    expect(explainSignupError(apiError(404, 'Personnage introuvable'))).toMatchObject({
      refresh: false,
      hint: expect.stringMatching(/Ce n’est pas toi/),
    })
  })
})

describe('sign-up form helpers', () => {
  it('keeps actingAs within the server limit', () => {
    const long = { name: 'Abcdefghijklmnopqrstuvwx', surname: 'Abcdefghijklmnopqrstuvwy' }
    expect(checkCharacterName(long.name, long.surname).ok).toBe(true)
    expect(actingAsName(long)).toHaveLength(40)
    expect(actingAsName({ name: 'Esteban', surname: 'Delsol' })).toBe('Esteban Delsol')
  })

  it('keys the answer form on the stored answer only', () => {
    const base = su('Esteban', 'WARRIOR', 'prot', 'late')
    const key = answerKey(base.character, base)
    // Group moves and attendance bump updatedAt but keep the answer.
    const moved: Signup = { ...base, groupNo: 2, groupPos: 3, attended: true, updatedAt: 'later' }
    expect(answerKey(base.character, moved)).toBe(key)
    expect(answerKey(base.character, { ...base, status: 'confirmed' })).not.toBe(key)
    expect(answerKey(base.character, { ...base, spec: 'fury' })).not.toBe(key)
    expect(answerKey(base.character, { ...base, comment: 'vers 21 h 30' })).not.toBe(key)
    expect(answerKey({ ...base.character, class: 'PALADIN' }, base)).not.toBe(key)
    expect(answerKey(base.character, null)).not.toBe(key)
  })
})

describe('links', () => {
  it('builds Discord message links only when complete', () => {
    expect(discordMessageUrl('1', '2', '3')).toBe('https://discord.com/channels/1/2/3')
    expect(discordMessageUrl(null, '2', '3')).toBeNull()
    expect(discordMessageUrl('1', '2', null)).toBeNull()
  })

  it('checks the logs link like the server', () => {
    expect(logUrlError('')).toBeNull()
    expect(logUrlError('https://www.warcraftlogs.com/reports/abc')).toBeNull()
    expect(logUrlError('http://example.com')).toMatch(/https/)
    expect(logUrlError('https://exa mple.com')).toMatch(/https/)
  })
})

describe('raid tabs', () => {
  it('maps tabs to URLs and back', () => {
    expect(tabHref(7, 'inscriptions')).toBe('/raids/7')
    expect(tabHref(7, 'groupes')).toBe('/raids/7/groupes')
    expect(resolveTab(undefined, false)).toBe('inscriptions')
    expect(resolveTab('compo', false)).toBe('compo')
    expect(resolveTab('nope', true)).toBe('inscriptions')
  })

  it('shows the report to officers, and to everyone once the raid is done', () => {
    expect(canSeeReport({ status: 'planned' }, true)).toBe(true)
    expect(canSeeReport({ status: 'planned' }, false)).toBe(false)
    expect(canSeeReport({ status: 'done' }, false)).toBe(true)
    expect(resolveTab('bilan', false)).toBe('inscriptions')
    expect(resolveTab('bilan', true)).toBe('bilan')
  })
})

describe('reportChanges', () => {
  const bosses = ['lucifron', 'magmadar', 'gehennas']
  const seed: ReportFields = { logUrl: 'https://www.warcraftlogs.com/reports/a', report: 'GG', bossesKilled: ['lucifron'] }
  const form = (changes: Partial<ReportFormValues> = {}): ReportFormValues => ({
    logUrl: 'https://www.warcraftlogs.com/reports/a',
    report: 'GG',
    killed: new Set(['lucifron']),
    ...changes,
  })

  it('leaves out what the officer did not change', () => {
    expect(reportChanges(seed, form(), bosses)).toEqual({})
    // Blank space around the texts is no change.
    expect(reportChanges(seed, form({ logUrl: ' https://www.warcraftlogs.com/reports/a ', report: 'GG\n' }), bosses)).toEqual({})
    // Nor the same bosses saved in another order.
    expect(reportChanges({ ...seed, bossesKilled: ['magmadar', 'lucifron'] }, form({ killed: new Set(['lucifron', 'magmadar']) }), bosses)).toEqual({})
    // Nor a saved boss the form cannot show (left from another instance).
    expect(reportChanges({ ...seed, bossesKilled: ['onyxia', 'lucifron'] }, form(), bosses)).toEqual({})
  })

  it('sends each changed field in the shape the server stores', () => {
    expect(reportChanges(seed, form({ logUrl: '  ' }), bosses)).toEqual({ logUrl: null })
    expect(reportChanges(seed, form({ report: ' Wipe sur Magmadar ' }), bosses)).toEqual({ report: 'Wipe sur Magmadar' })
    expect(reportChanges(seed, form({ killed: new Set(['magmadar', 'lucifron']) }), bosses)).toEqual({
      bossesKilled: ['lucifron', 'magmadar'],
    })
    expect(reportChanges({ logUrl: null, report: null, bossesKilled: [] }, form(), bosses)).toEqual({
      logUrl: 'https://www.warcraftlogs.com/reports/a',
      report: 'GG',
      bossesKilled: ['lucifron'],
    })
  })

  it('compares with what was last saved', () => {
    // After a save the form re-seeds with what it sent: saving again sends nothing new.
    const sent = reportChanges(seed, form({ report: 'Full clear' }), bosses)
    expect(reportChanges({ ...seed, ...sent }, form({ report: 'Full clear' }), bosses)).toEqual({})
  })
})
