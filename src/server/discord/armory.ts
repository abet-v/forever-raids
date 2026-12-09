// The armory directory as the bot uses it. Discord gives 3 s to answer an autocompletion, and a
// member waits behind "thinking…" during a lookup, so every call here has a time limit and a
// fallback: a slow or failing armory gives fewer suggestions or `unavailable`, never an error.

import type { ArmoryLookup, ArmorySuggestion } from '../../shared/types.ts'
import type { ArmoryDirectory } from '../services.ts'
import { describeError } from './api-errors.ts'
import { log, type BotContext } from './context.ts'

/** Time given to the armory while answering an autocompletion (Discord allows 3 s in all). */
export const AUTOCOMPLETE_BUDGET_MS = 2_000
/** Longest wait for a lookup behind a deferred reply: past it the armory counts as unavailable. */
export const LOOKUP_TIMEOUT_MS = 10_000

/** Like the directory's own messages: what happened and when to try again; each caller says what to do meanwhile. */
export const ARMORY_UNAVAILABLE_MESSAGE = 'L’armurerie ne répond pas pour l’instant. Réessaie dans quelques minutes.'

/** Reason given to a fallback when the task took too long. */
export class TimeLimitError extends Error {
  constructor(ms: number) {
    super(`no answer after ${ms} ms`)
    this.name = 'TimeLimitError'
  }
}

/**
 * The value of task, or fallback(reason) when it throws, rejects or takes longer than ms (reason
 * is then a TimeLimitError). A late task keeps running unobserved: the directory cannot cancel
 * its calls.
 */
export function within<T>(task: () => Promise<T>, ms: number, fallback: (reason: unknown) => T): Promise<T> {
  return new Promise<T>((resolve) => {
    let settled = false
    const settle = (value: () => T) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(value())
    }
    const timer = setTimeout(() => settle(() => fallback(new TimeLimitError(ms))), ms)
    let promise: Promise<T>
    try {
      promise = task()
    } catch (err) {
      promise = Promise.reject(err)
    }
    promise.then(
      (value) => settle(() => value),
      (err: unknown) => settle(() => fallback(err)),
    )
  })
}

/** The directory when it can ask an armory (Battle.net, or Raider.IO without a key), else null. */
export function armoryDirectory(ctx: BotContext): ArmoryDirectory | null {
  const directory = ctx.gear()?.directory
  return directory?.enabled ? directory : null
}

/** Logs why the directory gave no answer; running out of time is expected while typing (quiet). */
function reportFailure(what: string, reason: unknown, quietOnTimeLimit: boolean): void {
  if (quietOnTimeLimit && reason instanceof TimeLimitError) return
  log.warn(`armory ${what} failed: ${describeError(reason)}`)
}

/**
 * The armory's record of a character: `unavailable` when the directory fails or is too slow.
 * quiet: running out of time is not logged (autocompletion, where it is expected). Discord never
 * shows the portrait: it is not asked, which saves a request (and half a second of pacing).
 */
export function lookupCharacter(
  directory: ArmoryDirectory,
  name: string,
  surname: string,
  opts: { ms?: number; quiet?: boolean } = {},
): Promise<ArmoryLookup> {
  return within(
    () => directory.lookup(name, surname, { portrait: false }),
    opts.ms ?? LOOKUP_TIMEOUT_MS,
    (reason): ArmoryLookup => {
      reportFailure(`lookup of "${name} ${surname}"`, reason, opts.quiet === true)
      return { status: 'unavailable', message: ARMORY_UNAVAILABLE_MESSAGE }
    },
  )
}

/** Suggestions for what was typed, null when the directory fails or cannot answer in time. */
export function suggestCharacters(directory: ArmoryDirectory, query: string, limit: number): Promise<ArmorySuggestion[] | null> {
  return within(
    () => directory.search(query, { limit }),
    AUTOCOMPLETE_BUDGET_MS,
    (reason) => {
      reportFailure(`search of "${query}"`, reason, true)
      return null
    },
  )
}

/** Fetches the gear of a character just created from Discord, in the background. */
export function fetchGearSoon(ctx: BotContext, characterId: number): void {
  try {
    ctx.gear()?.refreshSoon(characterId)
  } catch (err) {
    log.warn(`cannot schedule the gear fetch of character ${characterId}: ${describeError(err)}`)
  }
}
