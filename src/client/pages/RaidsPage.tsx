// Home page: the coming raids with the visitor's own answer, a note while the Forever raids
// are not out yet, and the last few past raids.

import { useMemo, useState } from 'react'
import { Link, useLocation } from 'wouter'
import { useCharacter, useIsOfficer, useRaids } from '../api.ts'
import { Button, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui.tsx'
import { WowIcon } from '../components/wow.tsx'
import { useMe } from '../lib/identity.ts'
import type { SignupStatus } from '../../shared/types.ts'
import { PlusIcon } from '../features/raid/icons.tsx'
import { RefreshError } from '../features/raid/RaidBits.tsx'
import { PastRaidRow, UpcomingRaidCard } from '../features/raid/RaidCards.tsx'
import { RaidForm } from '../features/raid/RaidForm.tsx'
import {
  formatDaysUntil,
  formatOpeningDate,
  raidNamesWithSize,
  upcomingOpenings,
  type Opening,
} from '../features/raid/schedule.ts'

export default function RaidsPage() {
  const officer = useIsOfficer()
  const upcoming = useRaids('upcoming')
  // One request for the visitor's answers to every raid (no per-raid fetch).
  const me = useCharacter(useMe())
  const [creating, setCreating] = useState(false)
  const [, navigate] = useLocation()
  const openings = useMemo(() => upcomingOpenings(new Date()), [])
  const myStatus = useMemo(
    () => new Map<number, SignupStatus>((me.data?.raids ?? []).map((r) => [r.raidId, r.signupStatus])),
    [me.data],
  )

  const openForm = () => setCreating(true)

  return (
    <>
      <PageHeader
        title="Raids"
        subtitle="Inscris-toi aux prochaines sorties de la guilde."
        actions={
          officer && (
            <Button variant="primary" icon={<PlusIcon />} onClick={openForm}>
              Créer un raid
            </Button>
          )
        }
      />

      {openings.map((o) => (
        <OpeningNote key={o.date} opening={o} />
      ))}

      <section aria-labelledby="upcoming-title">
        <h2 id="upcoming-title" className="mb-3 font-display text-lg font-semibold tracking-wide text-gold">
          Prochains raids
        </h2>
        {/* A failed background refresh keeps the list on screen, flagged as possibly stale. */}
        {upcoming.data && upcoming.isError && (
          <RefreshError error={upcoming.error} onRetry={() => void upcoming.refetch()} className="mb-3" />
        )}
        {!upcoming.data ? (
          upcoming.isError ? (
            <ErrorBox error={upcoming.error} />
          ) : (
            <Loading label="Chargement des raids…" />
          )
        ) : upcoming.data.length === 0 ? (
          <EmptyState
            title="Aucun raid prévu"
            action={
              officer && (
                <Button variant="primary" icon={<PlusIcon />} onClick={openForm}>
                  Créer le premier raid
                </Button>
              )
            }
          >
            {officer
              ? 'La guilde pourra s’inscrire ici et sur Discord dès que tu l’auras créé.'
              : 'Les officiers n’ont encore rien calé. Repasse bientôt, ou guette l’annonce sur Discord.'}
          </EmptyState>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {upcoming.data.map((raid) => (
              <UpcomingRaidCard key={raid.id} raid={raid} myStatus={myStatus.get(raid.id) ?? null} />
            ))}
          </div>
        )}
      </section>

      <RecentRaids />

      {officer && <RaidForm open={creating} onClose={() => setCreating(false)} onSaved={(raid) => navigate(`/raids/${raid.id}`)} />}
    </>
  )
}

function OpeningNote({ opening }: { opening: Opening }) {
  return (
    <aside className="mb-6 flex flex-col gap-3 rounded-card border border-gold/30 bg-gold/5 px-4 py-3 sm:flex-row sm:items-center">
      <div className="flex shrink-0 -space-x-1.5">
        {opening.raids.map((r) => (
          <WowIcon key={r.key} name={r.icon} size="md" className="ring-2 ring-bg" />
        ))}
      </div>
      <p className="text-sm text-ink">
        Les raids de Forever ouvrent le{' '}
        <strong className="font-semibold text-gold-strong">{formatOpeningDate(opening.date)}</strong>{' '}
        <span className="text-ink-muted">({formatDaysUntil(opening.date)})</span> : {raidNamesWithSize(opening.raids)}.
      </p>
    </aside>
  )
}

function RecentRaids() {
  const past = useRaids('past')
  const recent = past.data?.slice(0, 3) ?? []
  // Nothing to show before the first raid; the history stays one click away in the menu.
  // A failed background refresh keeps the rows it has (the list above flags the failure).
  if (past.data ? recent.length === 0 : !past.isError) return null
  return (
    <section aria-labelledby="recent-title" className="mt-10">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id="recent-title" className="font-display text-lg font-semibold tracking-wide text-gold">
          Derniers raids
        </h2>
        <Link href="/historique" className="rounded text-sm text-gold hover:underline">
          Tout l’historique
        </Link>
      </div>
      {!past.data ? (
        <ErrorBox error={past.error} />
      ) : (
        <ul className="rounded-card border border-line bg-surface/60 p-1.5">
          {recent.map((raid) => (
            <PastRaidRow key={raid.id} raid={raid} />
          ))}
        </ul>
      )}
    </section>
  )
}
