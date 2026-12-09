import { ComponentType, DiscordAPIError, RESTJSONErrorCodes, type APIModalInteractionResponseCallbackData } from 'discord.js'
import { describe, expect, it } from 'vitest'
import { openDb } from '../../src/server/db.ts'
import { describeError, isDiscordError, toHttpError } from '../../src/server/discord/api-errors.ts'
import { CLASS_EMOJI_NAMES, type ClassEmojis } from '../../src/server/discord/emojis.ts'
import { inlineText, isLinkableUrl, quoteText, truncate } from '../../src/server/discord/format.ts'
import { decodeCustomId } from '../../src/server/discord/ids.ts'
import { COMMENT_MAX, lateModal, MODAL_FIELDS, newCharacterModal } from '../../src/server/discord/modals.ts'
import { buildReminder, MAX_REMINDER_MENTIONS, reminderRecipients } from '../../src/server/discord/reminders.ts'
import {
  CONTENT_MAX,
  RETRY_BUTTON_LABEL,
  characterReadyReply,
  charactersReply,
  classNeededReply,
  createdCharacterReply,
  signupConfirmation,
  upcomingRaidsReply,
} from '../../src/server/discord/replies.ts'
import { ConflictError } from '../../src/server/errors.ts'
import { Repo } from '../../src/server/repo.ts'
import { CLASS_KEYS, type Signup } from '../../src/shared/types.ts'

const EMOJIS: ClassEmojis = Object.fromEntries(
  CLASS_KEYS.map((cls, i) => [cls, { id: String(1312345678901234567n + BigInt(i)), name: CLASS_EMOJI_NAMES[cls] }]),
)

function setup() {
  const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const raid = repo.createRaid({
    title: 'Sommet d’Hyjal, la soirée où tout le monde vient vraiment',
    instance: 'hs',
    startsAt: new Date(Date.now() + 86_400_000).toISOString(),
  })
  return { repo, raid }
}

function checkModal(modal: APIModalInteractionResponseCallbackData): void {
  expect(modal.components.length).toBeGreaterThan(0)
  expect(modal.components.length).toBeLessThanOrEqual(5)
  expect(modal.title.length).toBeLessThanOrEqual(45)
  expect(modal.custom_id.length).toBeLessThanOrEqual(100)
  for (const c of modal.components) {
    expect(c.type).toBe(ComponentType.Label)
    if (c.type !== ComponentType.Label) continue
    expect(c.label.length).toBeLessThanOrEqual(45)
    expect((c.description ?? '').length).toBeLessThanOrEqual(100)
    if ('placeholder' in c.component) expect((c.component.placeholder ?? '').length).toBeLessThanOrEqual(150)
    // Text inputs inside a Label must not carry their own label; selects in modals cannot be disabled.
    expect('label' in c.component).toBe(false)
    expect('disabled' in c.component).toBe(false)
  }
}

describe('discord modals', () => {
  it('asks a newcomer for first name, surname and class, plus the arrival time when late', () => {
    const { raid } = setup()
    const modal = newCharacterModal(raid, 'confirmed', EMOJIS)
    checkModal(modal)
    expect(decodeCustomId(modal.custom_id)).toEqual({ kind: 'newCharacter', raidId: raid.id, status: 'confirmed' })
    expect(modal.title).toBe('Inscription · Sommet d’Hyjal, la soirée où t…')
    expect(modal.components.map((c) => (c.type === ComponentType.Label ? c.label : ''))).toEqual(['Prénom', 'Nom de famille', 'Classe'])
    const select = modal.components[2]
    if (select?.type !== ComponentType.Label || select.component.type !== ComponentType.StringSelect) throw new Error('select expected')
    expect(select.component.custom_id).toBe(MODAL_FIELDS.class)
    expect(select.component.options.map((o) => o.label)).toHaveLength(9)
    expect(select.component.options[0]).toMatchObject({ label: 'Guerrier', value: 'WARRIOR', emoji: { name: 'cwa' } })

    const late = newCharacterModal(raid, 'late', {})
    checkModal(late)
    expect(late.components).toHaveLength(4)
    expect(late.components[3]).toMatchObject({ label: 'Heure d’arrivée / commentaire', component: { custom_id: MODAL_FIELDS.comment } })

    const setupOnly = newCharacterModal(raid, null, EMOJIS)
    expect(setupOnly.title).toBe('Ton perso')
    expect(decodeCustomId(setupOnly.custom_id)).toEqual({ kind: 'newCharacter', raidId: raid.id, status: null })
  })

  it('leaves the class optional when the armory can give it, and fills in the names typed before', () => {
    const { raid } = setup()
    const modal = newCharacterModal(raid, 'late', EMOJIS, { classOptional: true, prefill: { name: 'Ysolde', surname: 'Brisetempête' } })
    checkModal(modal)
    // Same custom_id as the first modal: its answer is handled the same way.
    expect(decodeCustomId(modal.custom_id)).toEqual({ kind: 'newCharacter', raidId: raid.id, status: 'late' })
    expect(modal.components.map((c) => (c.type === ComponentType.Label ? c.label : ''))).toEqual([
      'Prénom',
      'Nom de famille',
      'Classe (facultative)',
      'Heure d’arrivée / commentaire',
    ])
    expect(modal.components[0]).toMatchObject({ component: { custom_id: MODAL_FIELDS.firstName, value: 'Ysolde' } })
    expect(modal.components[1]).toMatchObject({ component: { custom_id: MODAL_FIELDS.surname, value: 'Brisetempête' } })
    // A select left optional in a modal: required false, and Discord then accepts min_values 0.
    expect(modal.components[2]).toMatchObject({
      description: expect.stringContaining('l’armurerie'),
      component: { custom_id: MODAL_FIELDS.class, required: false, min_values: 0, max_values: 1 },
    })

    const required = newCharacterModal(raid, 'confirmed', EMOJIS)
    expect(required.components[2]).toMatchObject({ label: 'Classe', component: { required: true, min_values: 1 } })
    expect(required.components[2]).not.toHaveProperty('description')
    expect(required.components[0]).not.toHaveProperty('component.value')
  })

  it('pre-fills the arrival time of a late player', () => {
    const { raid } = setup()
    const modal = lateModal(raid, 'vers 21h')
    checkModal(modal)
    expect(decodeCustomId(modal.custom_id)).toEqual({ kind: 'late', raidId: raid.id })
    expect(modal.components[0]).toMatchObject({ component: { value: 'vers 21h', required: false } })
    expect(lateModal(raid, null).components[0]).not.toHaveProperty('component.value')
    // A comment typed on the site (up to 200 characters) comes back whole.
    const long = `${'a'.repeat(150)} vers 22h`
    expect(lateModal(raid, long).components[0]).toMatchObject({ component: { value: long, max_length: COMMENT_MAX } })
    expect(COMMENT_MAX).toBe(200)
  })
})

describe('discord replies: new characters', () => {
  it('asks for the class the armory did not give, with a button back to the modal', () => {
    const name = { name: 'Gaspard', surname: 'Lamebrune' }
    const notFound = classNeededReply({ raidId: 4, status: 'late', name, lookup: { status: 'not_found', message: 'Perso introuvable dans l’armurerie.' } })
    expect(notFound.content).toBe(
      'Perso introuvable dans l’armurerie.\nCorrige le nom (accents compris) ou choisis ta classe avec le bouton ci-dessous.',
    )
    const button = notFound.components[0]!.components[0]!
    expect(button).toMatchObject({ type: ComponentType.Button, label: RETRY_BUTTON_LABEL })
    expect(RETRY_BUTTON_LABEL.length).toBeLessThanOrEqual(80)
    if (button.type !== ComponentType.Button || !('custom_id' in button)) throw new Error('button with a custom_id expected')
    expect(decodeCustomId(button.custom_id)).toEqual({ kind: 'newCharacterRetry', raidId: 4, status: 'late', name: 'Gaspard', surname: 'Lamebrune' })

    // The directory's message says when to try again; the reply only adds what to do meanwhile.
    const down = classNeededReply({
      raidId: 4,
      status: null,
      name,
      lookup: { status: 'unavailable', message: 'L’armurerie ne répond pas. Réessaie dans quelques minutes.' },
    })
    expect(down.content).toBe('L’armurerie ne répond pas. Réessaie dans quelques minutes.\nEn attendant, choisis ta classe avec le bouton ci-dessous.')
    const noSurname = classNeededReply({ raidId: 4, status: null, name: { name: 'Gaspard', surname: null }, lookup: null })
    expect(noSurname.content).toBe(
      'Sans nom de famille, l’armurerie ne peut pas retrouver **Gaspard** : ajoute-le, ou choisis ta classe avec le bouton ci-dessous.',
    )
    expect(noSurname.components).toHaveLength(1)
    // No room for the names in the button (24 letters outside the BMP each): back through the announcement.
    const astral = '𝒜'.repeat(24)
    const tooLong = classNeededReply({ raidId: 4, status: 'tentative', name: { name: astral, surname: astral }, lookup: null })
    expect(tooLong.components).toEqual([])
    expect(tooLong.content).toContain('ou choisis ta classe en cliquant à nouveau sur le bouton de l’annonce.')
  })

  it('says where the class and spec of a new character come from', () => {
    const { repo } = setup()
    const c = repo.createCharacter({ name: 'Ysolde', surname: 'Brisetempête', class: 'MAGE', spec: 'fire', discordUserId: '1' })
    expect(createdCharacterReply({ character: c, specFrom: 'armory', specDropped: false }, { replacedClass: 'WARRIOR' })).toBe(
      [
        'Perso créé et lié à ton compte : **Ysolde Brisetempête** (Mage Feu).',
        '-# Classe lue dans l’armurerie : Mage (tu avais choisi Guerrier).',
        '-# Spé lue dans ses talents : tu peux la changer sur le site.',
      ].join('\n'),
    )
    expect(createdCharacterReply({ character: c, specFrom: 'armory', specDropped: true })).toContain(
      'La spé choisie n’existe pas pour cette classe',
    )
    const ready = characterReadyReply(c, true, { specFromArmory: false, notes: { notFound: true } })
    expect(ready.split('\n')).toEqual([
      'Perso créé et lié à ton compte : **Ysolde Brisetempête** (Mage Feu).',
      '-# L’armurerie ne connaît pas encore ce perso : vérifie l’orthographe de son nom (accents compris).',
      '-# Spé choisie par défaut : tu peux la changer sur le site.',
      'Choisis maintenant ton statut avec les boutons de l’annonce.',
    ])
  })
})

describe('discord replies', () => {
  it('confirms a sign-up with selects for the character and the raid spec', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'Malfurion', surname: 'Hurlorage', class: 'DRUID', spec: 'rdruid', discordUserId: '1' })
    const b = repo.createCharacter({ name: 'Tyrande', class: 'PRIEST', spec: 'disc', discordUserId: '1' })
    const { signup } = repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'late', comment: 'vers 21h', spec: 'bear', source: 'discord' })
    const reply = signupConfirmation({ raid, signup, characters: [a, b], emojis: EMOJIS })
    const lines = reply.content.split('\n')
    expect(lines[0]).toBe('Inscrit : **Malfurion Hurlorage** (Druide Farouche (ours)) — En retard')
    expect(lines[1]).toMatch(/^\*\*Sommet d’Hyjal, la soirée où tout le monde vient vraiment\*\* · <t:\d+:F> \(<t:\d+:R>\)$/)
    expect(lines[2]).toBe('Arrivée : vers 21h')
    expect(reply.components).toHaveLength(2)
    const [chars, specs] = reply.components.map((row) => row.components[0]!)
    expect(decodeCustomId(chars!.custom_id)).toEqual({ kind: 'switchCharacter', raidId: raid.id })
    expect(chars!.placeholder).toBe('Changer de perso')
    expect(chars!.options.map((o) => o.value)).toEqual([String(a.id), String(b.id)])
    expect(chars!.options[0]?.description).toBe('Druide Restauration · inscrit')
    expect(decodeCustomId(specs!.custom_id)).toEqual({ kind: 'raidSpec', raidId: raid.id })
    expect(specs!.placeholder).toBe('Spé pour ce raid')
    expect(specs!.options.map((o) => o.value)).toEqual(['balance', 'feral', 'bear', 'rdruid'])
    expect(specs!.options.find((o) => o.value === 'bear')?.description).toBe('Tank · actuelle')

    expect(lines.at(-1)).toBe('-# Tu peux changer de perso ou de spé ci-dessous.')

    const single = signupConfirmation({ raid, signup, characters: [a], emojis: EMOJIS })
    expect(single.components).toHaveLength(1)
    // No character select with a single character: the hint does not offer one.
    expect(single.content.split('\n').at(-1)).toBe('-# Tu peux changer de spé ci-dessous.')
  })

  it('lists upcoming raids with the member’s own status', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'Malfurion', class: 'DRUID', spec: 'rdruid', discordUserId: '1' })
    const { signup } = repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'tentative', source: 'discord' })
    const raids = repo.listRaids({ scope: 'upcoming' })
    const text = upcomingRaidsReply({ raids, mine: new Map([[raid.id, signup]]), hasCharacters: true, publicUrl: 'https://raids.example.fr' })
    expect(text).toContain('**Prochains raids**')
    expect(text).toContain('0/20 présents · Toi : **Peut-être** avec Malfurion')
    expect(text).toContain(`[Voir sur le site](https://raids.example.fr/raids/${raid.id})`)
    expect(upcomingRaidsReply({ raids: [], mine: new Map(), hasCharacters: false, publicUrl: '' })).toBe('Aucun raid prévu pour l’instant.')
    const noChar = upcomingRaidsReply({ raids, mine: new Map(), hasCharacters: false, publicUrl: 'https://x.fr' })
    expect(noChar).toContain('/perso lier')
    // Many raids still fit in one message.
    const many = Array.from({ length: 40 }, (_, i) => ({ ...raids[0]!, id: i + 1 }))
    const long = upcomingRaidsReply({ raids: many, mine: new Map(), hasCharacters: true, publicUrl: 'https://raids.example.fr' })
    expect(long.length).toBeLessThanOrEqual(CONTENT_MAX)
    expect(long).toMatch(/… et \d+ autres sur le site/)
  })

  it('lists the member’s characters', () => {
    const { repo } = setup()
    expect(charactersReply([], EMOJIS, 'https://x.fr')).toMatch(/^Aucun perso lié/)
    const c = repo.createCharacter({ name: 'Malfurion', class: 'DRUID', spec: 'rdruid', offspec: 'bear', discordUserId: '1' })
    expect(charactersReply([c], EMOJIS, 'https://x.fr')).toContain(
      `<:cdr:1312345678901234575> **Malfurion** · Druide Restauration · secondaire : Farouche (ours) · [fiche](https://x.fr/persos/${c.id})`,
    )
  })
})

describe('discord reminders', () => {
  it('mentions each confirmed or late player once', () => {
    const { repo, raid } = setup()
    const add = (name: string, user: string | null, status: Signup['status']) => {
      const c = repo.createCharacter({ name, class: 'MAGE', spec: 'frost', discordUserId: user })
      repo.upsertSignup({ raidId: raid.id, characterId: c.id, status, source: 'web' })
    }
    add('Alpha', '101', 'confirmed')
    add('Beta', '102', 'late')
    add('Gamma', '103', 'tentative')
    add('Delta', '104', 'absent')
    add('Epsilon', null, 'confirmed')
    const signups = repo.listSignups(raid.id)
    expect(reminderRecipients(signups).sort()).toEqual(['101', '102'])
    const { content, userIds } = buildReminder(raid, signups)
    const unix = Math.floor(Date.parse(raid.startsAt) / 1000)
    expect(content.split('\n')[0]).toBe(`Le raid **Sommet d’Hyjal, la soirée où tout le monde vient vraiment** commence <t:${unix}:R> !`)
    expect(userIds.sort()).toEqual(['101', '102'])
    for (const id of userIds) expect(content).toContain(`<@${id}>`)
  })

  it('stays within one message and 100 mentions', () => {
    const { repo, raid } = setup()
    for (let i = 0; i < 120; i++) {
      const c = repo.createCharacter({ name: `Joueur${'abcdefghijklmnopqrst'[i % 20]}${'abcdef'[Math.floor(i / 20)]}`, class: 'MAGE', spec: 'frost', discordUserId: String(100000000000000000n + BigInt(i)) })
      repo.upsertSignup({ raidId: raid.id, characterId: c.id, status: 'confirmed', source: 'web' })
    }
    const { content, userIds } = buildReminder(raid, repo.listSignups(raid.id))
    expect(content.length).toBeLessThanOrEqual(CONTENT_MAX)
    expect(userIds.length).toBeLessThanOrEqual(MAX_REMINDER_MENTIONS)
    expect(content.match(/<@\d+>/g)).toHaveLength(userIds.length)
  })
})

describe('discord text helpers', () => {
  it('escapes, flattens and cuts member text', () => {
    expect(inlineText('  a\n\nb  ', 10)).toBe('a b')
    expect(inlineText('x'.repeat(20), 10)).toBe(`${'x'.repeat(9)}…`)
    expect(inlineText('||spoil|| @here', 50)).toBe('\\|\\|spoil\\|\\| @\u200bhere')
    expect(quoteText('one\n\ntwo\nthree\nfour\nfive', 300, 3)).toBe('> one\n> two\n> three')
    expect(truncate('abc', 3)).toBe('abc')
    expect(truncate('abcd', 3)).toBe('ab…')
  })

  it('never cuts an emoji in half (Discord refuses invalid UTF-8)', () => {
    const late = inlineText(`${'x'.repeat(58)}🔥🔥🔥`, 60)
    expect(late).toBe(`${'x'.repeat(58)}…`)
    expect(late.isWellFormed()).toBe(true)
    expect(truncate(`${'a'.repeat(98)}😀😀`, 100).isWellFormed()).toBe(true)
    expect(truncate('😀😀😀', 4)).toBe('😀…')
    expect(quoteText(`${'y'.repeat(298)}😀😀`, 300, 4).isWellFormed()).toBe(true)
  })

  it('only links to public addresses', () => {
    expect(isLinkableUrl('https://raids.example.fr/raids/1')).toBe(true)
    expect(isLinkableUrl('http://localhost:8080/raids/1')).toBe(false)
    expect(isLinkableUrl('http://127.0.0.1:8080')).toBe(false)
    expect(isLinkableUrl('not a url')).toBe(false)
  })
})

describe('discord errors', () => {
  it('turns Discord refusals into messages for the officers', () => {
    const url = 'https://discord.com/api/v10/channels/1/messages'
    const forbidden = new DiscordAPIError({ code: 50013, message: 'Missing Permissions' }, 50013, 403, 'POST', url, {
      body: undefined,
      files: undefined,
    })
    expect(isDiscordError(forbidden, RESTJSONErrorCodes.MissingPermissions)).toBe(true)
    expect(isDiscordError(forbidden, RESTJSONErrorCodes.UnknownMessage)).toBe(false)
    expect(toHttpError(forbidden)).toMatchObject({ status: 409, code: 'discord_forbidden' })
    expect(describeError(forbidden)).toBe(`POST ${url} → 403 50013: Missing Permissions`)
    expect(toHttpError(new Error('socket hang up'))).toMatchObject({ status: 502, code: 'discord_unreachable' })
    const conflict = new ConflictError('Ce raid est annulé')
    expect(toHttpError(conflict)).toBe(conflict)
    const network = new AggregateError([Object.assign(new Error('connect ENETUNREACH'), { code: 'ENETUNREACH' })])
    expect(describeError(network)).toBe('AggregateError ← Error: connect ENETUNREACH')
    const dns = new Error('fetch failed', { cause: Object.assign(new Error('lookup failed'), { code: 'EAI_AGAIN' }) })
    expect(describeError(dns)).toBe('Error: fetch failed ← Error: lookup failed (EAI_AGAIN)')
  })
})
