// The in-game loot module (addon/BigoutsNaddon/Loot) run in a fake WoW: Forever client
// (tests/addon/harness.lua). Each Lua scenario of tests/addon/scenarios.lua is one test here, and
// the codes it exports go through the website's decoder, so the add-on and the site agree.

import { spawnSync } from 'node:child_process'
import fs from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const root = fileURLToPath(new URL('../../', import.meta.url))
const scenarios = fileURLToPath(new URL('./scenarios.lua', import.meta.url))
const decoderPath = new URL('../../src/server/loot/code.ts', import.meta.url)

/** WoW runs Lua 5.1; LuaJIT is close enough. Missing interpreter: the tests are skipped. */
const lua = ['lua5.1', 'luajit', 'lua'].find((bin) => spawnSync(bin, ['-v'], { stdio: 'ignore' }).status === 0)

const run = lua ? spawnSync(lua, [scenarios, 'addon/BigoutsNaddon'], { cwd: root, encoding: 'utf8' }) : null
const lines = run ? run.stdout.split('\n') : []
const results = lines.filter((line) => /^(not )?ok /.test(line))
const exports = lines.filter((line) => line.startsWith('EXPORT=')).map((line) => line.slice('EXPORT='.length))

describe('loot add-on files', () => {
  it('announces the same version in its .toc and in its code', () => {
    const toc = fs.readFileSync(new URL('../../addon/BigoutsNaddon/BigoutsNaddon.toc', import.meta.url), 'utf8')
    const util = fs.readFileSync(new URL('../../addon/BigoutsNaddon/Loot/Util.lua', import.meta.url), 'utf8')
    const version = toc.match(/^## Version: (\S+)$/m)?.[1]
    expect(version).toBeTruthy()
    expect(util).toContain(`U.VERSION = "${version}"`)
  })
})

describe.skipIf(!lua)('loot add-on (Lua scenarios)', () => {
  it('runs every scenario without a Lua error', () => {
    expect(run?.stderr).toBe('')
    expect(results.length).toBeGreaterThan(10)
  })

  for (const line of results) {
    const failed = line.startsWith('not ok ')
    const name = line.replace(/^(not )?ok /, '').replace(/: .*$/s, '')
    it(name, () => {
      if (failed) {
        const start = lines.indexOf(line)
        const details = [line, ...lines.slice(start + 1).filter((l, i, all) => all.slice(0, i + 1).every((x) => x.startsWith('#')))]
        expect.fail(details.join('\n'))
      }
    })
  }
})

describe.skipIf(!lua || !fs.existsSync(decoderPath))('loot add-on → website', () => {
  it('exports codes the website decodes', async () => {
    const { decodeLootCode } = await import(decoderPath.href)
    expect(exports.length).toBeGreaterThanOrEqual(2)
    const full = decodeLootCode(exports[0]!)
    expect(full).toMatchObject({
      v: 1,
      kind: 'loot',
      zone: { name: "Repaire d'Onyxia", instanceId: 249 },
      exportedBy: 'Sokushi Seigen',
    })
    expect(full.awards).toHaveLength(3)
    expect(full.awards[0]).toMatchObject({
      item: 18205,
      name: "Collier d'Eskhandar",
      quality: 4,
      player: 'Sarouelman Lebabos',
      class: 'SHAMAN',
      kind: 'sr',
      roll: 60,
      boss: 1084,
      bossName: 'Onyxia',
      by: 'Sokushi Seigen',
      traded: false,
    })
    expect(full.awards[1]).toMatchObject({ player: 'Sokushi Seigen', kind: 'free', roll: null, traded: true })
    expect(full.awards[2]).toMatchObject({ player: 'Bjorn Pierrefroide', kind: 'de' })
    expect(full.reserves).toHaveLength(4)
    expect(full.bosses).toMatchObject([{ id: 1084, name: 'Onyxia' }])
    expect(full.players).toContainEqual(['Éloïse Brisecorne', 'DRUID'])
    expect(decodeLootCode(exports[1]!).awards).toEqual([])
  })
})
