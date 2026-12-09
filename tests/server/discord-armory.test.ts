import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ARMORY_UNAVAILABLE_MESSAGE,
  AUTOCOMPLETE_BUDGET_MS,
  LOOKUP_TIMEOUT_MS,
  TimeLimitError,
  armoryDirectory,
  fetchGearSoon,
  lookupCharacter,
  suggestCharacters,
  within,
} from '../../src/server/discord/armory.ts'
import type { BotContext } from '../../src/server/discord/context.ts'
import type { ArmoryDirectory, GearService } from '../../src/server/services.ts'
import type { ArmoryLookup } from '../../src/shared/types.ts'

const never = <T,>() => new Promise<T>(() => {})

function directory(patch: Partial<ArmoryDirectory> = {}): ArmoryDirectory {
  return {
    enabled: true,
    search: async () => [],
    lookup: async () => ({ status: 'not_found', message: 'Introuvable.' }),
    resolveGuild: async () => null,
    ...patch,
  }
}

/** Just the getter the helpers read. */
function contextWith(gear: Partial<GearService> | null): BotContext {
  return { gear: () => gear as GearService | null } as unknown as BotContext
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  vi.spyOn(console, 'warn').mockImplementation(() => {})
})
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

describe('discord armory: time limits', () => {
  it('gives the value, or the fallback once, whether the task throws, rejects or runs late', async () => {
    const reasons: unknown[] = []
    const fallback = (reason: unknown) => {
      reasons.push(reason)
      return 'fallback'
    }
    await expect(within(async () => 'value', 100, fallback)).resolves.toBe('value')
    await expect(
      within(
        () => {
          throw new Error('sync')
        },
        100,
        fallback,
      ),
    ).resolves.toBe('fallback')
    await expect(within(() => Promise.reject(new Error('async')), 100, fallback)).resolves.toBe('fallback')

    let finish: (value: string) => void = () => {}
    const late = within(() => new Promise<string>((resolve) => (finish = resolve)), 100, fallback)
    await vi.advanceTimersByTimeAsync(100)
    await expect(late).resolves.toBe('fallback')
    finish('too late')
    await vi.advanceTimersByTimeAsync(0)
    expect(reasons.map((r) => (r as Error).message)).toEqual(['sync', 'async', 'no answer after 100 ms'])
    expect(reasons[2]).toBeInstanceOf(TimeLimitError)
  })

  it('counts a slow or failing lookup as unavailable, logging it unless asked to keep quiet about slowness', async () => {
    const slow = directory({ lookup: () => never<ArmoryLookup>() })
    const pending = lookupCharacter(slow, 'Ysolde', 'Brisetempête')
    await vi.advanceTimersByTimeAsync(LOOKUP_TIMEOUT_MS)
    await expect(pending).resolves.toEqual({ status: 'unavailable', message: ARMORY_UNAVAILABLE_MESSAGE })
    expect(console.warn).toHaveBeenCalledTimes(1)

    const quiet = lookupCharacter(slow, 'Ysolde', 'Brisetempête', { ms: AUTOCOMPLETE_BUDGET_MS, quiet: true })
    await vi.advanceTimersByTimeAsync(AUTOCOMPLETE_BUDGET_MS)
    await expect(quiet).resolves.toMatchObject({ status: 'unavailable' })
    expect(console.warn).toHaveBeenCalledTimes(1)

    // A rejection is a bug of the directory (upstream failures come back as `unavailable`): always logged.
    const broken = directory({ lookup: () => Promise.reject(new Error('bug')) })
    await expect(lookupCharacter(broken, 'Ysolde', 'Brisetempête', { quiet: true })).resolves.toMatchObject({ status: 'unavailable' })
    expect(console.warn).toHaveBeenCalledTimes(2)
    expect(console.warn).toHaveBeenLastCalledWith(expect.stringContaining('armory lookup of "Ysolde Brisetempête" failed: Error: bug'))
  })

  it('never asks for the portrait, which Discord does not show (one request less)', async () => {
    const asked: unknown[] = []
    const dir = directory({
      lookup: async (_name, _surname, opts) => {
        asked.push(opts)
        return { status: 'not_found', message: 'Introuvable.' }
      },
    })
    await lookupCharacter(dir, 'Ysolde', 'Brisetempête')
    await lookupCharacter(dir, 'Ysolde', 'Brisetempête', { ms: AUTOCOMPLETE_BUDGET_MS, quiet: true })
    expect(asked).toEqual([{ portrait: false }, { portrait: false }])
  })

  it('gives no suggestions rather than an answer too late for Discord', async () => {
    const asked: { query: string; limit?: number }[] = []
    const ok = directory({
      search: async (query, opts) => {
        asked.push({ query, limit: opts?.limit })
        return []
      },
    })
    await expect(suggestCharacters(ok, 'ysol', 25)).resolves.toEqual([])
    expect(asked).toEqual([{ query: 'ysol', limit: 25 }])
    const pending = suggestCharacters(directory({ search: () => never() }), 'ysol', 25)
    await vi.advanceTimersByTimeAsync(AUTOCOMPLETE_BUDGET_MS)
    await expect(pending).resolves.toBeNull()
    expect(console.warn).not.toHaveBeenCalled()
  })
})

describe('discord armory: gear module', () => {
  it('asks the armory only when the directory has a source', () => {
    const enabled = directory()
    expect(armoryDirectory(contextWith({ directory: enabled }))).toBe(enabled)
    expect(armoryDirectory(contextWith({ directory: directory({ enabled: false }) }))).toBeNull()
    expect(armoryDirectory(contextWith(null))).toBeNull()
  })

  it('starts the gear fetch of a new character, never failing the answer for it', () => {
    const asked: number[] = []
    fetchGearSoon(contextWith({ refreshSoon: (id: number) => void asked.push(id) }), 7)
    expect(asked).toEqual([7])
    fetchGearSoon(
      contextWith({
        refreshSoon: () => {
          throw new Error('queue full')
        },
      }),
      8,
    )
    expect(console.warn).toHaveBeenCalledWith(expect.stringContaining('cannot schedule the gear fetch of character 8'))
    fetchGearSoon(contextWith(null), 9)
  })
})
