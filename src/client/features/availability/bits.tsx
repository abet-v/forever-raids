// Pieces of the availability page: the grid a player ticks, the mark of an answer, the save line.

import { SLOT_KINDS, slotIndex, type SlotAnswer } from '../../../shared/availability.ts'
import { clsx, Spinner } from '../../components/ui.tsx'
import type { SaveState } from './autosave.ts'
import { ANSWER_LABELS, SLOT_SHORT, nextAnswer, slotName, type DayInfo } from './week.ts'

/** Tones of an answer, as on the sign-ups: available is green like "Présent", maybe blue like "Peut-être". */
export const ANSWER_TONES: Record<SlotAnswer, string> = {
  yes: 'border-ok/45 bg-ok/15 text-ok',
  maybe: 'border-info/45 bg-info/12 text-info',
  no: 'border-line-strong bg-surface-2 text-ink-faint',
}

/** Check for available, dashed ring for maybe, dash for not available: the shape says it without colour. */
export function AnswerIcon({ answer, className }: { answer: SlotAnswer; className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={clsx('inline-block size-4 shrink-0', className)} aria-hidden="true" focusable="false">
      {answer === 'yes' ? (
        <path d="M4.5 10.5 8 14l7.5-8" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
      ) : answer === 'maybe' ? (
        <circle cx="10" cy="10" r="5.2" fill="none" stroke="currentColor" strokeWidth="2" strokeDasharray="2.6 2.3" strokeLinecap="round" />
      ) : (
        <path d="M6.5 10h7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  )
}

/**
 * One row per day, the afternoon and evening buttons on the right. A tap moves a slot from
 * "Pas dispo" to "Dispo", then "Peut-être", then back.
 */
export function SlotPicker({
  days,
  value,
  onChange,
  disabled,
}: {
  days: readonly DayInfo[]
  value: readonly SlotAnswer[]
  onChange: (next: SlotAnswer[]) => void
  disabled?: boolean
}) {
  const toggle = (index: number) => {
    const next = [...value]
    next[index] = nextAnswer(value[index] ?? 'no')
    onChange(next)
  }
  return (
    <ul className="divide-y divide-line/60">
      {days.map((day, d) => (
        <li key={day.key} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-ink">
              <span className="capitalize">{day.number ? day.short : day.long}</span>
              {day.number && <span className="tabular"> {day.number}</span>}
            </p>
            {day.holiday && <p className="text-xs text-gold">{day.holiday}</p>}
          </div>
          <div className="flex gap-2">
            {SLOT_KINDS.map((kind) => {
              const i = slotIndex(d, kind)
              const answer = value[i] ?? 'no'
              return (
                <button
                  key={kind}
                  type="button"
                  disabled={disabled}
                  onClick={() => toggle(i)}
                  aria-label={`${slotName(day, kind)} : ${ANSWER_LABELS[answer]}`}
                  title="Touche pour changer : Pas dispo, Dispo, Peut-être"
                  className={clsx(
                    'flex h-12 w-[6.75rem] flex-col items-center justify-center rounded-lg border px-1.5 transition-colors select-none sm:w-28 sm:px-2',
                    'disabled:cursor-not-allowed disabled:opacity-60',
                    ANSWER_TONES[answer],
                    answer === 'no' && 'hover:border-[#5d4f3a] hover:text-ink-muted',
                  )}
                >
                  <span className="text-[0.7rem] leading-4 text-ink-muted">{SLOT_SHORT[kind]}</span>
                  <span className="inline-flex items-center gap-1 text-sm leading-5 font-semibold">
                    <AnswerIcon answer={answer} className="size-3.5" />
                    {ANSWER_LABELS[answer]}
                  </span>
                </button>
              )
            })}
          </div>
          {/* Right-aligned, so it sits under the evening button it is about. */}
          {day.notes.evening && <p className="basis-full text-right text-xs text-gold-strong italic">{day.notes.evening}</p>}
        </li>
      ))}
    </ul>
  )
}

/** Where the autosave stands, with a retry after a failure. */
export function SaveStatus({
  autosave,
  answered,
}: {
  autosave: { state: SaveState; error: unknown; retry: () => void }
  answered: boolean
}) {
  if (autosave.state === 'saving')
    return (
      <span className="inline-flex items-center gap-1.5 text-xs text-ink-muted" role="status">
        <Spinner className="size-3.5" /> Enregistrement…
      </span>
    )
  if (autosave.state === 'error')
    return (
      <span className="inline-flex flex-wrap items-center gap-x-2 text-xs text-bad" role="alert">
        Pas enregistré ({autosave.error instanceof Error ? autosave.error.message : 'erreur'})
        <button type="button" onClick={autosave.retry} className="rounded font-medium underline underline-offset-4 hover:text-gold-strong">
          Réessayer
        </button>
      </span>
    )
  if (autosave.state === 'saved' || answered)
    return (
      <span className="inline-flex items-center gap-1 text-xs text-ok" role="status">
        <AnswerIcon answer="yes" className="size-3.5" /> Enregistré
      </span>
    )
  return null
}
