// Text of a recap: paragraphs, points ("- ", indented for a sub-point), **bold**, *italic*,
// [[Player Name]] and [text](https://…). Built as React elements: the text is never HTML.

import { Fragment, type ReactNode } from 'react'
import { clsx } from '../../components/ui.tsx'
import { CharacterName } from '../../components/wow.tsx'
import type { PlayerLookup } from './format.ts'

export type RichBlock =
  | { type: 'p'; text: string }
  | { type: 'ul'; items: { text: string; depth: 0 | 1 }[] }

const POINT = /^(\s*)[-•*]\s+(.*)$/

/** Paragraphs and lists of a text; lines of a paragraph join with a space. */
export function parseRich(text: string): RichBlock[] {
  const blocks: RichBlock[] = []
  let current: RichBlock | null = null
  for (const raw of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!raw.trim()) {
      current = null
      continue
    }
    const point = POINT.exec(raw)
    if (point) {
      const depth: 0 | 1 = point[1]!.replace(/\t/g, '  ').length >= 2 ? 1 : 0
      if (current?.type !== 'ul') {
        current = { type: 'ul', items: [] }
        blocks.push(current)
      }
      // A sub-point needs a point above it.
      current.items.push({ text: point[2]!.trim(), depth: current.items.length > 0 ? depth : 0 })
      continue
    }
    if (current?.type === 'ul' && /^\s{2,}/.test(raw)) {
      // An indented line under a point continues it.
      const last = current.items[current.items.length - 1]!
      last.text = `${last.text} ${raw.trim()}`
      continue
    }
    if (current?.type === 'p') current.text = `${current.text} ${raw.trim()}`
    else {
      current = { type: 'p', text: raw.trim() }
      blocks.push(current)
    }
  }
  return blocks
}

const INLINE = /\*\*(.+?)\*\*|\*(?!\s)(.+?)(?<!\s)\*|\[\[(.+?)\]\]|\[([^\]]+)\]\((https:\/\/[^)\s]+)\)/g

/** Inline marks of one line of text. */
export function renderInline(text: string, players: PlayerLookup | null, depth = 0): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  for (const m of text.matchAll(INLINE)) {
    const at = m.index ?? 0
    if (at > last) out.push(text.slice(last, at))
    const key = `${at}`
    const [, bold, italic, player, linkText, href] = m
    if (bold != null)
      out.push(
        <strong key={key} className="font-semibold text-ink">
          {depth < 2 ? renderInline(bold, players, depth + 1) : bold}
        </strong>,
      )
    else if (italic != null) out.push(<em key={key}>{depth < 2 ? renderInline(italic, players, depth + 1) : italic}</em>)
    else if (player != null) {
      const character = players?.(player) ?? null
      out.push(
        character ? (
          <CharacterName key={key} character={character} showIcon={false} className="align-baseline" />
        ) : (
          <strong key={key} className="font-semibold text-ink">
            {player}
          </strong>
        ),
      )
    } else if (linkText != null && href != null)
      out.push(
        <a
          key={key}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="text-gold underline decoration-gold/40 underline-offset-2 hover:text-gold-strong hover:decoration-gold-strong"
        >
          {linkText}
        </a>,
      )
    last = at + m[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}

export function RichText({
  text,
  players,
  className,
}: {
  text: string
  players: PlayerLookup | null
  className?: string
}) {
  const blocks = parseRich(text)
  return (
    <div className={clsx('flex max-w-[62ch] flex-col gap-2.5 leading-relaxed text-pretty', className)}>
      {blocks.map((b, i) =>
        b.type === 'p' ? (
          <p key={i}>{renderInline(b.text, players)}</p>
        ) : (
          <ul key={i} className="flex flex-col gap-1.5">
            {b.items.map((item, j) => (
              <li key={j} className={clsx('flex gap-2.5', item.depth === 1 && 'pl-5')}>
                <span
                  aria-hidden="true"
                  className={clsx(
                    'mt-[0.6rem] shrink-0',
                    item.depth === 0 ? 'size-1.5 rotate-45 bg-gold/80' : 'size-1 rounded-full bg-ink-faint',
                  )}
                />
                <span className="min-w-0">
                  <Fragment>{renderInline(item.text, players)}</Fragment>
                </span>
              </li>
            ))}
          </ul>
        ),
      )}
    </div>
  )
}
