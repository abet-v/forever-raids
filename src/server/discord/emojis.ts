// Class icons as application emojis. Names stay short because every "<:name:id>" counts toward
// the 4000-character budget of an announcement. Missing emojis fall back to text.

import type { APIMessageComponentEmoji, ClientApplication } from 'discord.js'
import { CLASSES, CLASS_LIST } from '../../shared/game/classes.ts'
import type { ClassKey } from '../../shared/types.ts'
import { describeError } from './api-errors.ts'
import type { Logger } from './context.ts'

export const CLASS_EMOJI_NAMES: Record<ClassKey, string> = {
  WARRIOR: 'cwa',
  PALADIN: 'cpa',
  HUNTER: 'chu',
  ROGUE: 'cro',
  PRIEST: 'cpr',
  SHAMAN: 'csh',
  MAGE: 'cma',
  WARLOCK: 'cwl',
  DRUID: 'cdr',
}

export interface EmojiRef {
  id: string
  name: string
}

export type ClassEmojis = Partial<Record<ClassKey, EmojiRef>>

/** "<:cwa:123…>", or null when the class has no emoji. */
export function classEmojiMarkup(emojis: ClassEmojis, cls: ClassKey): string | null {
  const e = emojis[cls]
  return e ? `<:${e.name}:${e.id}>` : null
}

/** Emoji for buttons and select options. */
export function classEmojiPartial(emojis: ClassEmojis, cls: ClassKey): APIMessageComponentEmoji | undefined {
  const e = emojis[cls]
  return e ? { id: e.id, name: e.name } : undefined
}

export function classIconUrl(cls: ClassKey): string {
  return `https://wow.zamimg.com/images/wow/icons/large/${CLASSES[cls].icon}.jpg`
}

const MAX_EMOJI_BYTES = 256 * 1024

async function downloadIcon(url: string): Promise<string> {
  const res = await fetch(url, { signal: AbortSignal.timeout(10_000) })
  if (!res.ok) throw new Error(`HTTP ${res.status} on ${url}`)
  const type = (res.headers.get('content-type') ?? '').split(';')[0]?.trim() || 'image/jpeg'
  if (!type.startsWith('image/')) throw new Error(`${url} is not an image (${type})`)
  const data = Buffer.from(await res.arrayBuffer())
  if (data.length === 0 || data.length > MAX_EMOJI_BYTES) throw new Error(`${url}: unexpected size ${data.length}`)
  return `data:${type};base64,${data.toString('base64')}`
}

/**
 * Fetches the application's emojis and uploads the missing class icons from Wowhead's CDN.
 * Never throws: classes whose emoji cannot be found or created are left out.
 */
export async function syncClassEmojis(application: ClientApplication, log: Logger): Promise<ClassEmojis> {
  const result: ClassEmojis = {}
  let byName: Map<string, EmojiRef>
  try {
    const existing = await application.emojis.fetch()
    byName = new Map(existing.map((e) => [e.name, { id: e.id, name: e.name }] as const))
  } catch (err) {
    log.warn(`cannot list the application emojis, class icons fall back to text (${describeError(err)})`)
    return result
  }
  for (const info of CLASS_LIST) {
    const name = CLASS_EMOJI_NAMES[info.key]
    const found = byName.get(name)
    if (found) {
      result[info.key] = found
      continue
    }
    try {
      const created = await application.emojis.create({ attachment: await downloadIcon(classIconUrl(info.key)), name })
      result[info.key] = { id: created.id, name: created.name }
      log.info(`uploaded the ${info.nameEn} emoji (${name})`)
    } catch (err) {
      log.warn(`cannot upload the ${info.nameEn} emoji, it falls back to text (${describeError(err)})`)
    }
  }
  return result
}
