// Small presentational pieces shared by the roster, the character panel and the settings page.

import type { ReactNode } from 'react'
import { Button, clsx } from '../../components/ui.tsx'
import { formatDateTime, formatPercent, pluralize } from '../../lib/format.ts'
import type { AttendanceStats, GearSource } from '../../../shared/types.ts'
import { gearFreshness, gearSourceLabel, updatedAgo, type Freshness } from './gear.ts'
import { attendanceTone, type AttendanceTone } from './roster.ts'

/**
 * A background refetch failed while older data is still on screen: say so and offer a retry,
 * instead of swapping the data for an error (and dropping what is being edited).
 */
export function RefreshFailed({
  error,
  onRetry,
  retrying,
  className,
}: {
  error: unknown
  onRetry: () => void
  retrying: boolean
  className?: string
}) {
  if (!error) return null
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div
      role="status"
      className={clsx(
        'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg border border-warn/35 bg-warn/10 px-3 py-1.5 text-sm text-warn',
        className,
      )}
    >
      <span>Impossible d’actualiser ({message}) : les infos affichées peuvent dater un peu.</span>
      <Button size="sm" variant="ghost" onClick={onRetry} loading={retrying}>
        Réessayer
      </Button>
    </div>
  )
}

/** Secondary button look, for links (Button only renders <button>). */
export const buttonLinkClass =
  'inline-flex h-8 items-center justify-center gap-1.5 rounded-lg border border-line-strong bg-surface-3 px-3 text-sm text-ink transition-colors hover:border-gold/50 hover:bg-[#322b21]'

const TONE_BG: Record<AttendanceTone, string> = { ok: 'bg-ok', warn: 'bg-warn', bad: 'bg-bad', none: 'bg-transparent' }
const TONE_TEXT: Record<AttendanceTone, string> = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad', none: 'text-ink-faint' }

export function AttendanceBar({ rate, className }: { rate: number | null; className?: string }) {
  const pct = rate == null ? 0 : Math.round(Math.min(1, Math.max(0, rate)) * 100)
  return (
    <span aria-hidden="true" className={clsx('block h-1.5 overflow-hidden rounded-full bg-surface-3', className)}>
      <span className={clsx('block h-full rounded-full', TONE_BG[attendanceTone(rate)])} style={{ width: `${pct}%` }} />
    </span>
  )
}

export function attendanceText(a: AttendanceStats): string {
  return a.eligible > 0
    ? `${a.attended} sur ${pluralize(a.eligible, 'raid terminé', 'raids terminés')} depuis son arrivée`
    : 'Aucun raid terminé depuis son arrivée'
}

/** Percentage, bar and an explanation for screen readers and on hover. */
export function AttendanceMeter({ attendance, className }: { attendance: AttendanceStats; className?: string }) {
  const text = attendanceText(attendance)
  return (
    <span className={clsx('flex min-w-0 items-center gap-2', className)} title={text}>
      <AttendanceBar rate={attendance.rate} className="w-14 shrink-0 sm:w-16" />
      <span className={clsx('tabular text-sm', TONE_TEXT[attendanceTone(attendance.rate)])}>{formatPercent(attendance.rate)}</span>
      <span className="sr-only">{text}</span>
    </span>
  )
}

const FRESH_DOT: Record<Freshness, string> = { fresh: 'bg-ok', aging: 'bg-warn', stale: 'bg-bad', none: 'bg-line-strong' }
const FRESH_HINT: Record<Freshness, string> = {
  fresh: 'à jour',
  aging: 'un peu ancien',
  stale: 'ancien',
  none: 'jamais importé',
}

/** Age of the gear snapshot with a coloured dot. */
export function FreshnessTag({
  updatedAt,
  source,
  className,
}: {
  updatedAt: string | null
  source: GearSource | null
  className?: string
}) {
  const f = gearFreshness(updatedAt)
  const title = updatedAt
    ? `Stuff ${FRESH_HINT[f]} : ${gearSourceLabel(source)}, ${formatDateTime(updatedAt)}`
    : 'Stuff jamais importé'
  return (
    <span
      title={title}
      className={clsx('inline-flex items-center gap-1.5 text-sm whitespace-nowrap', f === 'none' ? 'text-ink-faint' : 'text-ink-muted', className)}
    >
      <span aria-hidden="true" className={clsx('size-2 shrink-0 rounded-full', FRESH_DOT[f])} />
      {updatedAt ? updatedAgo(updatedAt) : 'jamais'}
      <span className="sr-only">({FRESH_HINT[f]})</span>
    </span>
  )
}

export function DiscordGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={clsx('shrink-0', className ?? 'size-4')}>
      <path d="M5 4h14a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3h-6.5L7 22v-4H5a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3Zm4 6.25a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Zm6 0a1.25 1.25 0 1 0 0 2.5 1.25 1.25 0 0 0 0-2.5Z" />
    </svg>
  )
}

export function discordLinkText(linked: boolean, name: string | null | undefined): string {
  return linked ? `Lié à Discord${name ? ` (${name})` : ''}` : 'Pas lié à Discord'
}

/** Linked-to-Discord marker of the roster. */
export function DiscordMarker({ linked, name, className }: { linked: boolean; name?: string | null; className?: string }) {
  const text = discordLinkText(linked, name)
  return (
    <span title={text} className={clsx('inline-flex items-center', linked ? 'text-info' : 'text-ink-faint', className)}>
      {linked ? <DiscordGlyph /> : <span aria-hidden="true">–</span>}
      <span className="sr-only">{text}</span>
    </span>
  )
}

export function ExternalIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" aria-hidden="true" className={clsx('shrink-0', className ?? 'size-3.5')}>
      <path
        d="M11 3h6v6M17 3l-8 8M8 5H4v11h11v-4"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Link to another site, opened in a new tab. */
export function ExternalLink({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className={className ?? buttonLinkClass}>
      {children}
      <ExternalIcon />
      <span className="sr-only">(nouvel onglet)</span>
    </a>
  )
}
