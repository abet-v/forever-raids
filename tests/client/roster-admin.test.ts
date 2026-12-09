import { describe, expect, it } from 'vitest'
import {
  GONE_TEXT,
  actionLabel,
  actorIsCharacter,
  actorLabel,
  auditDetail,
  auditFallbackName,
  auditLayout,
  auditSentence,
  parseActor,
  type ActorKind,
  type AuditTarget,
} from '../../src/client/features/admin/audit.ts'
import { botState, groupChannels, reminderLabel, reminderOptions } from '../../src/client/features/admin/discord.ts'

describe('audit actors', () => {
  it('parses the actor strings written by the server', () => {
    expect(parseActor('officer')).toMatchObject({ kind: 'officer', name: null })
    expect(parseActor('officer:Brug')).toMatchObject({ kind: 'officer', name: 'Brug' })
    expect(parseActor('web')).toMatchObject({ kind: 'web', name: null })
    expect(parseActor('web:Jaina:Port')).toMatchObject({ kind: 'web', name: 'Jaina:Port' })
    expect(parseActor('discord:123456789')).toMatchObject({ kind: 'discord', discordId: '123456789' })
    expect(parseActor('system')).toMatchObject({ kind: 'system' })
    expect(parseActor('cron')).toMatchObject({ kind: 'other', name: 'cron' })
  })

  it('says who did it', () => {
    expect(actorLabel(parseActor('officer'))).toBe('Un officier')
    expect(actorLabel(parseActor('officer:Brug'))).toBe('Brug (officier)')
    expect(actorLabel(parseActor('web'))).toBe('Quelqu’un sur le site')
    expect(actorLabel(parseActor('web:Jaina'))).toBe('Jaina')
    expect(actorLabel(parseActor('discord:1'))).toBe('Quelqu’un sur Discord')
    expect(actorLabel(parseActor('discord:1'), 'jaina#0')).toBe('jaina#0 (Discord)')
    expect(actorLabel(parseActor('system'))).toBe('Le site')
  })
})

describe('audit actions', () => {
  it('maps actions to French verbs', () => {
    expect(actionLabel('character.create')).toBe('a créé le perso')
    expect(actionLabel('signup.update')).toBe('a changé son inscription')
    expect(actionLabel('raid.groups')).toBe('a placé les groupes')
    expect(actionLabel('raid.attendance')).toBe('a noté la présence')
    expect(actionLabel('settings.update')).toBe('a modifié les réglages')
    expect(actionLabel('settings.armory_guild')).toBe('a vérifié la guilde sur l’armurerie')
    expect(actionLabel('bot.restart')).toBe('a fait « bot.restart »')
  })

  it('uses the third person for officers acting on sign-ups', () => {
    expect(actionLabel('signup.create', 'officer')).toBe('a inscrit')
    expect(actionLabel('signup.create', 'web')).toBe('s’est inscrit')
    expect(actionLabel('raid.groups', 'officer')).toBe('a placé les groupes')
  })
})

describe('audit details', () => {
  it('lists changed fields in French', () => {
    expect(auditDetail({ action: 'character.update', details: '["spec","offspec"]' })).toBe('spé, offspec')
    expect(auditDetail({ action: 'raid.update', details: '["startsAt","bossesKilled"]' })).toBe('date, boss tués')
    expect(auditDetail({ action: 'settings.update', details: '["reminderMinutes"]' })).toBe('rappel')
    expect(auditDetail({ action: 'character.update', details: '[]' })).toBeNull()
  })

  it('translates sign-up statuses and patches', () => {
    expect(auditDetail({ action: 'signup.create', details: 'confirmed' })).toBe('Présent')
    expect(auditDetail({ action: 'signup.update', details: 'late (remplace Alpha)' })).toBe('En retard (remplace Alpha)')
    expect(auditDetail({ action: 'signup.update', details: '{"status":"absent","comment":"boulot"}' })).toBe('Absent · commentaire')
    expect(auditDetail({ action: 'signup.update', details: '{"groupNo":2,"groupPos":1}' })).toBe('groupe 2')
    expect(auditDetail({ action: 'signup.update', details: '{"groupNo":null,"groupPos":null}' })).toBe('hors groupe')
    expect(auditDetail({ action: 'signup.update', details: '{"attended":true}' })).toBe('présent au raid')
    expect(auditDetail({ action: 'signup.update', details: '{"spec":"frost"}' })).toBe('spé Givre')
  })

  it('names the gear source', () => {
    expect(auditDetail({ action: 'character.gear', details: 'addon (17 objets)' })).toBe('Add-on, 17 objets')
    expect(auditDetail({ action: 'character.gear', details: 'armory (19 objets)' })).toBe('Armurerie Blizzard, 19 objets')
  })

  it('keeps other details and hides names that only repeat the target', () => {
    expect(auditDetail({ action: 'raid.groups', details: '12 places' })).toBe('12 places')
    expect(auditDetail({ action: 'raid.groups', details: '1 places' })).toBe('1 place')
    expect(auditDetail({ action: 'raid.attendance', details: '1 joueurs' })).toBe('1 joueur')
    expect(auditDetail({ action: 'raid.attendance', details: '18 joueurs' })).toBe('18 joueurs')
    expect(auditDetail({ action: 'raid.delete', details: 'MC du mardi' })).toBeNull()
    expect(auditFallbackName({ action: 'raid.delete', details: 'MC du mardi' })).toBe('MC du mardi')
    expect(auditFallbackName({ action: 'character.delete', details: 'Alpha' })).toBe('Alpha')
    expect(auditFallbackName({ action: 'raid.groups', details: '12 places' })).toBeNull()
    expect(auditDetail({ action: 'signup.delete', details: null })).toBeNull()
  })
})

describe('discord settings', () => {
  it('reads the bot state', () => {
    expect(botState({ enabled: false, ready: false })).toBe('unconfigured')
    expect(botState({ enabled: true, ready: false })).toBe('offline')
    expect(botState({ enabled: true, ready: true })).toBe('connected')
  })

  it('groups channels by category, uncategorised first, in Discord order', () => {
    const groups = groupChannels([
      { id: '1', name: 'annonces', parent: 'Raids' },
      { id: '2', name: 'general', parent: null },
      { id: '3', name: 'inscriptions', parent: 'Raids' },
      { id: '4', name: 'off-topic', parent: 'Détente' },
    ])
    expect(groups.map((g) => [g.parent, g.channels.map((c) => c.name)])).toEqual([
      [null, ['general']],
      ['Raids', ['annonces', 'inscriptions']],
      ['Détente', ['off-topic']],
    ])
    expect(groupChannels([])).toEqual([])
  })

  it('offers the usual reminders plus the current value', () => {
    expect(reminderLabel(0)).toBe('Désactivé')
    expect(reminderLabel(30)).toBe('30 min avant')
    expect(reminderLabel(60)).toBe('1 h avant')
    expect(reminderLabel(90)).toBe('1 h 30 avant')
    expect(reminderOptions(30)).toEqual([0, 15, 30, 60, 120])
    expect(reminderOptions(45)).toEqual([0, 15, 30, 45, 60, 120])
  })
})

describe('audit sentence layout', () => {
  const jaina = { name: 'Jaina', surname: 'Portvaillant', discordUserId: '42' }
  it('recognises a player acting on their own character', () => {
    expect(actorIsCharacter(parseActor('web:jaina'), jaina)).toBe(true)
    expect(actorIsCharacter(parseActor('web:Jaina Portvaillant'), jaina)).toBe(true)
    expect(actorIsCharacter(parseActor('web:Thrall'), jaina)).toBe(false)
    expect(actorIsCharacter(parseActor('discord:42'), jaina)).toBe(true)
    expect(actorIsCharacter(parseActor('discord:7'), jaina)).toBe(false)
    // An officer signing up their own character (actingAs is the full name).
    expect(actorIsCharacter(parseActor('officer:Jaina Portvaillant'), jaina)).toBe(true)
    expect(actorIsCharacter(parseActor('officer:Thrall'), jaina)).toBe(false)
    expect(actorIsCharacter(parseActor('officer'), jaina)).toBe(false)
    expect(actorIsCharacter(parseActor('armory:auto'), jaina)).toBe(false)
    expect(actorIsCharacter(parseActor('web'), jaina)).toBe(false)
    expect(actorIsCharacter(parseActor('web:Jaina'), null)).toBe(false)
  })

  it('places the character and the raid', () => {
    expect(auditLayout('signup.create', 'officer', false)).toEqual({ character: 'object', raidPrefix: 'à' })
    expect(auditLayout('signup.create', 'web', true)).toEqual({ character: 'hidden', raidPrefix: 'à' })
    expect(auditLayout('signup.update', 'web', false)).toEqual({ character: 'with', raidPrefix: 'à' })
    expect(auditLayout('raid.groups', 'officer', false)).toEqual({ character: 'object', raidPrefix: 'de' })
    expect(auditLayout('raid.create', 'officer', false)).toEqual({ character: 'object', raidPrefix: '' })
    expect(auditLayout('character.update', 'web', true)).toEqual({ character: 'object', raidPrefix: '' })
  })

  it('words an officer signing up their own character like a member', () => {
    // "Brug (officier) s’est inscrit à MC", not "Brug (officier) a inscrit Brug à MC".
    expect(auditLayout('signup.create', 'officer', true)).toEqual({ character: 'hidden', raidPrefix: 'à' })
    expect(actionLabel('signup.create', 'officer', true)).toBe('s’est inscrit')
    expect(actionLabel('signup.delete', 'officer', true)).toBe('a retiré son inscription')
    expect(actionLabel('signup.delete', 'officer', false)).toBe('a retiré l’inscription de')
    // Only sign-ups have an officer wording.
    expect(actionLabel('character.gear', 'officer', true)).toBe('a mis à jour le stuff de')
  })
})

describe('automatic armory refresh in the journal', () => {
  it('names the actor "armory:auto" in French', () => {
    const actor = parseActor('armory:auto')
    expect(actor).toMatchObject({ kind: 'armory', name: null, discordId: null })
    expect(actorLabel(actor)).toBe('L’actualisation automatique')
  })

  it('counts items with the right plural, including the emptied snapshot', () => {
    expect(auditDetail({ action: 'character.gear', details: 'armory (0 objets)' })).toBe('Armurerie Blizzard, aucun objet')
    expect(auditDetail({ action: 'character.gear', details: 'addon (1 objets)' })).toBe('Add-on, 1 objet')
    expect(auditDetail({ action: 'character.gear', details: 'raiderio (16 objets)' })).toBe('Raider.IO, 16 objets')
    expect(auditDetail({ action: 'character.gear', details: 'futur (3 objets)' })).toBe('futur (3 objets)')
  })

  it('says when the gear was dropped because the armory no longer shows it', () => {
    expect(actionLabel('character.gear_cleared', 'armory')).toBe('a effacé le stuff de')
    expect(
      auditSentence('character.gear_cleared', 'armory', false, { name: 'Orwen', unnamed: false }, null)
        .map((part) => ('text' in part ? part.text : `[${part.target}]`))
        .join(''),
    ).toBe('a effacé le stuff d’[character]')
  })
})

describe('audit lookups', () => {
  it('never reads Object.prototype for unknown keys', () => {
    expect(actionLabel('constructor')).toBe('a fait « constructor »')
    expect(actionLabel('toString', 'officer')).toBe('a fait « toString »')
    expect(auditDetail({ action: 'character.update', details: '["constructor","note"]' })).toBe('constructor, note')
    expect(auditDetail({ action: 'character.gear', details: 'constructor (3 objets)' })).toBe('constructor (3 objets)')
  })
})

describe('audit sentences', () => {
  const named = (name: string): AuditTarget => ({ name, unnamed: false })
  const goneCharacter: AuditTarget = { name: GONE_TEXT.character, unnamed: true }
  const goneRaid: AuditTarget = { name: GONE_TEXT.raid, unnamed: true }
  /** The sentence as text, the character and the raid in brackets. */
  const say = (action: string, actor: ActorKind, character: AuditTarget | null, raid: AuditTarget | null, self = false) =>
    auditSentence(action, actor, self, character, raid)
      .map((part) => ('text' in part ? part.text : `[${part.target === 'character' ? character?.name : raid?.name}]`))
      .join('')

  it('places the character and the raid', () => {
    expect(say('signup.create', 'officer', named('Jaina'), named('MC du mardi'))).toBe('a inscrit [Jaina] à [MC du mardi]')
    expect(say('signup.update', 'web', named('Jaina'), named('MC du mardi'))).toBe(
      'a changé son inscription à [MC du mardi] avec [Jaina]',
    )
    expect(say('signup.create', 'web', named('Jaina'), named('MC du mardi'), true)).toBe('s’est inscrit à [MC du mardi]')
    expect(say('raid.announce', 'discord', null, named('MC du mardi'))).toBe('a annoncé sur Discord le raid [MC du mardi]')
    expect(say('raid.delete', 'officer', null, named('MC du mardi'))).toBe('a supprimé le raid [MC du mardi]')
    expect(say('settings.update', 'officer', null, null)).toBe('a modifié les réglages')
  })

  it('elides "de" before a vowel or a mute h', () => {
    expect(say('character.gear', 'armory', named('Orwen'), null)).toBe('a mis à jour le stuff d’[Orwen]')
    expect(say('character.gear', 'armory', named('Brug'), null)).toBe('a mis à jour le stuff de [Brug]')
    expect(say('signup.delete', 'officer', named('Éloïse'), named('MC du mardi'))).toBe(
      'a retiré l’inscription d’[Éloïse] à [MC du mardi]',
    )
    expect(say('raid.groups', 'officer', null, named('Hyjal du mercredi'))).toBe('a placé les groupes d’[Hyjal du mercredi]')
    expect(say('raid.groups', 'officer', null, named('MC du mardi'))).toBe('a placé les groupes de [MC du mardi]')
  })

  it('lets a target gone without a name replace the verb’s noun', () => {
    expect(say('raid.update', 'officer', null, goneRaid)).toBe('a modifié [un raid supprimé]')
    expect(say('raid.close', 'officer', null, goneRaid)).toBe('a clôturé [un raid supprimé]')
    expect(say('raid.announce', 'officer', null, goneRaid)).toBe('a annoncé sur Discord [un raid supprimé]')
    expect(say('character.update', 'web', goneCharacter, null)).toBe('a modifié [un perso supprimé]')
    expect(say('character.gear', 'armory', goneCharacter, null)).toBe('a mis à jour le stuff d’[un perso supprimé]')
    expect(say('raid.groups', 'officer', null, goneRaid)).toBe('a placé les groupes d’[un raid supprimé]')
    expect(say('signup.update', 'officer', goneCharacter, goneRaid)).toBe(
      'a modifié l’inscription d’[un perso supprimé] à [un raid supprimé]',
    )
  })
})
