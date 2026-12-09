// /butin: who won what. A table per player (sortable) and the latest awards with a search,
// filtered by instance, period and kinds of award (kept in the URL).

import { useId, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'wouter'
import { useLootOverview } from '../api.ts'
import { RAIDS } from '../../shared/game/raids.ts'
import { LOOT_KINDS, LOOT_KIND_LABELS, LOOT_KIND_SHORT, type LootKind, type LootOverview } from '../../shared/loot.ts'
import { Button, Card, EmptyState, ErrorBox, Input, Loading, PageHeader, Segmented, Select, clsx } from '../components/ui.tsx'
import { formatShortDate, pluralize } from '../lib/format.ts'
import { KindBadge, LootItem, Winner } from '../features/loot/LootBits.tsx'
import {
  DEFAULT_KINDS,
  LOOT_PERIODS,
  PERIOD_LABELS,
  defaultDir,
  isLootPeriod,
  isSortKey,
  lootFeed,
  lootInstances,
  parseKinds,
  playerRows,
  raidInScope,
  sortRows,
  type LootFilters,
  type LootPlayerRow,
  type LootSortKey,
  type SortDir,
} from '../features/loot/stats.ts'
import { RefreshError } from '../features/raid/RaidBits.tsx'

const FEED_PAGE = 30

export default function LootPage() {
  const overview = useLootOverview()
  return (
    <>
      <PageHeader title="Butin" subtitle="Qui a gagné quoi en raid, d’après les imports de l’add-on et les ajouts des officiers." />
      {overview.data && overview.isError && (
        <RefreshError error={overview.error} onRetry={() => void overview.refetch()} className="mb-4" />
      )}
      {!overview.data ? (
        overview.isError ? (
          <ErrorBox error={overview.error} />
        ) : (
          <Loading label="Chargement du butin…" />
        )
      ) : overview.data.awards.length === 0 ? (
        <EmptyState title="Pas encore de butin">
          Les objets apparaîtront ici dès qu’un officier aura importé le butin d’un raid (onglet Butin du raid, avec le code de{' '}
          <code className="text-ink">/butin export</code> en jeu).
        </EmptyState>
      ) : (
        <LootStats overview={overview.data} />
      )}
    </>
  )
}

function useFilters() {
  const [params, setParams] = useSearchParams()
  const instance = params.get('instance') || null
  const period = params.get('periode')
  const types = params.get('types')
  const filters = useMemo<LootFilters>(
    () => ({ instance, period: isLootPeriod(period) ? period : 'all', kinds: parseKinds(types) }),
    [instance, period, types],
  )
  const sortParam = params.get('tri')
  const sort: LootSortKey = isSortKey(sortParam) ? sortParam : 'total'
  const dir: SortDir = params.get('ordre') === 'asc' ? 'asc' : params.get('ordre') === 'desc' ? 'desc' : defaultDir(sort)
  const set = (changes: Record<string, string | null>) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        for (const [k, v] of Object.entries(changes)) {
          if (v == null || v === '') next.delete(k)
          else next.set(k, v)
        }
        return next
      },
      { replace: true },
    )
  return { filters, sort, dir, set }
}

function LootStats({ overview }: { overview: LootOverview }) {
  const { filters, sort, dir, set } = useFilters()
  // One "now" per load: the period does not shift while the page is open.
  const now = useMemo(() => Date.now(), [overview])
  const instances = useMemo(() => lootInstances(overview), [overview])
  const rows = useMemo(() => sortRows(playerRows(overview, filters, now), sort, dir), [overview, filters, now, sort, dir])
  const raidCount = overview.raids.filter((r) => raidInScope(r, filters, now)).length
  const counted = rows.reduce((n, r) => n + r.total, 0)

  const toggleKind = (kind: LootKind) => {
    const next = filters.kinds.includes(kind) ? filters.kinds.filter((k) => k !== kind) : [...filters.kinds, kind]
    const ordered = LOOT_KINDS.filter((k) => next.includes(k))
    const isDefault = ordered.length === DEFAULT_KINDS.length && ordered.every((k) => DEFAULT_KINDS.includes(k))
    // Unticking the last kind brings the defaults back (counting nothing says nothing).
    set({ types: isDefault || ordered.length === 0 ? null : ordered.join(',') })
  }
  const onSort = (key: LootSortKey) => {
    const nextDir = key === sort ? (dir === 'asc' ? 'desc' : 'asc') : defaultDir(key)
    set({ tri: key === 'total' ? null : key, ordre: nextDir === defaultDir(key) ? null : nextDir })
  }

  return (
    <div className="flex flex-col gap-6">
      <Filters filters={filters} instances={instances} onChange={set} onToggleKind={toggleKind} />
      <Card
        title="Par joueur"
        subtitle={`${pluralize(counted, 'objet compté', 'objets comptés')} · ${pluralize(raidCount, 'raid', 'raids')} · ${pluralize(rows.length, 'joueur', 'joueurs')}`}
        bodyClassName="p-0 sm:p-0"
      >
        {rows.length === 0 ? (
          <p className="px-4 py-8 text-center text-sm text-ink-muted">Rien pour ces filtres.</p>
        ) : (
          <PlayerTable rows={rows} sort={sort} dir={dir} onSort={onSort} />
        )}
      </Card>
      <Feed overview={overview} filters={filters} now={now} />
    </div>
  )
}

function Filters({
  filters,
  instances,
  onChange,
  onToggleKind,
}: {
  filters: LootFilters
  instances: string[]
  onChange: (changes: Record<string, string | null>) => void
  onToggleKind: (kind: LootKind) => void
}) {
  const instanceId = useId()
  return (
    <div className="flex flex-wrap items-end gap-x-6 gap-y-3">
      {instances.length > 1 && (
        <div className="flex flex-col gap-1.5">
          <label htmlFor={instanceId} className="text-sm font-medium text-ink">
            Instance
          </label>
          {/* The kit's Select is full width: the wrapper bounds it. */}
          <div className="w-52 max-w-[80vw]">
            <Select id={instanceId} value={filters.instance ?? ''} onChange={(e) => onChange({ instance: e.target.value || null })} className="h-9">
              <option value="">Toutes</option>
              {instances.map((key) => (
                <option key={key} value={key}>
                  {RAIDS[key]?.nameFr ?? key}
                </option>
              ))}
            </Select>
          </div>
        </div>
      )}
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-ink">Période</span>
        <Segmented
          ariaLabel="Période"
          options={LOOT_PERIODS.map((p) => ({ key: p, label: PERIOD_LABELS[p] }))}
          value={filters.period}
          onChange={(p) => onChange({ periode: p === 'all' ? null : p })}
          className="[&>button]:py-1.5"
        />
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-ink">Compter</legend>
        <div className="flex flex-wrap gap-1.5">
          {LOOT_KINDS.map((k) => {
            const on = filters.kinds.includes(k)
            return (
              <button
                key={k}
                type="button"
                aria-pressed={on}
                title={LOOT_KIND_LABELS[k]}
                onClick={() => onToggleKind(k)}
                className={clsx(
                  'rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors',
                  on ? 'border-gold bg-gold/15 text-gold-strong' : 'border-line-strong bg-surface-2 text-ink-muted hover:text-ink',
                )}
              >
                {LOOT_KIND_SHORT[k]}
              </button>
            )
          })}
        </div>
      </fieldset>
    </div>
  )
}

const COLUMNS: { key: LootSortKey; label: string; title?: string; className?: string }[] = [
  { key: 'total', label: 'Total' },
  { key: 'sr', label: 'SR', title: LOOT_KIND_LABELS.sr },
  { key: 'ms', label: 'MS', title: LOOT_KIND_LABELS.ms },
  { key: 'os', label: 'OS', title: LOOT_KIND_LABELS.os },
  { key: 'other', label: 'Autres', title: 'Attribués et désenchantés (quand ils sont comptés)' },
  { key: 'raids', label: 'Raids', title: 'Raids où il était présent (présence notée ou objet gagné)' },
  { key: 'perRaid', label: 'Par raid', title: 'Objets comptés par raid présent' },
]

function PlayerTable({
  rows,
  sort,
  dir,
  onSort,
}: {
  rows: LootPlayerRow[]
  sort: LootSortKey
  dir: SortDir
  onSort: (key: LootSortKey) => void
}) {
  const header = (key: LootSortKey, label: string, title?: string, className?: string) => {
    const active = key === sort
    return (
      <th
        key={key}
        scope="col"
        aria-sort={active ? (dir === 'asc' ? 'ascending' : 'descending') : undefined}
        className={clsx('px-2 py-2 font-medium whitespace-nowrap', className)}
      >
        <button
          type="button"
          onClick={() => onSort(key)}
          title={title}
          className={clsx('inline-flex items-center gap-1 rounded hover:text-ink', active ? 'text-gold-strong' : 'text-ink-muted')}
        >
          {label}
          <span aria-hidden="true" className="w-2 text-[0.6rem]">
            {active ? (dir === 'asc' ? '▲' : '▼') : ''}
          </span>
        </button>
      </th>
    )
  }
  return (
    // The table scrolls sideways inside the card on phones; the names stay in view.
    <div className="scrollbar-thin overflow-x-auto">
      <table className="w-full min-w-[46rem] text-sm">
        <thead className="border-b border-line text-left text-xs">
          <tr>
            {header('name', 'Joueur', undefined, 'sticky left-0 z-10 bg-surface pl-4 sm:pl-5')}
            {COLUMNS.map((c) => header(c.key, c.label, c.title, 'text-right [&>button]:flex-row-reverse'))}
            {header('last', 'Dernier objet', undefined, 'pr-4 sm:pr-5')}
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((r) => (
            <tr key={r.key} className="hover:bg-surface-2/60">
              <th scope="row" className="sticky left-0 z-10 max-w-48 bg-surface py-2 pr-2 pl-4 text-left font-normal sm:pl-5">
                <Winner award={{ character: r.character, playerName: r.name, playerClass: r.playerClass }} className="max-w-full" />
              </th>
              <td className="tabular px-2 py-2 text-right font-semibold text-ink">{r.total}</td>
              <td className="tabular px-2 py-2 text-right">{r.sr || <Dash />}</td>
              <td className="tabular px-2 py-2 text-right">{r.ms || <Dash />}</td>
              <td className="tabular px-2 py-2 text-right">{r.os || <Dash />}</td>
              <td className="tabular px-2 py-2 text-right">{r.other || <Dash />}</td>
              <td className="tabular px-2 py-2 text-right">{r.raids || <Dash />}</td>
              <td className="tabular px-2 py-2 text-right">{r.perRaid == null ? <Dash /> : r.perRaid.toLocaleString('fr-FR', { maximumFractionDigits: 2 })}</td>
              <td className="max-w-64 py-2 pr-4 pl-2 sm:pr-5">
                {r.last ? (
                  <span className="flex min-w-0 items-center gap-2">
                    <LootItem item={r.last} size="xs" className="min-w-0" />
                    <span className="tabular shrink-0 text-xs text-ink-faint">{formatShortDate(r.last.raid.startsAt)}</span>
                  </span>
                ) : (
                  <Dash />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function Dash() {
  return <span className="text-ink-faint">–</span>
}

function Feed({ overview, filters, now }: { overview: LootOverview; filters: LootFilters; now: number }) {
  const searchId = useId()
  const [query, setQuery] = useState('')
  const [shown, setShown] = useState(FEED_PAGE)
  const awards = useMemo(() => lootFeed(overview, filters, query, now), [overview, filters, query, now])
  return (
    <Card title="Derniers objets" subtitle={pluralize(awards.length, 'objet', 'objets')} bodyClassName="flex flex-col gap-3 p-0 sm:p-0">
      <div className="px-4 pt-4 sm:px-5">
        <label htmlFor={searchId} className="mb-1.5 block text-sm font-medium text-ink">
          Qui a eu… ?
        </label>
        <Input
          id={searchId}
          type="search"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value)
            setShown(FEED_PAGE)
          }}
          placeholder="Nom d’objet, numéro ou joueur"
          className="sm:max-w-sm"
        />
      </div>
      {awards.length === 0 ? (
        <p className="px-4 pb-6 text-center text-sm text-ink-muted">{query.trim() ? 'Personne n’a eu cet objet.' : 'Rien pour ces filtres.'}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line border-t border-line">
          {awards.slice(0, shown).map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 sm:px-5">
              <div className="flex min-w-0 flex-1 basis-56 flex-col gap-0.5">
                <LootItem item={a} size="sm" />
                <span className="flex flex-wrap items-center gap-x-2 pl-7 text-sm">
                  <Winner award={a} />
                  <Link
                    href={`/raids/${a.raid.id}/butin`}
                    className="truncate text-xs text-ink-faint underline-offset-4 hover:text-gold-strong hover:underline"
                  >
                    {a.raid.title} · {formatShortDate(a.raid.startsAt)}
                  </Link>
                </span>
              </div>
              <KindBadge kind={a.kind} short />
            </li>
          ))}
        </ul>
      )}
      {awards.length > shown && (
        <div className="px-4 pb-4 text-center sm:px-5">
          <Button size="sm" onClick={() => setShown((n) => n + FEED_PAGE)}>
            Voir plus ({awards.length - shown})
          </Button>
        </div>
      )}
    </Card>
  )
}
