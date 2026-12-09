// "Raids" tab: attendance rate and the raids the character signed up to.

import { Link } from 'wouter'
import { RAIDS } from '../../../shared/game/raids.ts'
import { RAID_STATUS_LABELS } from '../../../shared/labels.ts'
import type { CharacterDetail, CharacterRaidEntry } from '../../../shared/types.ts'
import { Badge, EmptyState, clsx } from '../../components/ui.tsx'
import { SpecIcon, StatusBadge, specLabel } from '../../components/wow.tsx'
import { formatPercent, formatShortDate, formatTime, pluralize } from '../../lib/format.ts'
import { AttendanceBar, attendanceText } from './bits.tsx'
import { ATTENDANCE_MARK_HINTS, attendanceMark, type AttendanceMarkKind } from './raidHistory.ts'

const MARK_STYLES: Record<AttendanceMarkKind, { glyph: string; tone: string }> = {
  present: { glyph: '✓', tone: 'font-semibold text-ok' },
  absent: { glyph: '✗', tone: 'font-semibold text-bad' },
  upcoming: { glyph: '–', tone: 'text-ink-faint' },
  cancelled: { glyph: '–', tone: 'text-ink-faint' },
  unrecorded: { glyph: '–', tone: 'text-ink-faint' },
}

function AttendedMark({ entry }: { entry: CharacterRaidEntry }) {
  const mark = attendanceMark(entry)
  const hint = ATTENDANCE_MARK_HINTS[mark]
  const { glyph, tone } = MARK_STYLES[mark]
  return (
    <span className={tone} title={hint}>
      <span aria-hidden="true">{glyph}</span>
      <span className="sr-only">{hint}</span>
    </span>
  )
}

export function RaidsTab({ character, onNavigate }: { character: CharacterDetail; onNavigate?: () => void }) {
  const { attendance, raids } = character
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-card border border-line bg-surface-2/60 p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p className="text-sm text-ink-muted">
            Présence{' '}
            <span className="tabular ml-1 font-display text-2xl font-semibold text-ink">{formatPercent(attendance.rate)}</span>
          </p>
          <p className="text-sm text-ink-muted">
            {attendanceText(attendance)} · inscrit à {pluralize(attendance.signedUp, 'raid', 'raids')}
          </p>
        </div>
        <AttendanceBar rate={attendance.rate} className="mt-3 h-2" />
      </div>

      {raids.length === 0 ? (
        <EmptyState title="Aucun raid pour l’instant">Ses inscriptions apparaîtront ici.</EmptyState>
      ) : (
        <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
          {raids.map((r) => {
            const raid = RAIDS[r.instance]
            return (
              <li
                key={r.raidId}
                className={clsx(
                  'grid grid-cols-[4.5rem_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[6.5rem_minmax(0,1fr)_auto_1.5rem]',
                  r.raidStatus === 'cancelled' && 'opacity-60',
                )}
              >
                <time dateTime={r.startsAt} className="tabular text-xs text-ink-muted sm:text-sm">
                  {formatShortDate(r.startsAt)}
                  <span className="block text-ink-faint">{formatTime(r.startsAt)}</span>
                </time>
                <div className="min-w-0">
                  <Link
                    href={`/raids/${r.raidId}`}
                    onClick={onNavigate}
                    className="block truncate font-medium text-ink underline-offset-4 hover:text-gold-strong hover:underline"
                  >
                    {r.title}
                  </Link>
                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-xs text-ink-faint">
                    {raid && <span>{raid.short}</span>}
                    <SpecIcon spec={r.spec} size="xs" />
                    <span>{specLabel(r.spec)}</span>
                    {r.raidStatus !== 'done' && (
                      <Badge tone={r.raidStatus === 'cancelled' ? 'bad' : 'info'}>{RAID_STATUS_LABELS[r.raidStatus]}</Badge>
                    )}
                  </span>
                </div>
                <StatusBadge status={r.signupStatus} className="justify-self-end" />
                <span className="col-start-3 justify-self-end text-base sm:col-start-auto sm:justify-self-center">
                  <AttendedMark entry={r} />
                </span>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
