// History: past raids by month with an instance filter (kept in the URL), and everyone's
// attendance.

import { useId, useMemo } from 'react'
import { useSearchParams } from 'wouter'
import { useCharacters, useRaids } from '../api.ts'
import { Card, EmptyState, ErrorBox, Loading, PageHeader, Select, clsx } from '../components/ui.tsx'
import { CharacterName } from '../components/wow.tsx'
import { formatPercent, pluralize } from '../lib/format.ts'
import { RAIDS } from '../../shared/game/raids.ts'
import type { CharacterListItem, RaidSummary } from '../../shared/types.ts'
import {
  attendanceRanking,
  filterByInstance,
  groupByMonth,
  instancesOf,
  rateTone,
  type RateTone,
} from '../features/raid/history.ts'
import { RefreshError } from '../features/raid/RaidBits.tsx'
import { PastRaidRow } from '../features/raid/RaidCards.tsx'

export default function HistoryPage() {
  const raids = useRaids('past')
  const all = raids.data ?? []
  const done = all.filter((r) => r.status === 'done').length
  const cancelled = all.filter((r) => r.status === 'cancelled').length

  return (
    <>
      <PageHeader
        title="Historique"
        subtitle={
          all.length > 0
            ? `${pluralize(done, 'raid terminé', 'raids terminés')}${cancelled > 0 ? `, ${pluralize(cancelled, 'annulé', 'annulés')}` : ''}.`
            : 'Les raids passés, leurs bilans et la présence de chacun.'
        }
      />
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(0,24rem)] lg:items-start">
        <PastRaids raids={raids} />
        <AttendanceCard />
      </div>
    </>
  )
}

function PastRaids({ raids }: { raids: ReturnType<typeof useRaids> }) {
  const filterId = useId()
  const [params, setParams] = useSearchParams()
  const instance = params.get('instance') || null
  const all = useMemo(() => raids.data ?? [], [raids.data])
  const options = useMemo(() => {
    const keys = instancesOf(all)
    return instance && !keys.includes(instance) ? [...keys, instance] : keys
  }, [all, instance])
  const months = useMemo(() => groupByMonth(filterByInstance(all, instance)), [all, instance])

  const setInstance = (value: string) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (value) next.set('instance', value)
        else next.delete('instance')
        return next
      },
      { replace: true },
    )

  return (
    <section aria-labelledby="past-title" className="min-w-0">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 id="past-title" className="font-display text-lg font-semibold tracking-wide text-gold">
          Raids passés
        </h2>
        {options.length > 1 && (
          <div className="flex items-center gap-2">
            <label htmlFor={filterId} className="text-sm text-ink-muted">
              Instance
            </label>
            {/* The kit's Select is full width: the wrapper bounds it. */}
            <div className="w-52 max-w-[60vw]">
              <Select id={filterId} value={instance ?? ''} onChange={(e) => setInstance(e.target.value)} className="h-9">
                <option value="">Toutes</option>
                {options.map((key) => (
                  <option key={key} value={key}>
                    {RAIDS[key]?.nameFr ?? key}
                  </option>
                ))}
              </Select>
            </div>
          </div>
        )}
      </div>

      {/* A failed background refresh keeps the list on screen, flagged as possibly stale. */}
      {raids.data && raids.isError && <RefreshError error={raids.error} onRetry={() => void raids.refetch()} className="mb-3" />}
      {!raids.data ? (
        raids.isError ? (
          <ErrorBox error={raids.error} />
        ) : (
          <Loading label="Chargement de l’historique…" />
        )
      ) : all.length === 0 ? (
        <EmptyState title="Pas encore d’historique">
          Les raids apparaîtront ici une fois passés, avec leur bilan : présents, boss tués et logs.
        </EmptyState>
      ) : months.length === 0 ? (
        <p className="rounded-card border border-dashed border-line-strong px-4 py-8 text-center text-sm text-ink-muted">
          Aucun raid passé pour cette instance.
        </p>
      ) : (
        <div className="flex flex-col gap-6">
          {months.map((month) => (
            <MonthBlock key={month.key} label={month.label} raids={month.items} showInstance={!instance} />
          ))}
        </div>
      )}
    </section>
  )
}

function MonthBlock({ label, raids, showInstance }: { label: string; raids: RaidSummary[]; showInstance: boolean }) {
  const headingId = useId()
  return (
    <section aria-labelledby={headingId}>
      <h3
        id={headingId}
        className="mb-1 flex items-baseline justify-between gap-3 border-b border-line pb-1.5 text-sm font-semibold text-ink"
      >
        {label}
        <span className="text-xs font-normal text-ink-faint">{pluralize(raids.length, 'raid', 'raids')}</span>
      </h3>
      <ul className="flex flex-col">
        {raids.map((raid) => (
          <PastRaidRow key={raid.id} raid={raid} showInstance={showInstance} />
        ))}
      </ul>
    </section>
  )
}

const TONE_BAR: Record<RateTone, string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  bad: 'bg-bad',
  none: 'bg-line-strong',
}

function AttendanceCard() {
  const characters = useCharacters()
  const rows = useMemo(() => attendanceRanking(characters.data ?? []), [characters.data])
  return (
    <Card title="Présence" subtitle="Sur les raids terminés depuis l’arrivée de chacun dans le roster.">
      {!characters.data ? (
        characters.isError ? (
          <ErrorBox error={characters.error} />
        ) : (
          <Loading />
        )
      ) : rows.length === 0 ? (
        <p className="text-sm text-ink-muted">Pas encore de raid clôturé : les taux apparaîtront après le premier bilan.</p>
      ) : (
        <table className="w-full table-fixed text-sm">
          <caption className="sr-only">Présence par personnage, de la plus haute à la plus basse</caption>
          <thead>
            <tr className="text-left text-xs text-ink-faint">
              <th scope="col" className="w-[45%] pb-1.5 font-medium">
                Perso
              </th>
              <th scope="col" className="pb-1.5 font-medium">
                Taux
              </th>
              <th scope="col" className="w-14 pb-1.5 text-right font-medium">
                Raids
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => (
              <AttendanceRow key={c.id} character={c} />
            ))}
          </tbody>
        </table>
      )}
    </Card>
  )
}

function AttendanceRow({ character }: { character: CharacterListItem }) {
  const { rate, attended, eligible } = character.attendance
  return (
    <tr className="border-t border-line/60">
      <td className="py-1.5 pr-2">
        <CharacterName character={character} className="max-w-full" />
      </td>
      <td className="py-1.5">
        <div className="flex items-center gap-2">
          <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
            <div
              className={clsx('h-full rounded-full', TONE_BAR[rateTone(rate)])}
              style={{ width: `${Math.round((rate ?? 0) * 100)}%` }}
            />
          </div>
          <span className="w-10 shrink-0 text-right text-xs text-ink tabular">{formatPercent(rate)}</span>
        </div>
      </td>
      <td className="py-1.5 pl-2 text-right text-xs text-ink-muted tabular">
        <span aria-hidden="true">
          {attended}/{eligible}
        </span>
        <span className="sr-only">
          {attended} sur {eligible}
        </span>
      </td>
    </tr>
  )
}
