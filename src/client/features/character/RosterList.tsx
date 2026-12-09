// Roster as a sortable table (desktop) and as cards (phones and tablets).

import type { ReactNode } from 'react'
import { roleOf, SPECS } from '../../../shared/game/specs.ts'
import { ROLE_LABELS } from '../../../shared/labels.ts'
import type { CharacterListItem } from '../../../shared/types.ts'
import { clsx } from '../../components/ui.tsx'
import { CharacterName, ClassIcon, RoleIcon, SpecIcon, specLabel } from '../../components/wow.tsx'
import { AttendanceMeter, DiscordGlyph, DiscordMarker, FreshnessTag } from './bits.tsx'
import { formatIlvl } from './gear.ts'
import type { RosterSortKey, SortDir } from './roster.ts'

export interface SortState {
  key: RosterSortKey
  dir: SortDir
}

function SpecCell({ c }: { c: CharacterListItem }) {
  const off = c.offspec ? SPECS[c.offspec] : null
  return (
    <span className="inline-flex min-w-0 items-center gap-1.5">
      <SpecIcon spec={c.spec} size="sm" />
      <span className="truncate">{specLabel(c.spec)}</span>
      {off && (
        <span className="ml-1 inline-flex items-center gap-1 text-ink-faint" title={`Offspec : ${off.nameFr}`}>
          <span aria-hidden="true">/</span>
          <span className="sr-only">offspec</span>
          <SpecIcon spec={off.key} size="xs" className="opacity-80" />
        </span>
      )}
    </span>
  )
}

function RoleCell({ c }: { c: CharacterListItem }) {
  const role = roleOf(c.spec)
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden="true" className="inline-flex">
        <RoleIcon role={role} />
      </span>
      {ROLE_LABELS[role]}
    </span>
  )
}

function SortArrow({ active, dir }: { active: boolean; dir: SortDir }) {
  return (
    <svg viewBox="0 0 12 12" aria-hidden="true" className={clsx('size-3', active ? 'text-gold' : 'text-ink-faint/60')}>
      {active && dir === 'asc' ? <path d="M6 3 10 8H2z" fill="currentColor" /> : null}
      {active && dir === 'desc' ? <path d="M6 9 2 4h8z" fill="currentColor" /> : null}
      {!active ? <path d="M6 1.5 9 5H3zM6 10.5 3 7h6z" fill="currentColor" /> : null}
    </svg>
  )
}

function SortHeader({
  sortKey,
  sort,
  onSort,
  children,
  className,
}: {
  sortKey: RosterSortKey
  sort: SortState
  onSort: (key: RosterSortKey) => void
  children: ReactNode
  className?: string
}) {
  const active = sort.key === sortKey
  return (
    <th scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'} className={clsx('px-3 py-2.5 font-medium', className)}>
      <button
        type="button"
        onClick={() => onSort(sortKey)}
        className={clsx('inline-flex items-center gap-1 rounded uppercase hover:text-ink', active && 'text-gold-strong')}
      >
        {children}
        <SortArrow active={active} dir={sort.dir} />
      </button>
    </th>
  )
}

export function RosterTable({
  rows,
  sort,
  onSort,
  className,
}: {
  rows: CharacterListItem[]
  sort: SortState
  onSort: (key: RosterSortKey) => void
  className?: string
}) {
  return (
    <div className={clsx('overflow-hidden rounded-card border border-line bg-surface/90 shadow-lg shadow-black/20', className)}>
      <table className="w-full text-sm">
        <caption className="sr-only">Roster de la guilde. Clique sur un en-tête pour trier la colonne.</caption>
        <thead className="border-b border-line bg-surface-2/80 text-left text-xs tracking-wide text-ink-faint uppercase">
          <tr>
            <SortHeader sortKey="name" sort={sort} onSort={onSort} className="pl-4">
              Personnage
            </SortHeader>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Spé
            </th>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Rôle
            </th>
            <SortHeader sortKey="ilvl" sort={sort} onSort={onSort} className="text-right">
              ilvl
            </SortHeader>
            <th scope="col" className="px-3 py-2.5 font-medium">
              Stuff
            </th>
            <SortHeader sortKey="attendance" sort={sort} onSort={onSort}>
              Présence
            </SortHeader>
            <th scope="col" className="py-2.5 pr-4 pl-3 font-medium">
              <span className="sr-only">Discord</span>
              <DiscordGlyph className="size-4" />
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {rows.map((c) => (
            <tr key={c.id} className="transition-colors hover:bg-surface-2/60">
              <td className="max-w-64 py-2 pr-3 pl-4">
                <span className="flex min-w-0 items-center gap-2.5">
                  <ClassIcon cls={c.class} size="md" />
                  <CharacterName character={c} showIcon={false} showSurname />
                </span>
              </td>
              <td className="max-w-56 px-3 py-2">
                <SpecCell c={c} />
              </td>
              <td className="px-3 py-2 whitespace-nowrap text-ink-muted">
                <RoleCell c={c} />
              </td>
              <td className="tabular px-3 py-2 text-right font-medium">{formatIlvl(c.ilvl)}</td>
              <td className="px-3 py-2">
                <FreshnessTag updatedAt={c.gearUpdatedAt} source={c.gearSource} />
              </td>
              <td className="px-3 py-2">
                <AttendanceMeter attendance={c.attendance} />
              </td>
              <td className="py-2 pr-4 pl-3">
                <DiscordMarker linked={!!c.discordUserId} name={c.discordName} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

export function RosterCards({ rows, className }: { rows: CharacterListItem[]; className?: string }) {
  return (
    <ul className={clsx('grid gap-3 sm:grid-cols-2', className)}>
      {rows.map((c) => (
        <li key={c.id} className="rounded-card border border-line bg-surface/90 p-3 shadow-md shadow-black/20">
          <div className="flex items-start gap-3">
            <ClassIcon cls={c.class} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <CharacterName character={c} showIcon={false} showSurname className="min-w-0" />
                <DiscordMarker linked={!!c.discordUserId} name={c.discordName} />
              </div>
              <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-muted">
                <SpecCell c={c} />
                <RoleCell c={c} />
              </div>
            </div>
          </div>
          <dl className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line pt-2.5 text-sm">
            <div className="flex items-center gap-1.5">
              <dt className="text-ink-faint">ilvl</dt>
              <dd className="tabular font-medium">{formatIlvl(c.ilvl)}</dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt className="text-ink-faint">Stuff</dt>
              <dd>
                <FreshnessTag updatedAt={c.gearUpdatedAt} source={c.gearSource} />
              </dd>
            </div>
            <div className="flex items-center gap-1.5">
              <dt className="text-ink-faint">Présence</dt>
              <dd>
                <AttendanceMeter attendance={c.attendance} />
              </dd>
            </div>
          </dl>
        </li>
      ))}
    </ul>
  )
}
