import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { unzipSync } from 'fflate'
import { describe, expect, it } from 'vitest'
import { decodeAddonCode } from '../../src/server/gear/imports.ts'
import { addonFiles, buildAddonZip } from '../../scripts/build-addon.ts'
import { WARDEN_STAFF, fakeFetch, testService, testRepo, wowheadRoute } from './fixtures/gear/helpers.ts'

const root = new URL('../../', import.meta.url)
const addonDir = new URL('addon/BigoutsNaddon/', root)
const luaPath = new URL('BigoutsNaddon.lua', addonDir)
const tocPath = new URL('BigoutsNaddon.toc', addonDir)
const harness = new URL('./fixtures/gear/wow-harness.lua', import.meta.url)

/** WoW runs Lua 5.1; LuaJIT is close enough. Missing interpreter: the Lua test is skipped. */
const lua = ['lua5.1', 'luajit', 'lua'].find((bin) => spawnSync(bin, ['-v'], { stdio: 'ignore' }).status === 0)

function runHarness(scenario = 'default'): Record<string, string> {
  const run = spawnSync(lua!, [fileURLToPath(harness), fileURLToPath(luaPath), scenario], { encoding: 'utf8' })
  expect(run.stderr).toBe('')
  expect(run.status).toBe(0)
  return Object.fromEntries(
    run.stdout
      .trim()
      .split('\n')
      .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
  )
}

describe('in-game add-on', () => {
  it('declares Forever’s interface and loads its Lua file', () => {
    const toc = fs.readFileSync(tocPath, 'utf8')
    expect(toc).toMatch(/^## Interface: 16001$/m)
    expect(toc).toMatch(/^BigoutsNaddon\.lua$/m)
    // /fraid saves nothing; the loot module (/butin) keeps its sessions in BigoutsNaddonDB.
    expect(toc).toMatch(/^## SavedVariables: BigoutsNaddonDB$/m)
  })

  it('zips every source file so the archive extracts as BigoutsNaddon/', () => {
    const files = unzipSync(buildAddonZip())
    const names = Object.keys(files).filter((n) => !n.endsWith('/')).sort()
    expect(names).toEqual(addonFiles().map((rel) => `BigoutsNaddon/${rel}`))
    expect(names).toContain('BigoutsNaddon/BigoutsNaddon.lua')
    expect(names).toContain('BigoutsNaddon/BigoutsNaddon.toc')
    for (const name of names) {
      const source = fs.readFileSync(new URL(name.replace('BigoutsNaddon/', ''), addonDir))
      expect(Buffer.from(files[name]!).equals(source), `${name} differs from addon/BigoutsNaddon`).toBe(true)
    }
  })

  it('lists every Lua file of the add-on in its .toc, in a folder that exists', () => {
    const toc = fs.readFileSync(tocPath, 'utf8')
    const listed = toc
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith('#'))
      .map((line) => line.replaceAll('\\', '/'))
    expect(listed.sort()).toEqual(addonFiles().filter((rel) => rel.endsWith('.lua')).sort())
  })

  it.skipIf(!lua)('builds a code the site reads (real Lua, stubbed game API)', async () => {
    const out = runHarness()
    expect(out.RESTORED).toBe('true')
    expect(out.SPECIAL).toBe('true')
    expect(out.HIDDEN).toBe('true')
    // The box takes the keyboard while shown and gives it back once the window is closed.
    expect(out.FOCUS_SHOWN).toBe('true')
    expect(out.FOCUS_HIDDEN).toBe('false')
    expect(out.PRINTED).toBe('0')
    const code = out.CODE ?? ''
    expect(code).toMatch(/^!FR1![A-Za-z0-9_-]+$/)
    expect(decodeAddonCode(code)).toMatchObject({
      v: 1,
      name: 'Éloïse',
      surname: 'Brisecorne',
      class: 'DRUID',
      race: 'NightElf',
      raceId: 4,
      level: 60,
      guild: 'Les "Vaillants"',
      talents: [0, 31, 20],
      ranks: [
        [134403, 3],
        [134399, 5],
      ],
    })

    const repo = testRepo()
    const { service } = testService({ repo, fetch: fakeFetch(wowheadRoute({ 943: WARDEN_STAFF })).fetch })
    const character = repo.createCharacter({ name: 'Éloïse', surname: 'Brisecorne', class: 'DRUID', spec: 'rdruid' })
    const snapshot = await service.parseImport(code, character)
    expect(snapshot).toMatchObject({ source: 'addon', detectedSpec: 'bear', race: 'Elfe de la nuit', guild: 'Les "Vaillants"', level: 60 })
    expect(snapshot.items.map((i) => `${i.slot}:${i.itemId}`)).toEqual(['head:16900', 'back:21710', 'wrist:9898', 'mainhand:943'])
    expect(snapshot.items.find((i) => i.slot === 'wrist')?.extra).toEqual([12752])
    expect(snapshot.items.find((i) => i.slot === 'head')).toMatchObject({ enchantId: 1505, itemLevel: 76 })
  })

  it.skipIf(!lua)('reads the talents through C_ClassTalents when the spec group API is missing', () => {
    const out = runHarness('class-talents')
    expect(decodeAddonCode(out.CODE ?? '')).toMatchObject({
      talents: [0, 31, 20],
      ranks: [
        [134403, 3],
        [134399, 5],
      ],
    })
  })
})
