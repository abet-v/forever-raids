// "Butin" tab of a character: what they won, newest first, with the raid and the kind of award.

import { Link } from 'wouter'
import { useCharacterLoot } from '../../api.ts'
import { LOOT_KINDS } from '../../../shared/loot.ts'
import type { CharacterDetail } from '../../../shared/types.ts'
import { Button, EmptyState, ErrorBox, Loading } from '../../components/ui.tsx'
import { formatShortDate } from '../../lib/format.ts'
import { KindBadge, LootItem, NotTraded, RollText } from './LootBits.tsx'
import { countByKind } from './stats.ts'

export function CharacterLootTab({ character, onNavigate }: { character: CharacterDetail; onNavigate?: () => void }) {
  const loot = useCharacterLoot(character.id)
  if (!loot.data)
    return loot.isError ? (
      <div className="flex flex-col items-start gap-3">
        <ErrorBox error={loot.error} />
        <Button size="sm" onClick={() => void loot.refetch()} loading={loot.isFetching}>
          Réessayer
        </Button>
      </div>
    ) : (
      <Loading label="Chargement du butin…" />
    )
  const awards = loot.data
  if (awards.length === 0)
    return <EmptyState title="Aucun objet pour l’instant">Les objets gagnés en raid apparaîtront ici après l’import du butin.</EmptyState>

  const counts = countByKind(awards)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2 rounded-card border border-line bg-surface-2/60 p-4">
        <p className="text-sm text-ink-muted">
          <span className="tabular mr-1 font-display text-2xl font-semibold text-ink">{awards.length}</span>
          {awards.length > 1 ? 'objets gagnés' : 'objet gagné'}
        </p>
        <p className="flex flex-wrap gap-1.5">
          {LOOT_KINDS.filter((k) => counts[k] > 0).map((k) => (
            <KindBadge key={k} kind={k} short count={counts[k]} />
          ))}
        </p>
      </div>
      <ul className="flex flex-col divide-y divide-line rounded-card border border-line">
        {awards.map((a) => (
          <li key={a.id} className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-start gap-x-3 px-3 py-2.5 sm:grid-cols-[6.5rem_minmax(0,1fr)]">
            <time dateTime={a.raid.startsAt} className="tabular pt-0.5 text-xs text-ink-muted sm:text-sm">
              {formatShortDate(a.raid.startsAt)}
            </time>
            <div className="flex min-w-0 flex-col gap-1">
              <LootItem item={a} size="sm" />
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-ink-faint">
                <KindBadge kind={a.kind} short />
                <Link
                  href={`/raids/${a.raid.id}/butin`}
                  onClick={onNavigate}
                  className="truncate underline-offset-4 hover:text-gold-strong hover:underline"
                >
                  {a.raid.title}
                </Link>
                {/* The boss, unless the raid is named after it (Onyxia). */}
                {a.bossName && a.bossName !== a.raid.title && <span>{a.bossName}</span>}
                <RollText roll={a.roll} />
                {!a.traded && <NotTraded />}
              </span>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
