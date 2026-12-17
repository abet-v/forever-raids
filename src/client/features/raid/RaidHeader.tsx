// Header of the raid page: instance icon, title, date and time, leader, status, notes, and
// the officer actions.

import { useIsOfficer } from '../../api.ts'
import { WowIcon } from '../../components/wow.tsx'
import { formatLongDate, formatRelative, formatTime } from '../../lib/format.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import type { RaidDetail } from '../../../shared/types.ts'
import { RaidActions } from './RaidActions.tsx'
import { LockedBadge, RaidStatusBadge } from './RaidBits.tsx'
import { raidEnd, raidPhase } from './schedule.ts'

export function RaidHeader({ raid }: { raid: RaidDetail }) {
  const officer = useIsOfficer()
  const info = RAIDS[raid.instance]
  const end = raidEnd(raid)
  // How to get there and what to bring only matters before the raid; the Strat tab keeps it.
  const phase = raidPhase(raid)
  const notes = phase === 'planned' || phase === 'live' ? (info?.notes ?? []) : []

  return (
    <section aria-labelledby="raid-title" className="rounded-card border border-line bg-surface/90 shadow-lg shadow-black/20">
      <div className="flex gap-3 p-4 sm:gap-4 sm:p-5">
        <WowIcon name={info?.icon} size="xl" className="size-10 sm:size-14" />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <h1 id="raid-title" className="font-display text-xl font-semibold tracking-wide break-words text-ink sm:text-3xl">
              {raid.title}
            </h1>
            <RaidStatusBadge raid={raid} />
            {raid.signupsLocked && raid.status === 'planned' && <LockedBadge />}
          </div>
          <p className="mt-1 text-sm text-ink-muted sm:text-base">
            {info?.nameFr ?? raid.instance} · {raid.size} joueurs
          </p>
          <p className="mt-2 text-sm text-ink">
            <time dateTime={raid.startsAt}>
              {formatLongDate(raid.startsAt)} · {formatTime(raid.startsAt)}
              {end && ` – ${formatTime(end)}`}
            </time>
            <span className="whitespace-nowrap text-ink-faint"> ({formatRelative(raid.startsAt)})</span>
          </p>
          {raid.leader && (
            <p className="mt-1 text-sm text-ink-muted">
              Raid lead : <span className="text-ink">{raid.leader}</span>
            </p>
          )}
        </div>
      </div>

      {(raid.description || notes.length > 0) && (
        <div className="flex flex-col gap-3 border-t border-line px-4 py-3 text-sm sm:px-5">
          {raid.description && <p className="leading-relaxed break-words whitespace-pre-line text-ink">{raid.description}</p>}
          {notes.length > 0 && (
            // Folded on phones, where it would push the tabs below the fold.
            <details className="group" open={wideScreen()}>
              <summary className="-mx-1 flex w-fit cursor-pointer list-none items-center gap-1.5 rounded px-1 text-xs font-semibold tracking-wider text-ink-faint uppercase select-none hover:text-ink-muted [&::-webkit-details-marker]:hidden">
                <svg viewBox="0 0 12 12" aria-hidden="true" className="size-3 transition-transform group-open:rotate-90">
                  <path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                À savoir
                <span className="font-normal tracking-normal normal-case group-open:hidden">({notes.length})</span>
              </summary>
              <ul className="mt-1 flex flex-col gap-1 text-ink-muted">
                {notes.map((note) => (
                  <li key={note} className="flex gap-2">
                    <span aria-hidden="true" className="mt-[0.55rem] size-1 shrink-0 rounded-full bg-gold/70" />
                    {note}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {officer && <RaidActions raid={raid} />}
    </section>
  )
}

/** Notes start open from a tablet up. */
function wideScreen(): boolean {
  return typeof window !== 'undefined' && window.matchMedia?.('(min-width: 640px)').matches === true
}
