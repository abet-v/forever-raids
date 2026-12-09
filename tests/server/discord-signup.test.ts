import { describe, expect, it, vi } from 'vitest'
import { openDb } from '../../src/server/db.ts'
import {
  ARMORY_PROBLEM_MESSAGE,
  changeRaidSpec,
  classForNewCharacter,
  createCharacterForUser,
  defaultSpecFor,
  findUserSignup,
  linkRosterCharacter,
  nameFromArmory,
  parseCharacterName,
  pickCharacter,
  resolveCharacterForUser,
  resolveSpecInput,
  signUpWithLinkedCharacter,
  signUpWithNewCharacter,
  switchCharacter,
  type DiscordUser,
} from '../../src/server/discord/signup.ts'
import { ConflictError, NotFoundError, ValidationError } from '../../src/server/errors.ts'
import { Repo } from '../../src/server/repo.ts'
import type { ArmoryCharacter, Character, GearSnapshot } from '../../src/shared/types.ts'

const ME: DiscordUser = { id: '111111111111111111', name: 'Vince' }
/** What a gear refresh stores when the armory shows no item: enough to touch the character. */
const NO_GEAR: GearSnapshot = {
  source: 'armory',
  capturedAt: '2026-11-01T00:00:00.000Z',
  items: [],
  level: 60,
  race: null,
  guild: null,
  talents: null,
  detectedSpec: null,
  averageItemLevel: null,
}
const OTHER: DiscordUser = { id: '222222222222222222', name: 'Bob' }

function setup() {
  const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const raid = repo.createRaid({ title: 'Onyxia', instance: 'ony', startsAt: new Date(Date.now() + 86_400_000).toISOString() })
  return { repo, raid }
}

/** A character as the armory directory returns it (invented names). */
function armory(patch: Partial<ArmoryCharacter> = {}): ArmoryCharacter {
  return {
    name: 'Ysolde',
    surname: 'Brisetempête',
    class: 'MAGE',
    level: 30,
    race: 'Humaine',
    faction: 'Alliance',
    guild: { name: 'Les Veilleurs du Gué', slug: 'les-veilleurs-du-gué' },
    inGuild: true,
    detectedSpec: 'fire',
    avatarUrl: null,
    characterId: null,
    source: 'battlenet',
    problem: null,
    problemMessage: null,
    ...patch,
  }
}

function character(patch: Partial<Character>): Character {
  return {
    id: 1,
    name: 'Arthas',
    surname: null,
    class: 'PALADIN',
    spec: 'hpal',
    offspec: null,
    race: null,
    level: null,
    discordUserId: ME.id,
    discordName: null,
    note: null,
    ilvl: null,
    gearSource: null,
    gearUpdatedAt: null,
    archived: false,
    createdAt: '2026-11-01T00:00:00.000Z',
    updatedAt: '2026-11-01T00:00:00.000Z',
    ...patch,
  }
}

describe('discord sign-ups: which character', () => {
  it('uses the character already signed up, then the one of the latest sign-up, then the most recently updated', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire', discordUserId: ME.id })
    const b = repo.createCharacter({ name: 'Beta', class: 'PRIEST', spec: 'disc', discordUserId: ME.id })
    const chars = [character({ ...a, updatedAt: '2026-11-02T00:00:00.000Z' }), character({ ...b, updatedAt: '2026-11-05T00:00:00.000Z' })]
    expect(pickCharacter(chars, [])?.name).toBe('Beta')
    expect(pickCharacter(chars, [], a.id)?.name).toBe('Alpha')
    // Not one of the member's characters: ignored.
    expect(pickCharacter(chars, [], 999)?.name).toBe('Beta')
    const signup = repo.upsertSignup({ raidId: raid.id, characterId: a.id, status: 'tentative', source: 'web' }).signup
    expect(pickCharacter(chars, [signup], b.id)?.name).toBe('Alpha')
    expect(pickCharacter([], [signup])).toBeNull()
    expect(findUserSignup([signup], ME.id)?.id).toBe(signup.id)
    expect(findUserSignup([signup], OTHER.id)).toBeNull()
  })

  it('reads the names typed in the modal', () => {
    expect(parseCharacterName('arthas', '')).toEqual({ name: 'Arthas', surname: null })
    expect(parseCharacterName(' arthas menethil ', '')).toEqual({ name: 'Arthas', surname: 'Menethil' })
    expect(parseCharacterName('ARTHAS', 'menethil')).toEqual({ name: 'Arthas', surname: 'Menethil' })
    expect(parseCharacterName('Élise', 'Lamélune')).toEqual({ name: 'Élise', surname: 'Lamélune' })
    expect(parseCharacterName('Ar7has', '')).toBeNull()
    expect(parseCharacterName('Arthas Menethil', 'Menethil')).toBeNull()
    expect(parseCharacterName('A', '')).toBeNull()
  })
})

describe('discord sign-ups: member without a character', () => {
  it('creates the character with the default spec of the class, linked to the member', () => {
    const { repo } = setup()
    const res = resolveCharacterForUser(repo, { name: 'Varian', surname: 'Wrynn', class: 'WARRIOR' }, ME)
    expect(res.created).toBe(true)
    expect(res.character).toMatchObject({ name: 'Varian', surname: 'Wrynn', class: 'WARRIOR', spec: 'fury', discordUserId: ME.id, discordName: 'Vince' })
    expect(repo.listAudit()[0]?.actor).toBe(`discord:${ME.id}`)
  })

  it('links a free roster character of the same class', () => {
    const { repo } = setup()
    const existing = repo.createCharacter({ name: 'Jaina', surname: 'Portvaillant', class: 'MAGE', spec: 'frost' })
    const res = resolveCharacterForUser(repo, { name: 'Jaina', surname: null, class: 'MAGE' }, ME)
    expect(res).toMatchObject({ created: false, character: { id: existing.id, discordUserId: ME.id } })
  })

  it('refuses a full name linked to someone else or played with another class', () => {
    const { repo } = setup()
    repo.createCharacter({ name: 'Jaina', surname: 'Portvaillant', class: 'MAGE', spec: 'frost', discordUserId: OTHER.id })
    repo.createCharacter({ name: 'Thrall', class: 'SHAMAN', spec: 'ele' })
    expect(() => resolveCharacterForUser(repo, { name: 'Jaina', surname: 'Portvaillant', class: 'MAGE' }, ME)).toThrow(
      /déjà lié à un autre compte/,
    )
    expect(() => resolveCharacterForUser(repo, { name: 'Thrall', surname: null, class: 'WARRIOR' }, ME)).toThrow(
      /déjà dans le roster en Chaman, pas en Guerrier/,
    )
  })

  it('creates a new character when only the first name matched someone else’s', () => {
    const { repo } = setup()
    const theirs = repo.createCharacter({ name: 'Jaina', surname: 'Portvaillant', class: 'MAGE', spec: 'frost', discordUserId: OTHER.id })
    const res = resolveCharacterForUser(repo, { name: 'Jaina', surname: null, class: 'PRIEST' }, ME)
    expect(res.created).toBe(true)
    expect(res.character.id).not.toBe(theirs.id)
    expect(res.character).toMatchObject({ name: 'Jaina', surname: null, class: 'PRIEST', spec: 'disc' })
  })

  it('signs up in the same step, or only sets up the character', () => {
    const { repo, raid } = setup()
    const late = signUpWithNewCharacter(
      repo,
      { raidId: raid.id, status: 'late', name: { name: 'Uther', surname: null }, class: 'PALADIN', comment: '21h15' },
      ME,
    )
    expect(late.signup?.signup).toMatchObject({ status: 'late', comment: '21h15', source: 'discord', spec: 'hpal' })
    const only = signUpWithNewCharacter(repo, { raidId: raid.id, status: null, name: { name: 'Anduin', surname: null }, class: 'PRIEST' }, OTHER)
    expect(only.signup).toBeNull()
    expect(repo.findSignup(raid.id, only.character.id)).toBeNull()
  })

  it('creates nothing when the raid refuses the sign-up', () => {
    const { repo, raid } = setup()
    repo.updateRaid(raid.id, { signupsLocked: true })
    expect(() =>
      signUpWithNewCharacter(repo, { raidId: raid.id, status: 'confirmed', name: { name: 'Uther', surname: null }, class: 'PALADIN' }, ME),
    ).toThrow(ConflictError)
    expect(repo.findCharacterByName('Uther')).toBeNull()
  })
})

describe('discord sign-ups: what the armory says', () => {
  it('takes the armory’s class over the one picked, and the picked one when the armory does not know the character', () => {
    const found = { status: 'found', character: armory() } as const
    expect(classForNewCharacter(found, null)).toEqual({ kind: 'class', class: 'MAGE', armory: found.character, replaced: null })
    expect(classForNewCharacter(found, 'MAGE')).toMatchObject({ kind: 'class', class: 'MAGE', replaced: null })
    expect(classForNewCharacter(found, 'WARRIOR')).toMatchObject({ kind: 'class', class: 'MAGE', replaced: 'WARRIOR' })
    for (const lookup of [
      { status: 'not_found', message: 'Introuvable.' },
      { status: 'unavailable', message: 'L’armurerie ne répond pas.' },
      null,
    ] as const) {
      expect(classForNewCharacter(lookup, 'PRIEST')).toEqual({ kind: 'class', class: 'PRIEST', armory: null, replaced: null })
      expect(classForNewCharacter(lookup, null)).toEqual({ kind: 'classNeeded' })
    }
  })

  it('refuses a character of another faction or ruleset, with the armory’s explanation', () => {
    const horde = armory({ faction: 'Horde', problem: 'wrong_faction', problemMessage: 'Ce perso est de la Horde.' })
    expect(classForNewCharacter({ status: 'found', character: horde }, 'MAGE')).toEqual({ kind: 'refused', message: 'Ce perso est de la Horde.' })
    const pvp = armory({ problem: 'wrong_ruleset', problemMessage: null })
    expect(classForNewCharacter({ status: 'found', character: pvp }, null)).toEqual({ kind: 'refused', message: ARMORY_PROBLEM_MESSAGE })
  })

  it('gives a new character the spec of its talents, else the class default', () => {
    expect(defaultSpecFor('MAGE', armory({ detectedSpec: 'fire' }))).toEqual({ spec: 'fire', fromArmory: true })
    expect(defaultSpecFor('MAGE', armory({ detectedSpec: null }))).toEqual({ spec: 'frost', fromArmory: false })
    // A spec of another class (bad data) is not kept.
    expect(defaultSpecFor('MAGE', armory({ detectedSpec: 'bear' }))).toEqual({ spec: 'frost', fromArmory: false })
    expect(defaultSpecFor('WARRIOR', null)).toEqual({ spec: 'fury', fromArmory: false })
  })

  it('spells the name as the armory does', () => {
    const typed = { name: 'Ysolde', surname: 'Brisetempete' }
    expect(nameFromArmory(typed, armory())).toEqual({ name: 'Ysolde', surname: 'Brisetempête' })
    expect(nameFromArmory(typed, null)).toEqual(typed)
    expect(nameFromArmory(typed, armory({ surname: 'Brise-tempête' }))).toEqual(typed)
  })

  it('creates the character with the armory’s spec, leaving level and race to its gear', () => {
    const { repo, raid } = setup()
    const res = signUpWithNewCharacter(
      repo,
      { raidId: raid.id, status: 'confirmed', name: { name: 'Ysolde', surname: 'Brisetempête' }, class: 'MAGE', armory: armory() },
      ME,
    )
    expect(res.created).toBe(true)
    // Level and race come with the gear fetched in the background: Blizzard's 30-day rule drops them with it.
    expect(res.character).toMatchObject({ class: 'MAGE', spec: 'fire', race: null, level: null, discordUserId: ME.id })
    expect(res.signup?.signup).toMatchObject({ status: 'confirmed', spec: 'fire' })
  })

  it('tells an officer must fix the roster when it disagrees with the armory', () => {
    const { repo } = setup()
    repo.createCharacter({ name: 'Ysolde', surname: 'Brisetempête', class: 'DRUID', spec: 'rdruid' })
    expect(() =>
      resolveCharacterForUser(repo, { name: 'Ysolde', surname: 'Brisetempête', class: 'MAGE', armory: armory() }, ME),
    ).toThrow('Ysolde Brisetempête est dans le roster en Druide, mais l’armurerie indique Mage : demande à un officier de corriger sa classe.')
  })
})

describe('discord sign-ups: member with characters', () => {
  it('signs up with the usual character and clears the arrival time when no longer late', () => {
    const { repo, raid } = setup()
    expect(() => signUpWithLinkedCharacter(repo, raid.id, 'confirmed', ME)).toThrow(/Aucun perso lié/)
    const a = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire', discordUserId: ME.id })
    const late = signUpWithLinkedCharacter(repo, raid.id, 'late', ME, 'vers 21h')
    expect(late.signup).toMatchObject({ characterId: a.id, status: 'late', comment: 'vers 21h', source: 'discord' })
    const tentative = signUpWithLinkedCharacter(repo, raid.id, 'tentative', ME)
    expect(tentative.signup).toMatchObject({ status: 'tentative', comment: null })
    repo.updateSignup(tentative.signup.id, { comment: 'si je finis tôt' })
    expect(signUpWithLinkedCharacter(repo, raid.id, 'confirmed', ME).signup.comment).toBe('si je finis tôt')
    expect(repo.listAudit({ raidId: raid.id }).some((e) => e.actor === `discord:${ME.id}`)).toBe(true)
  })

  it('signs up with the character of the latest sign-up, whatever a gear refresh touched since', () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-11-20T18:00:00.000Z') })
    try {
      const { repo, raid } = setup()
      const main = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire', discordUserId: ME.id })
      const alt = repo.createCharacter({ name: 'Beta', class: 'PRIEST', spec: 'disc', discordUserId: ME.id })
      // Without any sign-up yet: the most recently updated character.
      const nextWeek = repo.createRaid({ title: 'Hyjal', instance: 'hs', startsAt: '2026-11-27T19:30:00.000Z' })
      expect(signUpWithLinkedCharacter(repo, nextWeek.id, 'confirmed', ME).signup.characterId).toBe(alt.id)
      switchCharacter(repo, nextWeek.id, main.id, ME)
      // The nightly gear refresh touches the alt.
      vi.setSystemTime(new Date('2026-11-21T04:00:00.000Z'))
      repo.setGear(alt.id, { ...NO_GEAR, capturedAt: new Date().toISOString() }, 'armory:auto')
      expect(repo.findCharactersByDiscordUser(ME.id)[0]?.id).toBe(alt.id)
      expect(signUpWithLinkedCharacter(repo, raid.id, 'confirmed', ME).signup.characterId).toBe(main.id)
    } finally {
      vi.useRealTimers()
    }
  })

  it('reports closed raids with the repo’s message', () => {
    const { repo, raid } = setup()
    repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire', discordUserId: ME.id })
    repo.updateRaid(raid.id, { status: 'cancelled' })
    expect(() => signUpWithLinkedCharacter(repo, raid.id, 'confirmed', ME)).toThrow('Ce raid est annulé')
  })

  it('switches character, keeping status and comment, and replacing the other sign-up', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'MAGE', spec: 'fire', discordUserId: ME.id })
    const b = repo.createCharacter({ name: 'Beta', class: 'PRIEST', spec: 'disc', discordUserId: ME.id })
    const theirs = repo.createCharacter({ name: 'Gamma', class: 'ROGUE', spec: 'combat', discordUserId: OTHER.id })
    const first = signUpWithLinkedCharacter(repo, raid.id, 'late', ME, '21h30').signup
    const other = first.characterId === a.id ? b : a
    const res = switchCharacter(repo, raid.id, other.id, ME)
    expect(res.replaced.map((s) => s.characterId)).toEqual([first.characterId])
    expect(res.signup).toMatchObject({ characterId: other.id, status: 'late', comment: '21h30' })
    expect(repo.listSignups(raid.id)).toHaveLength(1)
    expect(() => switchCharacter(repo, raid.id, theirs.id, ME)).toThrow(/pas lié à ton compte/)
  })

  it('changes the spec played in this raid only', () => {
    const { repo, raid } = setup()
    const a = repo.createCharacter({ name: 'Alpha', class: 'DRUID', spec: 'rdruid', discordUserId: ME.id })
    expect(() => changeRaidSpec(repo, raid.id, 'bear', ME)).toThrow(/pas inscrit/)
    signUpWithLinkedCharacter(repo, raid.id, 'confirmed', ME)
    expect(changeRaidSpec(repo, raid.id, 'bear', ME).signup.spec).toBe('bear')
    expect(repo.getCharacter(a.id)?.spec).toBe('rdruid')
    expect(() => changeRaidSpec(repo, raid.id, 'prot', ME)).toThrow(ValidationError)
  })
})

describe('discord sign-ups: /perso', () => {
  it('links a roster character by id or by name', () => {
    const { repo } = setup()
    const jaina = repo.createCharacter({ name: 'Jaina', surname: 'Portvaillant', class: 'MAGE', spec: 'frost' })
    const thrall = repo.createCharacter({ name: 'Thrall', class: 'SHAMAN', spec: 'ele', discordUserId: OTHER.id })
    expect(linkRosterCharacter(repo, String(jaina.id), ME)).toMatchObject({ changed: true, character: { discordUserId: ME.id } })
    expect(linkRosterCharacter(repo, 'jaina portvaillant', ME).changed).toBe(false)
    expect(() => linkRosterCharacter(repo, 'Thrall', ME)).toThrow(ConflictError)
    expect(() => linkRosterCharacter(repo, 'Personne', ME)).toThrow(NotFoundError)
    expect(repo.getCharacter(thrall.id)?.discordUserId).toBe(OTHER.id)
  })

  it('resolves the spec typed or picked for the class', () => {
    expect(resolveSpecInput('prot', 'WARRIOR')).toBe('prot')
    expect(resolveSpecInput('prot', 'PALADIN')).toBeNull()
    expect(resolveSpecInput('protection', 'PALADIN')).toBe('pprot')
    expect(resolveSpecInput('Farouche (ours)', 'DRUID')).toBe('bear')
    expect(resolveSpecInput('sacre', 'PALADIN')).toBe('hpal')
    expect(resolveSpecInput('Survival', 'HUNTER')).toBe('sv')
    expect(resolveSpecInput('', 'HUNTER')).toBeNull()
  })

  it('creates a character for the member', () => {
    const { repo } = setup()
    const varian = { name: 'Varian', surname: 'Wrynn' }
    const c = createCharacterForUser(repo, { name: varian, class: 'WARRIOR', spec: 'prot', armory: null }, ME)
    expect(c).toMatchObject({ specFrom: 'member', specDropped: false })
    expect(c.character).toMatchObject({ name: 'Varian', surname: 'Wrynn', spec: 'prot', discordUserId: ME.id })
    expect(() => createCharacterForUser(repo, { name: varian, class: 'WARRIOR', spec: 'fury', armory: null }, OTHER)).toThrow(
      /\/perso lier/,
    )
    // A class picked by hand: the spec must be one of it.
    const bolvar = { name: 'Bolvar', surname: null }
    expect(() => createCharacterForUser(repo, { name: bolvar, class: 'WARRIOR', spec: 'hpal', armory: null }, ME)).toThrow(/spé de Guerrier/)
    expect(createCharacterForUser(repo, { name: bolvar, class: 'WARRIOR', spec: null, armory: null }, ME)).toMatchObject({
      specFrom: 'default',
      character: { spec: 'fury', race: null, level: null },
    })
  })

  it('creates a character with what the armory knows, its class winning over the spec asked for', () => {
    const { repo } = setup()
    const name = { name: 'Ysolde', surname: 'Brisetempête' }
    const fromTalents = createCharacterForUser(repo, { name, class: 'MAGE', spec: null, armory: armory() }, ME)
    expect(fromTalents).toMatchObject({ specFrom: 'armory', specDropped: false, character: { spec: 'fire', race: null, level: null } })
    // "Protection" of the warrior the member had in mind: the armory says mage.
    const other = { name: 'Gaspard', surname: 'Lamebrune' }
    const dropped = createCharacterForUser(repo, { name: other, class: 'MAGE', spec: 'prot', armory: armory({ name: 'Gaspard', surname: 'Lamebrune' }) }, ME)
    expect(dropped).toMatchObject({ specFrom: 'armory', specDropped: true, character: { class: 'MAGE', spec: 'fire' } })
    const chosen = createCharacterForUser(
      repo,
      { name: { name: 'Ombeline', surname: 'Fendroc' }, class: 'MAGE', spec: 'Arcanes', armory: armory({ name: 'Ombeline', surname: 'Fendroc' }) },
      ME,
    )
    expect(chosen).toMatchObject({ specFrom: 'member', character: { spec: 'arcane' } })
  })
})
