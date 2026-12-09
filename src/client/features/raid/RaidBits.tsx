// Small pieces shared by the raid list, the raid page and the history: raid status badge,
// fill bar, role tally, refresh failure notice.

import { Badge, clsx } from '../../components/ui.tsx'
import { RoleIcon } from '../../components/wow.tsx'
import { RAID_STATUS_LABELS, ROLE_LABELS_PLURAL } from '../../../shared/labels.ts'
import { ROLES, type Raid, type RoleCounts, type SignupStatus } from '../../../shared/types.ts'
import { LockIcon } from './icons.tsx'
import { raidPhase } from './schedule.ts'

export function RaidStatusBadge({
  raid,
  className,
}: {
  raid: Pick<Raid, 'status' | 'startsAt' | 'durationMinutes'>
  className?: string
}) {
  switch (raidPhase(raid)) {
    case 'cancelled':
      return (
        <Badge tone="bad" className={className}>
          {RAID_STATUS_LABELS.cancelled}
        </Badge>
      )
    case 'done':
      return (
        <Badge tone="ok" className={className}>
          {RAID_STATUS_LABELS.done}
        </Badge>
      )
    case 'live':
      return (
        <Badge tone="gold" className={className}>
          En cours
        </Badge>
      )
    case 'unclosed':
      return (
        <Badge tone="warn" className={className} title="Le raid est passé : un officier doit le clôturer dans l’onglet Bilan.">
          À clôturer
        </Badge>
      )
    case 'planned':
      return (
        <Badge tone="info" className={className}>
          {RAID_STATUS_LABELS.planned}
        </Badge>
      )
  }
}

export function LockedBadge({ className }: { className?: string }) {
  return (
    <Badge tone="neutral" className={className} title="Seuls les officiers peuvent encore modifier les inscriptions.">
      <LockIcon className="size-3" />
      Inscriptions fermées
    </Badge>
  )
}

/** "14 / 20" with a thin bar; turns amber when the raid is over capacity. */
export function FillBar({ present, size, className }: { present: number; size: number; className?: string }) {
  const over = present > size
  const pct = size > 0 ? Math.min(100, Math.round((present / size) * 100)) : 0
  return (
    <div className={clsx('flex items-center gap-3', className)}>
      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
        <div className={clsx('h-full rounded-full', over ? 'bg-warn' : 'bg-gold')} style={{ width: `${pct}%` }} />
      </div>
      <span className={clsx('text-sm whitespace-nowrap tabular', over ? 'text-warn' : 'text-ink')}>
        <span className="font-semibold">{present}</span>
        <span className="text-ink-muted"> / {size}</span>
        <span className="sr-only"> présents</span>
      </span>
    </div>
  )
}

/** Role icons with the number of present players in each role. */
export function RoleTally({ counts, className }: { counts: RoleCounts; className?: string }) {
  return (
    <ul className={clsx('flex flex-wrap items-center gap-x-3 gap-y-1 text-sm', className)} aria-label="Présents par rôle">
      {ROLES.map((role) => (
        <li key={role} className="inline-flex items-center gap-1" title={ROLE_LABELS_PLURAL[role]}>
          <RoleIcon role={role} />
          <span className={clsx('tabular', counts[role] === 0 ? 'text-ink-faint' : 'text-ink')}>{counts[role]}</span>
        </li>
      ))}
    </ul>
  )
}

const DOT_CLASS: Record<SignupStatus, string> = {
  confirmed: 'bg-ok',
  late: 'bg-warn',
  tentative: 'bg-info',
  bench: 'bg-bench',
  absent: 'bg-bad',
}

/** Coloured dot of a sign-up status, decorative. */
export function StatusDot({ status, className }: { status: SignupStatus; className?: string }) {
  return <span aria-hidden="true" className={clsx('inline-block size-2 shrink-0 rounded-full', DOT_CLASS[status], className)} />
}

/**
 * A background refresh failed (server restarting, phone offline): the page keeps what it
 * already shows, and says it may be out of date.
 */
export function RefreshError({ error, onRetry, className }: { error: unknown; onRetry: () => void; className?: string }) {
  if (!error) return null
  const message = error instanceof Error ? error.message : String(error)
  return (
    <div
      role="status"
      className={clsx(
        'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn',
        className,
      )}
    >
      <span className="min-w-0">Mise à jour impossible ({message}) : l’affichage peut dater.</span>
      <button type="button" onClick={onRetry} className="rounded font-medium underline underline-offset-4 hover:text-gold-strong">
        Réessayer
      </button>
    </div>
  )
}
