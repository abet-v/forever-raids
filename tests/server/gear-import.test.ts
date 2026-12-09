import { describe, expect, it } from 'vitest'
import { ValidationError } from '../../src/server/errors.ts'
import { decodeAddonCode } from '../../src/server/gear/imports.ts'
import type { Repo } from '../../src/server/repo.ts'
import type { Character, ClassKey, SpecKey } from '../../src/shared/types.ts'
import { SAGEBLADE, WARDEN_STAFF, fakeFetch, fixture, testRepo, testService, wowheadRoute } from './fixtures/gear/helpers.ts'

interface AddonData {
  name: string
  surname: string
  class: string
  race: string
  raceId?: number
  level: number
  guild?: string
  talents: number[]
  ranks?: [number, number][]
  items: [number, string, number][]
}

/** Builds a code the way BigoutsNaddon.lua does: "!FR1!" + base64url (no padding) of the JSON. */
function addonCode(data: AddonData): string {
  const json = JSON.stringify({ v: 1, ...data })
  return `!FR1!${Buffer.from(json, 'utf8').toString('base64url')}`
}

const DRUID: AddonData = {
  name: 'Éloïse',
  surname: 'Brisecorne',
  class: 'DRUID',
  race: 'NightElf',
  raceId: 4,
  level: 60,
  guild: 'Les Vaillants',
  talents: [0, 31, 20],
  ranks: [
    [134403, 3],
    [134399, 5],
  ],
  items: [
    [1, 'item:16900:1505:::::::60:::::::::', 76],
    [4, 'item:154', 0],
    [9, 'item:9898::::::::60::::1:12752::::::', 0],
    [16, 'item:943:2564:::::::60:::::::::', 0],
    [19, 'item:275042', 0],
  ],
}

function setup(cls: ClassKey = 'DRUID', name = 'Éloïse', surname: string | null = 'Brisecorne', spec: SpecKey = 'rdruid') {
  const repo: Repo = testRepo()
  const http = fakeFetch(wowheadRoute({ 943: WARDEN_STAFF, 22383: SAGEBLADE }))
  const { service } = testService({ fetch: http.fetch, repo })
  const character: Character = repo.createCharacter({ name, surname, class: cls, spec })
  return { service, repo, http, character }
}

async function importError(promise: Promise<unknown>): Promise<ValidationError> {
  try {
    await promise
  } catch (err) {
    if (err instanceof ValidationError) return err
    throw err
  }
  throw new Error('expected a ValidationError')
}

describe('add-on code', () => {
  it('round-trips a code built like the Lua add-on', async () => {
    const { service, character } = setup()
    const code = addonCode(DRUID)
    expect(code).toMatch(/^!FR1![A-Za-z0-9_-]+$/)
    expect(decodeAddonCode(code)).toEqual({ v: 1, ...DRUID })

    const snapshot = await service.parseImport(code, character)
    expect(snapshot).toMatchObject({
      source: 'addon',
      level: 60,
      race: 'Elfe de la nuit',
      guild: 'Les Vaillants',
      detectedSpec: 'bear',
      talents: [
        { name: 'Équilibre', points: 0 },
        { name: 'Combat farouche', points: 31 },
        { name: 'Restauration', points: 20 },
      ],
    })
    expect(snapshot.items.map((i) => i.slot)).toEqual(['head', 'shirt', 'tabard', 'wrist', 'mainhand'])
    expect(snapshot.items.find((i) => i.slot === 'head')).toMatchObject({ itemId: 16900, enchantId: 1505, itemLevel: 76, nameFr: 'Objet 16900' })
    expect(snapshot.items.find((i) => i.slot === 'wrist')).toMatchObject({ itemId: 9898, extra: [12752], suffixId: null, itemLevel: 60 })
    expect(snapshot.items.find((i) => i.slot === 'mainhand')).toMatchObject({ name: 'Warden Staff', nameFr: 'Bâton de gardien', itemLevel: 63 })
    // Head 76, wrist 60, and the staff (two-handed, no off-hand) twice: (76 + 60 + 63 * 2) / 4.
    expect(snapshot.averageItemLevel).toBe(65.5)
    expect(Date.parse(snapshot.capturedAt)).not.toBeNaN()
  })

  it('accepts a code wrapped over lines or quoted in a sentence', async () => {
    const { service, character } = setup()
    const code = addonCode(DRUID)
    const wrapped = `${code.slice(0, 40)}\n${code.slice(40, 90)}\r\n  ${code.slice(90)}\n`
    expect((await service.parseImport(wrapped, character)).items).toHaveLength(5)
    expect((await service.parseImport(`mon code : ${code} merci !`, character)).items).toHaveLength(5)
  })

  it('accepts a code followed by words or punctuation', async () => {
    const { service, character } = setup()
    const code = addonCode(DRUID)
    for (const text of [`${code} merci`, `${code}\nmerci !`, `${code}.`, `« ${code} »`, `${code}\n${code}`])
      expect((await service.parseImport(text, character)).items, JSON.stringify(text.slice(-10))).toHaveLength(5)
    // Every reading of a newer code still says so.
    const newer = `!FR2!${Buffer.from('{}').toString('base64url')} merci`
    expect((await importError(service.parseImport(newer, character))).message).toMatch(/version plus récente/)
  })

  it('splits a full name given without a separate surname', async () => {
    const { service, character } = setup()
    const oneField = addonCode({ ...DRUID, name: 'Éloïse Brisecorne', surname: '' })
    await expect(service.parseImport(oneField, character)).resolves.toBeTruthy()
    const cousin = addonCode({ ...DRUID, name: 'Éloïse Ventfort', surname: '' })
    expect((await importError(service.parseImport(cousin, character))).message).toBe(
      'Cet export est celui d’Éloïse Ventfort, pas d’Éloïse Brisecorne',
    )
  })

  it('works without the optional fields', async () => {
    const { service, character } = setup()
    const { raceId: _raceId, guild: _guild, ranks: _ranks, ...minimal } = DRUID
    const snapshot = await service.parseImport(addonCode({ ...minimal, items: [] }), character)
    // Without individual talents a feral druid stays "feral".
    expect(snapshot).toMatchObject({ detectedSpec: 'feral', guild: null, race: 'Elfe de la nuit', items: [], averageItemLevel: null })
  })

  it('matches names without case, and surnames only when both are known', async () => {
    const shout = setup()
    await expect(shout.service.parseImport(addonCode({ ...DRUID, name: 'ÉLOÏSE', surname: 'brisecorne' }), shout.character)).resolves.toBeTruthy()
    const noSurname = setup('DRUID', 'Éloïse', null)
    await expect(noSurname.service.parseImport(addonCode(DRUID), noSurname.character)).resolves.toBeTruthy()
    const blankSurname = setup()
    await expect(blankSurname.service.parseImport(addonCode({ ...DRUID, surname: '' }), blankSurname.character)).resolves.toBeTruthy()
  })

  it('refuses someone else’s export', async () => {
    const other = setup('DRUID', 'Sarouelman', 'Lebabos')
    const err = await importError(other.service.parseImport(addonCode(DRUID), other.character))
    expect(err.message).toBe('Cet export est celui d’Éloïse Brisecorne, pas de Sarouelman Lebabos')

    const cousin = setup('DRUID', 'Éloïse', 'Ventfort')
    const err2 = await importError(cousin.service.parseImport(addonCode(DRUID), cousin.character))
    expect(err2.message).toBe('Cet export est celui d’Éloïse Brisecorne, pas d’Éloïse Ventfort')
  })

  it('refuses an export of another class', async () => {
    const { service, character } = setup('MAGE', 'Éloïse', 'Brisecorne', 'frost')
    const err = await importError(service.parseImport(addonCode(DRUID), character))
    expect(err.message).toBe('Cet export vient d’un Druide, alors qu’Éloïse est Mage dans le roster. Corrige sa classe d’abord.')
  })

  it('explains unreadable codes', async () => {
    const { service, character } = setup()
    expect((await importError(service.parseImport('!FR1!@@@', character))).message).toMatch(/^Code illisible/)
    expect((await importError(service.parseImport('!FR1!aGVsbG8', character))).message).toMatch(/^Code illisible/)
    expect((await importError(service.parseImport('!FR2!e30', character))).message).toMatch(/version plus récente/)
    expect((await importError(service.parseImport('Salut les gars', character))).message).toMatch(/\/fraid/)
    const missing = `!FR1!${Buffer.from(JSON.stringify({ v: 1, name: 'Éloïse' })).toString('base64url')}`
    expect((await importError(service.parseImport(missing, character))).message).toMatch(/^Code incomplet/)
  })
})

describe('WoWSims export', () => {
  const wowsims = fixture('wowsims-export.json')

  it('maps the EquipmentSpec order, enchants, suffixes and talents', async () => {
    const { service, character } = setup('MAGE', 'Esteban', 'Delsol', 'frost')
    const snapshot = await service.parseImport(JSON.stringify(wowsims, null, 2), character)
    expect(snapshot).toMatchObject({
      source: 'addon',
      level: 60,
      race: 'Éolide de l’Ordre suprême',
      detectedSpec: 'arcane',
      talents: [
        { name: 'Arcanes', points: 32 },
        { name: 'Feu', points: 16 },
        { name: 'Givre', points: 3 },
      ],
    })
    // 17 positions, the wrist one is empty.
    expect(snapshot.items).toHaveLength(16)
    expect(snapshot.items.some((i) => i.slot === 'wrist')).toBe(false)
    expect(snapshot.items.find((i) => i.slot === 'back')).toMatchObject({ itemId: 9898, suffixId: -12, extra: [] })
    expect(snapshot.items.find((i) => i.slot === 'hands')).toMatchObject({ itemId: 226930, enchantId: 8485 })
    expect(snapshot.items.find((i) => i.slot === 'mainhand')).toMatchObject({ itemId: 22383, enchantId: 8217, itemLevel: 64 })
    expect(snapshot.items.find((i) => i.slot === 'ranged')?.itemId).toBe(18338)
  })

  it('reads items given as an object keyed from 1', async () => {
    const { service, character } = setup('MAGE', 'Esteban', 'Delsol', 'frost')
    const items = { 1: { id: 18727 }, 15: { id: 22383, enchant: 8217 }, 17: { id: 18338 } }
    const snapshot = await service.parseImport(JSON.stringify({ ...wowsims, gear: { items } }), character)
    expect(snapshot.items.map((i) => `${i.slot}:${i.itemId}`)).toEqual(['head:18727', 'mainhand:22383', 'ranged:18338'])
  })

  it('uses the exporter’s bear spec and the Shockadin talents', async () => {
    const druid = setup()
    const bear = { ...wowsims, name: 'Éloïse', class: 'druid', spec: 'feral_bear', talents: '-503202312203-05' }
    expect((await druid.service.parseImport(JSON.stringify(bear), druid.character)).detectedSpec).toBe('bear')

    const paladin = setup('PALADIN', 'Aldric', null, 'ret')
    // Holy Shock is the 14th Holy talent, Champion of the Light the 16th Retribution talent.
    const holy = '55050000030001'
    const ret = '5530320100120035'
    const shock = { ...wowsims, name: 'Aldric', class: 'paladin', spec: 'retribution', talents: `${holy}--${ret}` }
    const snapshot = await paladin.service.parseImport(JSON.stringify(shock), paladin.character)
    expect(snapshot.talents?.map((t) => t.points)).toEqual([19, 0, 30])
    expect(snapshot.detectedSpec).toBe('shock')
    const noShock = { ...shock, talents: `${holy.slice(0, 13)}0--${ret}` }
    expect((await paladin.service.parseImport(JSON.stringify(noShock), paladin.character)).detectedSpec).toBe('ret')
  })

  it('refuses another character, another game or broken JSON', async () => {
    const { service, character } = setup('MAGE', 'Sarouelman', 'Lebabos', 'frost')
    expect((await importError(service.parseImport(JSON.stringify(wowsims), character))).message).toBe(
      'Cet export est celui d’Esteban, pas de Sarouelman Lebabos',
    )
    const esteban = setup('MAGE', 'Esteban', 'Delsol', 'frost')
    expect((await importError(esteban.service.parseImport(JSON.stringify({ ...wowsims, flavor: 'classic' }), esteban.character))).message).toBe(
      'Cet export WoWSims ne vient pas de WoW Forever',
    )
    expect((await importError(esteban.service.parseImport('{"name": "Esteban", ', esteban.character))).message).toMatch(/^Export WoWSims illisible/)
    expect((await importError(esteban.service.parseImport('{"name": "Esteban"}', esteban.character))).message).toMatch(/ne contient pas d’équipement/)
  })
})
