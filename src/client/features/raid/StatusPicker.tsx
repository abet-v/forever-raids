// The five big sign-up buttons (Je viens, En retard, Peut-être, Réserve, Absent), each with
// its hint, coloured like the status badges once chosen. Keyboard: one tab stop, arrow keys
// move the choice (WAI-ARIA radio group). Choosing never submits on its own.

import { useId, useRef, type KeyboardEvent } from 'react'
import { clsx } from '../../components/ui.tsx'
import { statusTone } from '../../components/wow.tsx'
import { STATUS_ACTIONS, STATUS_HINTS } from '../../../shared/labels.ts'
import { SIGNUP_STATUSES, type SignupStatus } from '../../../shared/types.ts'
import { StatusDot } from './RaidBits.tsx'
import type { CommentedStatus } from './roster.ts'

export const COMMENT_PLACEHOLDERS: Record<CommentedStatus, string> = {
  late: 'Ex. : j’arrive vers 21 h 30',
  tentative: 'Ex. : je confirme mercredi midi',
  bench: 'Ex. : dispo à partir de 22 h',
  absent: 'Ex. : en déplacement cette semaine',
}

const ARROW_STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }

export function StatusPicker({
  value,
  saved,
  onChange,
  disabled,
  label = 'Ta réponse',
  describedBy,
}: {
  value: SignupStatus | null
  /** Status currently stored on the server, flagged "actuel". */
  saved?: SignupStatus | null
  onChange: (status: SignupStatus) => void
  disabled?: boolean
  label?: string
  /** id of an error message about the choice. */
  describedBy?: string
}) {
  const refs = useRef<(HTMLButtonElement | null)[]>([])
  const uid = useId()
  const tabStop = value ? SIGNUP_STATUSES.indexOf(value) : 0

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = ARROW_STEP[e.key]
    if (!step || disabled) return
    e.preventDefault()
    const from = refs.current.findIndex((el) => el === e.target)
    const next = ((from < 0 ? tabStop : from) + step + SIGNUP_STATUSES.length) % SIGNUP_STATUSES.length
    onChange(SIGNUP_STATUSES[next]!)
    refs.current[next]?.focus()
  }

  return (
    <div
      role="radiogroup"
      aria-label={label}
      aria-describedby={describedBy}
      onKeyDown={onKeyDown}
      className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5"
    >
      {SIGNUP_STATUSES.map((s, i) => {
        const active = value === s
        return (
          <button
            key={s}
            ref={(el) => {
              refs.current[i] = el
            }}
            type="button"
            role="radio"
            aria-checked={active}
            // Named by the action ("Je viens"), described by its hint.
            aria-labelledby={`${uid}-${s}-label`}
            aria-describedby={`${uid}-${s}-hint`}
            tabIndex={i === tabStop ? 0 : -1}
            disabled={disabled}
            onClick={() => onChange(s)}
            className={clsx(
              'flex min-h-16 flex-col items-start justify-center gap-1 rounded-lg border px-3 py-2 text-left transition-colors',
              'disabled:cursor-not-allowed disabled:opacity-50',
              // "Je viens" is the common answer: full width on phones.
              i === 0 && 'col-span-2 sm:col-span-1',
              active
                ? clsx(statusTone(s), 'ring-1 ring-current')
                : 'border-line-strong bg-surface-2 text-ink hover:border-gold/50 hover:bg-surface-3',
            )}
          >
            <span id={`${uid}-${s}-label`} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-semibold">
              <StatusDot status={s} />
              {STATUS_ACTIONS[s]}
              {saved === s && (
                <span className="rounded bg-black/30 px-1 py-px text-[0.65rem] font-medium tracking-wide text-ink-muted uppercase">
                  actuel
                </span>
              )}
            </span>
            <span id={`${uid}-${s}-hint`} className={clsx('text-xs leading-snug', active ? 'opacity-90' : 'text-ink-muted')}>
              {STATUS_HINTS[s]}
            </span>
          </button>
        )
      })}
    </div>
  )
}
