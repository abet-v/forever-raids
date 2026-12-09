// Read-only groups for members: who plays with whom, and the party buffs each group gets.

import { useMemo } from 'react'
import clsx from 'clsx'
import { isPresent } from '../../../shared/compo.ts'
import { roleOf } from '../../../shared/game/specs.ts'
import type { RaidDetail, Signup } from '../../../shared/types.ts'
import { Card, EmptyState } from '../../components/ui.tsx'
import { CharacterName, RoleIcon } from '../../components/wow.tsx'
import { GroupCard } from './GroupCard.tsx'
import { buildBoard, effectivePlacements } from './layout.ts'
import { CHIP_CLASS, StatusMark } from './PlayerChip.tsx'

function ViewChip({ signup }: { signup: Signup }) {
  return (
    <div className={clsx(CHIP_CLASS, 'border-line bg-surface-2', signup.status === 'tentative' && 'border-dashed')}>
      <CharacterName character={signup.character} spec={signup.spec} className="flex-1" />
      <StatusMark status={signup.status} />
      <RoleIcon role={roleOf(signup.spec)} className="size-3.5 shrink-0 opacity-80" />
    </div>
  )
}

export function GroupsView({ raid }: { raid: RaidDetail }) {
  const placements = useMemo(() => effectivePlacements(raid.signups, raid.size), [raid.signups, raid.size])
  const board = useMemo(() => buildBoard(raid.signups, raid.size, placements), [raid.signups, raid.size, placements])
  const present = useMemo(() => raid.signups.filter(isPresent), [raid.signups])

  if (placements.size === 0)
    return (
      <EmptyState title="Groupes pas encore faits">
        Les officiers placent les joueurs avant le raid. En attendant, l’onglet Compo montre ce que le roster apporte.
      </EmptyState>
    )

  return (
    <div className="flex flex-col gap-4">
      <div className={clsx('grid gap-3 min-[400px]:grid-cols-2', board.groups.length > 2 && 'xl:grid-cols-4')}>
        {board.groups.map((group) => (
          <GroupCard key={group.no} group={group} raidPresent={present} showWarnings={false}>
            {group.slots.map((occupant, pos) => (
              <li key={pos} className="min-w-0">
                {occupant ? (
                  <ViewChip signup={occupant} />
                ) : (
                  <div className="flex h-9 items-center rounded-md border border-dashed border-line px-2 text-xs text-ink-faint">Libre</div>
                )}
              </li>
            ))}
          </GroupCard>
        ))}
      </div>
      {board.pool.length > 0 && (
        <Card title={`Pas encore placés (${board.pool.length})`}>
          <ul className="grid grid-cols-1 gap-1.5 min-[400px]:grid-cols-2 sm:grid-cols-3 lg:grid-cols-4">
            {board.pool.map((s) => (
              <li key={s.id} className="min-w-0">
                <ViewChip signup={s} />
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  )
}
