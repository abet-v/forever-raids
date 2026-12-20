// The calendar of the whole guild: one row per player, one column per afternoon and evening.
// Players are grouped by the role of their main spec, and each role's line counts its players
// available per slot, under the guild's total. Wider than a phone: it scrolls sideways, the
// names stay in view.

import { Fragment, useRef, type ReactNode } from 'react'
import { Link } from 'wouter'
import { SLOT_KINDS, slotIndex, type SlotAnswer } from '../../../shared/availability.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import { ROLE_LABELS_PLURAL } from '../../../shared/labels.ts'
import type { Character, Raid } from '../../../shared/types.ts'
import { clsx, useEdgeFade } from '../../components/ui.tsx'
import { CharacterName, classColor, RoleIcon, WowIcon } from '../../components/wow.tsx'
import { formatTime } from '../../lib/format.ts'
import { AnswerIcon } from './bits.tsx'
import { Snowflake } from './Festive.tsx'
import { ANSWER_LABELS, SLOT_SHORT, byRole, slotName, type DayInfo, type SlotSummary } from './week.ts'

export interface CalendarAnswer {
  slots: readonly SlotAnswer[]
  comment: string | null
  character: Character
}

const STICKY_BASE = 'sticky left-0 z-10'
const STICKY = `${STICKY_BASE} bg-surface`
/**
 * Every other player row is a shade lighter, and the visitor's own row is tinted gold, so a name
 * can be followed to the far end of the week. Solid colours: the name column scrolls over the cells.
 */
const STRIPE = 'bg-[#1b1712]'
const MINE = 'bg-[#272012]'
/** The first slot of each day opens with a rule, so the two slots of a day read as a pair. */
const dayEdge = (i: number) => (i % 2 === 0 ? 'border-l border-line' : '')

function Cell({ answer }: { answer: SlotAnswer }) {
  return (
    <span
      title={ANSWER_LABELS[answer]}
      className={clsx(
        'mx-auto grid size-7 place-items-center rounded-md',
        answer === 'yes' ? 'bg-ok/20 text-ok' : answer === 'maybe' ? 'bg-info/15 text-info' : 'text-line-strong',
      )}
    >
      <AnswerIcon answer={answer} className="size-3.5" />
      <span className="sr-only">{ANSWER_LABELS[answer]}</span>
    </span>
  )
}

function PencilIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={clsx('inline-block size-3.5 shrink-0', className)} aria-hidden="true" focusable="false">
      <path d="M12.6 4.4l3 3L7 16H4v-3l8.6-8.6Z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" />
    </svg>
  )
}

export function GuildCalendar({
  days,
  answers,
  summary,
  raids,
  today,
  meId,
  onEdit,
}: {
  days: readonly DayInfo[]
  answers: readonly CalendarAnswer[]
  summary: readonly SlotSummary[]
  raids?: Map<number, Raid[]>
  /** Date of today, marked in the header when the week holds it. */
  today?: string | null
  /** The visitor's character, whose row stands out. */
  meId?: number | null
  /** Officers: change a player's answer. */
  onEdit?: (character: Character) => void
}) {
  const scroller = useRef<HTMLDivElement>(null)
  const fade = useEdgeFade(scroller, [answers.length, days.length])
  const groups = byRole(answers)
  const slots = days.flatMap((day, d) => SLOT_KINDS.map((kind) => ({ day, kind, index: slotIndex(d, kind) })))

  return (
    <div ref={scroller} className="scrollbar-thin relative -mx-4 overflow-x-auto px-4 sm:-mx-5 sm:px-5" style={fade}>
      <table className="w-full min-w-[40rem] border-separate border-spacing-0 text-sm">
        <caption className="sr-only">Dispos de chaque joueur, par jour, l’après-midi et le soir</caption>
        <thead>
          <tr>
            <th rowSpan={2} scope="col" className={clsx(STICKY, 'border-b border-line pb-1 text-left align-bottom text-xs font-medium text-ink-faint')}>
              Joueur
            </th>
            {days.map((day) => {
              const isToday = !!today && day.date === today
              return (
                <th key={day.key} colSpan={2} scope="colgroup" className="border-l border-line px-1 pb-0.5 text-center font-normal">
                  <span className={clsx('block text-xs capitalize', isToday ? 'text-gold-strong' : 'text-ink-muted')}>{day.short}</span>
                  {day.number && (
                    <span className={clsx('block leading-tight font-semibold tabular', isToday ? 'text-gold-strong' : 'text-ink')}>
                      {day.number}
                    </span>
                  )}
                  {day.holiday && <span className="block truncate text-[0.65rem] leading-tight text-gold">{day.holiday}</span>}
                </th>
              )
            })}
          </tr>
          <tr>
            {slots.map(({ day, kind, index }) => {
              const planned = raids?.get(index) ?? []
              const note = day.notes[kind]
              return (
                <th key={index} scope="col" className={clsx('border-b border-line px-0.5 pb-1 text-center align-bottom font-normal', dayEdge(index))}>
                  <span className="flex flex-col items-center gap-0.5">
                    {planned.map((r) => (
                      <Link key={r.id} href={`/raids/${r.id}`} title={`${r.title} · ${formatTime(r.startsAt)}`} className="rounded-md">
                        <WowIcon name={RAIDS[r.instance]?.icon} size="xs" />
                        <span className="sr-only">
                          {r.title}, {formatTime(r.startsAt)}
                        </span>
                      </Link>
                    ))}
                    {note && <Snowflake className="size-3.5 text-gold" title={note} />}
                    <span className="text-[0.7rem] text-ink-faint" title={slotName(day, kind)}>
                      {SLOT_SHORT[kind].charAt(0)}
                    </span>
                  </span>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className={clsx(STICKY, 'py-1.5 pr-2 text-left text-xs font-semibold text-ink')}>
              Dispo
            </th>
            {summary.map((s) => (
              <td key={s.index} className={clsx('px-0.5 py-1.5 text-center leading-tight', dayEdge(s.index))}>
                <span className={clsx('block font-semibold tabular', s.yes === 0 ? 'text-ink-faint' : 'text-ink')}>{s.yes}</span>
                {s.maybe > 0 && <span className="block text-[0.7rem] text-info tabular">+{s.maybe}</span>}
              </td>
            ))}
          </tr>
          {groups.map((g) => (
            <Fragment key={g.role}>
              <tr>
                <th scope="rowgroup" className={clsx(STICKY, 'border-t border-line pt-2 pb-1 pr-2 text-left text-xs font-medium text-ink-muted')}>
                  <span className="inline-flex items-center gap-1.5">
                    <RoleIcon role={g.role} className="size-3.5" />
                    {ROLE_LABELS_PLURAL[g.role]}
                  </span>
                </th>
                {summary.map((s) => {
                  const n = g.items.filter((a) => a.slots[s.index] === 'yes').length
                  return (
                    <td key={s.index} className={clsx('border-t border-line px-0.5 pt-2 pb-1 text-center text-xs tabular', dayEdge(s.index), n === 0 ? 'text-ink-faint/60' : 'text-ink-muted')}>
                      {n}
                    </td>
                  )
                })}
              </tr>
              {g.items.map((a, row) => {
                const mine = a.character.id === meId
                const shade = mine ? MINE : row % 2 === 1 ? STRIPE : null
                return (
                  <tr key={a.character.id} className="group">
                    <th
                      scope="row"
                      className={clsx(
                        STICKY_BASE,
                        shade ?? 'bg-surface',
                        'max-w-[12rem] py-1 pr-2 pl-1 text-left font-normal group-hover:bg-surface-3',
                        mine && 'shadow-[inset_2px_0_0_var(--color-gold)]',
                      )}
                    >
                      <span className="flex min-w-0 items-center gap-1">
                        <CharacterName character={a.character} className="min-w-0 text-[0.95rem] sm:text-base" />
                        {onEdit && (
                          <button
                            type="button"
                            onClick={() => onEdit(a.character)}
                            aria-label={`Modifier les dispos de ${a.character.name}`}
                            title="Modifier ses dispos"
                            className="grid size-6 shrink-0 place-items-center rounded-md text-ink-faint hover:bg-surface-3 hover:text-ink"
                          >
                            <PencilIcon />
                          </button>
                        )}
                      </span>
                    </th>
                    {a.slots.map((answer, i) => (
                      <td key={i} className={clsx(shade, 'px-0.5 py-1 group-hover:bg-surface-3/70', dayEdge(i))}>
                        <Cell answer={answer} />
                      </td>
                    ))}
                  </tr>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Players who raid and have not answered: a list officers can fill in from. */
export function MissingPlayers({
  characters,
  onEdit,
  children,
}: {
  characters: readonly Character[]
  onEdit?: (character: Character) => void
  children?: ReactNode
}) {
  if (characters.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm text-ink-muted">
        Pas encore répondu <span className="text-ink-faint tabular">({characters.length})</span>
        {children}
      </p>
      <ul className="flex flex-wrap gap-x-3 gap-y-1">
        {characters.map((c) => (
          <li key={c.id}>
            {onEdit ? (
              <button
                type="button"
                onClick={() => onEdit(c)}
                title={`Remplir les dispos de ${c.name}`}
                className="inline-flex items-center gap-1 rounded-md text-[0.95rem] font-semibold underline-offset-4 hover:underline"
                style={{ color: classColor(c.class) }}
              >
                {c.name}
                <PencilIcon className="text-ink-faint" />
              </button>
            ) : (
              <CharacterName character={c} className="text-[0.95rem]" />
            )}
          </li>
        ))}
      </ul>
    </div>
  )
}

/** The players' words for the guild ("dispo après 21 h le 24"). */
export function Comments({ answers }: { answers: readonly CalendarAnswer[] }) {
  const withComment = answers.filter((a) => a.comment)
  if (withComment.length === 0) return null
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-sm text-ink-muted">Les petits mots</p>
      <ul className="flex flex-col gap-1">
        {withComment.map((a) => (
          <li key={a.character.id} className="flex flex-wrap items-baseline gap-x-2 text-sm">
            <CharacterName character={a.character} showIcon={false} isStatic className="text-[0.95rem]" />
            <span className="text-ink">{a.comment}</span>
          </li>
        ))}
      </ul>
    </div>
  )
}
