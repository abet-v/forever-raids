// Small text helpers for Discord messages. Free text typed by members (titles, comments,
// descriptions) always goes through inlineText or quoteText before reaching markdown.

import { escapeMarkdown } from 'discord.js'
import { CLASSES } from '../../shared/game/classes.ts'
import { RAIDS } from '../../shared/game/raids.ts'
import { SPECS } from '../../shared/game/specs.ts'
import type { ClassKey, SpecKey } from '../../shared/types.ts'

export type TimestampStyle = 't' | 'f' | 'F' | 'd' | 'D' | 'R'

/** Discord timestamp markup, rendered in each reader's time zone and language. */
export function discordTime(iso: string, style: TimestampStyle): string {
  return `<t:${Math.floor(Date.parse(iso) / 1000)}:${style}>`
}

/**
 * Cuts plain text (labels, names of options) to max characters with an ellipsis. Never splits
 * an emoji: half a surrogate pair is invalid UTF-8, and Discord refuses the whole payload.
 */
export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  let cut = text.slice(0, Math.max(0, max - 1))
  if (/[\uD800-\uDBFF]$/.test(cut)) cut = cut.slice(0, -1)
  return `${cut.trimEnd()}…`
}

const ESCAPE_ALL = { heading: true, bulletedList: true, numberedList: true, maskedLink: true } as const

/**
 * One line of member-provided text: whitespace collapsed, cut to max characters, markdown
 * escaped, mentions and timestamps neutralised so they display as typed.
 */
export function inlineText(raw: string, max: number): string {
  const flat = truncate(raw.replace(/\s+/g, ' ').trim(), max)
  return escapeMarkdown(flat, ESCAPE_ALL)
    .replace(/</g, '\\<')
    .replace(/@(everyone|here)/gi, '@\u200b$1')
}

/** Multi-line member text as a markdown quote, at most maxLines lines and about maxChars characters. */
export function quoteText(raw: string, maxChars: number, maxLines: number): string {
  const lines: string[] = []
  let budget = maxChars
  for (const line of raw.split(/\r?\n/)) {
    if (lines.length >= maxLines || budget <= 0) break
    const text = line.trim()
    if (!text) continue
    const cut = truncate(text, budget)
    budget -= cut.length
    lines.push(`> ${inlineText(cut, cut.length)}`)
  }
  return lines.join('\n')
}

export function className(cls: ClassKey): string {
  return CLASSES[cls]?.nameFr ?? cls
}

export function specName(spec: SpecKey): string {
  return SPECS[spec]?.nameFr ?? spec
}

/** "Paladin Sacré". */
export function classSpecLabel(cls: ClassKey, spec: SpecKey): string {
  return `${className(cls)} ${specName(spec)}`
}

export function instanceName(key: string): string {
  return RAIDS[key]?.nameFr ?? key
}

export function raidUrl(publicUrl: string, raidId: number): string {
  return `${publicUrl}/raids/${raidId}`
}

export function characterUrl(publicUrl: string, characterId: number): string {
  return `${publicUrl}/persos/${characterId}`
}

/** Link buttons need an address Discord accepts: no local development hosts. */
export function isLinkableUrl(url: string): boolean {
  try {
    const u = new URL(url)
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false
    return !/^(localhost|127\.|0\.0\.0\.0|\[::1?\])/.test(u.hostname)
  } catch {
    return false
  }
}

/** "mer. 9 déc., 21:00" in the guild's time zone, for places where <t:> does not render. */
export function shortDateTime(iso: string, timeZone: string): string {
  return new Intl.DateTimeFormat('fr-FR', {
    timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(iso))
}

/** Lower case without accents, for loose matching of typed text. */
export function searchKey(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('fr-FR').trim()
}
