// /roster: every active character with spec, role, item level, gear age, attendance and
// Discord link. Search, class and role filters, sorting, and "Ajouter un personnage".

import { useId, useMemo, useState } from 'react'
import { Link } from 'wouter'
import { CLASS_LIST } from '../../shared/game/classes.ts'
import { ROLE_LABELS, ROLE_LABELS_PLURAL } from '../../shared/labels.ts'
import { ROLES, type ClassKey, type Role } from '../../shared/types.ts'
import { useCharacters, useIsOfficer } from '../api.ts'
import { Button, EmptyState, ErrorBox, Input, Loading, PageHeader, Select } from '../components/ui.tsx'
import { RoleIcon } from '../components/wow.tsx'
import { AddCharacterModal } from '../features/character/AddCharacterModal.tsx'
import { RefreshFailed } from '../features/character/bits.tsx'
import {
  defaultSortDir,
  EMPTY_FILTERS,
  filterRoster,
  hasFilters,
  roleSummary,
  sortRoster,
  type RosterFilters,
  type RosterSortKey,
} from '../features/character/roster.ts'
import { RosterCards, RosterTable, type SortState } from '../features/character/RosterList.tsx'

const SORT_LABELS: Record<RosterSortKey, string> = {
  name: 'Tri : nom',
  ilvl: 'Tri : ilvl',
  attendance: 'Tri : présence',
}

function RoleBreakdown({ counts }: { counts: Record<Role, number> }) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      {ROLES.map((r) => (
        <span key={r} className="inline-flex items-center gap-1">
          <span aria-hidden="true" className="inline-flex">
            <RoleIcon role={r} className="size-3.5" />
          </span>
          <span className="tabular text-ink">{counts[r]}</span> {ROLE_LABELS_PLURAL[r].toLocaleLowerCase('fr-FR')}
        </span>
      ))}
    </span>
  )
}

export default function RosterPage() {
  const id = useId()
  const characters = useCharacters()
  const officer = useIsOfficer()
  const [filters, setFilters] = useState<RosterFilters>(EMPTY_FILTERS)
  const [sort, setSort] = useState<SortState>({ key: 'name', dir: 'asc' })
  const [addOpen, setAddOpen] = useState(false)

  const all = characters.data
  const rows = useMemo(() => sortRoster(filterRoster(all ?? [], filters), sort.key, sort.dir), [all, filters, sort])
  const roles = useMemo(() => roleSummary(all ?? []), [all])

  const toggleSort = (key: RosterSortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: defaultSortDir(key) }))
  const setFilter = <K extends keyof RosterFilters>(key: K, value: RosterFilters[K]) => setFilters((f) => ({ ...f, [key]: value }))

  const filtered = hasFilters(filters)

  return (
    <>
      <PageHeader
        title="Roster"
        subtitle={
          all && all.length > 0 ? (
            <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
              <span>
                <span className="tabular text-ink">{all.length}</span> perso{all.length > 1 ? 's' : ''} actif{all.length > 1 ? 's' : ''}
              </span>
              <span aria-hidden="true" className="hidden sm:inline">
                ·
              </span>
              <RoleBreakdown counts={roles} />
            </span>
          ) : (
            'Les persos de la guilde, leur stuff et leur présence.'
          )
        }
        actions={
          <>
            {officer && (
              <Link href="/reglages#archives" className="text-sm text-ink-muted underline-offset-4 hover:text-gold-strong hover:underline">
                Persos archivés
              </Link>
            )}
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              Ajouter un personnage
            </Button>
          </>
        }
      />

      <search role="search" className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
        <label htmlFor={`${id}-q`} className="sr-only">
          Rechercher un perso
        </label>
        <Input
          id={`${id}-q`}
          type="search"
          value={filters.q}
          onChange={(e) => setFilter('q', e.target.value)}
          placeholder="Prénom, nom ou pseudo Discord"
          autoComplete="off"
          spellCheck={false}
          className="col-span-2 sm:w-auto sm:min-w-56 sm:flex-1"
        />
        <label htmlFor={`${id}-class`} className="sr-only">
          Classe
        </label>
        <Select
          id={`${id}-class`}
          value={filters.cls}
          onChange={(e) => setFilter('cls', e.target.value as ClassKey | 'all')}
          className="col-span-2 sm:w-48"
        >
          <option value="all">Toutes classes</option>
          {CLASS_LIST.map((c) => (
            <option key={c.key} value={c.key}>
              {c.nameFr}
            </option>
          ))}
        </Select>
        <label htmlFor={`${id}-role`} className="sr-only">
          Rôle
        </label>
        <Select
          id={`${id}-role`}
          value={filters.role}
          onChange={(e) => setFilter('role', e.target.value as Role | 'all')}
          className="sm:w-40"
        >
          <option value="all">Tous rôles</option>
          {ROLES.map((r) => (
            <option key={r} value={r}>
              {ROLE_LABELS[r]}
            </option>
          ))}
        </Select>
        <label htmlFor={`${id}-sort`} className="sr-only">
          Trier par
        </label>
        <Select
          id={`${id}-sort`}
          value={sort.key}
          onChange={(e) => {
            const key = e.target.value as RosterSortKey
            setSort({ key, dir: defaultSortDir(key) })
          }}
          className="sm:w-44 lg:hidden"
        >
          {(Object.keys(SORT_LABELS) as RosterSortKey[]).map((k) => (
            <option key={k} value={k}>
              {SORT_LABELS[k]}
            </option>
          ))}
        </Select>
        {filtered && (
          <Button variant="ghost" size="sm" className="col-span-2 justify-self-start" onClick={() => setFilters(EMPTY_FILTERS)}>
            Effacer les filtres
          </Button>
        )}
      </search>

      {all && (
        <RefreshFailed error={characters.error} onRetry={() => void characters.refetch()} retrying={characters.isFetching} className="mb-3" />
      )}
      {characters.isPending ? (
        <Loading label="Chargement du roster…" />
      ) : !all ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorBox error={characters.error ?? new Error('Roster indisponible')} />
          <Button size="sm" onClick={() => void characters.refetch()} loading={characters.isFetching}>
            Réessayer
          </Button>
        </div>
      ) : all.length === 0 ? (
        <EmptyState
          title="Le roster est vide"
          action={
            <Button variant="primary" onClick={() => setAddOpen(true)}>
              Ajouter un personnage
            </Button>
          }
        >
          Ajoute les persos de la guilde, ou laisse chacun s’inscrire à un raid : son perso est créé au passage.
        </EmptyState>
      ) : rows.length === 0 ? (
        <EmptyState
          title="Aucun perso ne correspond"
          action={
            <Button onClick={() => setFilters(EMPTY_FILTERS)} size="sm">
              Effacer les filtres
            </Button>
          }
        >
          Essaie une autre recherche, ou une autre classe.
        </EmptyState>
      ) : (
        <>
          {filtered && (
            <p className="mb-2 text-sm text-ink-muted" role="status">
              {rows.length} sur {all.length}
            </p>
          )}
          <RosterTable rows={rows} sort={sort} onSort={toggleSort} className="hidden lg:block" />
          <RosterCards rows={rows} className="lg:hidden" />
        </>
      )}

      <AddCharacterModal open={addOpen} onClose={() => setAddOpen(false)} />
    </>
  )
}
