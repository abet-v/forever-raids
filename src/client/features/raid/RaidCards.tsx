// Raid entries of the home page and the history: the card of an upcoming raid and the
// compact row of a past one. Both use a stretched link, so the whole entry is clickable while
// the link text stays short for screen readers.

import { Fragment, type ReactNode } from 'react'
import { Link } from 'wouter'
import { StatusBadge, WowIcon } from '../../components/wow.tsx'
import { formatLongDate, formatRelative, formatTime, pluralize } from '../../lib/format.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import type { RaidSummary, SignupStatus } from '../../../shared/types.ts'
import { bossProgress, formatDay, presentOf, attendedOf } from './history.ts'
import { ExternalIcon } from './icons.tsx'
import { FillBar, LockedBadge, RaidStatusBadge, RoleTally } from './RaidBits.tsx'

export function UpcomingRaidCard({ raid, myStatus }: { raid: RaidSummary; myStatus: SignupStatus | null }) {
  const info = RAIDS[raid.instance]
  const present = presentOf(raid.counts)
  const locked = raid.signupsLocked && raid.status === 'planned'
  return (
    <article className="group relative flex min-w-0 flex-col gap-3 rounded-card border border-line bg-surface/90 p-4 shadow-lg shadow-black/20 transition-colors hover:border-gold/45 has-[:focus-visible]:border-gold has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-gold/50">
      <div className="flex items-start gap-3">
        <WowIcon name={info?.icon} size="lg" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-lg leading-snug font-semibold break-words text-ink">
            <Link
              href={`/raids/${raid.id}`}
              className="after:absolute after:inset-0 after:rounded-card group-hover:text-gold-strong focus-visible:outline-none"
            >
              {raid.title}
            </Link>
          </h3>
          <p className="truncate text-sm text-ink-muted">{info?.nameFr ?? raid.instance}</p>
        </div>
        <RaidStatusBadge raid={raid} className="shrink-0" />
      </div>
      <p className="text-sm">
        <time dateTime={raid.startsAt} className="block text-ink">
          {formatLongDate(raid.startsAt)} · {formatTime(raid.startsAt)}
        </time>
        <span className="text-ink-faint">{formatRelative(raid.startsAt)}</span>
      </p>
      <FillBar present={present} size={raid.size} />
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <RoleTally counts={raid.roleCounts} />
        <span className="text-xs text-ink-faint">
          {raid.counts.tentative} peut-être · {raid.counts.bench} en réserve
        </span>
      </div>
      {(myStatus || locked) && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2.5 text-sm text-ink-muted">
          {myStatus ? (
            <span className="inline-flex items-center gap-2">
              Ta réponse : <StatusBadge status={myStatus} />
            </span>
          ) : (
            <span />
          )}
          {locked && <LockedBadge />}
        </div>
      )}
    </article>
  )
}

/** Inline list separated by middle dots, wrapping cleanly on small screens. */
function DotList({ items, className }: { items: ReactNode[]; className?: string }) {
  return (
    <p className={className}>
      {items.map((item, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <span aria-hidden="true" className="text-ink-faint">
              {' · '}
            </span>
          )}
          <span className="whitespace-nowrap">{item}</span>
        </Fragment>
      ))}
    </p>
  )
}

export function PastRaidRow({ raid, showInstance = true }: { raid: RaidSummary; showInstance?: boolean }) {
  const info = RAIDS[raid.instance]
  const { killed, total } = bossProgress(raid)
  const cancelled = raid.status === 'cancelled'
  // A done raid opens on its recap (the raid's default tab).
  const href = `/raids/${raid.id}`
  const facts: ReactNode[] = [<time dateTime={raid.startsAt}>{formatDay(raid.startsAt)}</time>]
  if (showInstance) facts.push(info?.nameFr ?? raid.instance)
  // A cancelled raid has no attendance nor kills worth showing.
  if (!cancelled) facts.push(pluralize(attendedOf(raid), 'présent', 'présents'))
  if (!cancelled && total > 0) facts.push(`${killed}/${total} boss`)
  if (raid.recapAt) facts.push(<span className="font-medium text-gold">Récap</span>)
  if (raid.logUrl)
    facts.push(
      <a
        href={raid.logUrl}
        target="_blank"
        rel="noreferrer"
        className="relative z-10 inline-flex items-center gap-1 rounded text-gold hover:underline"
      >
        Logs
        <ExternalIcon className="size-3" />
      </a>,
    )
  return (
    <li className="relative flex items-start gap-3 rounded-lg px-2 py-2 transition-colors hover:bg-surface-2">
      <WowIcon name={info?.icon} size="md" className="mt-0.5" />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={href}
            className="block min-w-0 truncate rounded font-medium text-ink after:absolute after:inset-0 after:rounded-lg"
          >
            {raid.title}
          </Link>
          <RaidStatusBadge raid={raid} className="shrink-0" />
        </div>
        <DotList items={facts} className="mt-0.5 text-xs text-ink-muted tabular" />
      </div>
    </li>
  )
}
