// One raid group: its title, the party-only effects its members give, warnings, and 5 slots
// (rendered by the caller, editable or not).

import { Fragment, useId, type ReactNode } from 'react'
import type { Signup } from '../../../shared/types.ts'
import { EffectIcon, WarnGlyph } from './EffectIcon.tsx'
import { groupEffects, groupWarnings, type GroupEffects } from './groupHints.ts'
import { GROUP_SIZE, type BoardGroup } from './layout.ts'

export function GroupCard({
  group,
  raidPresent,
  showWarnings,
  children,
}: {
  group: BoardGroup
  /** Present players of the whole raid, to tell whether a warning can be fixed. */
  raidPresent: readonly Signup[]
  showWarnings: boolean
  /** The GROUP_SIZE slot <li> elements. */
  children: ReactNode
}) {
  const headingId = useId()
  const members = group.slots.filter((s): s is Signup => s != null)
  const fx = groupEffects(members)
  const warnings = showWarnings ? groupWarnings(members, raidPresent) : []
  return (
    <section aria-labelledby={headingId} className="flex min-w-0 flex-col rounded-card border border-line bg-surface/90 shadow-lg shadow-black/20">
      <header className="border-b border-line px-3 py-2">
        <div className="flex items-baseline justify-between gap-2">
          <h3 id={headingId} className="font-display text-sm font-semibold tracking-wide text-gold">
            Groupe {group.no}
          </h3>
          <span className="text-xs text-ink-faint tabular">
            {members.length}/{GROUP_SIZE}
          </span>
        </div>
        {/* Own row with a fixed minimum height, so the slots line up across the grid. */}
        <div className="mt-1.5 flex min-h-5 items-center">
          {fx.items.length > 0 || fx.niche.length > 0 ? (
            <PartyEffects fx={fx} />
          ) : (
            <span className="text-xs text-ink-faint">{members.length > 0 ? 'Aucun buff de groupe' : 'Groupe vide'}</span>
          )}
        </div>
      </header>
      {warnings.length > 0 && (
        <ul className="flex flex-col gap-0.5 px-3 pt-2 text-xs text-warn">
          {warnings.map((w) => (
            <li key={w} className="flex items-center gap-1">
              <WarnGlyph />
              {w}
            </li>
          ))}
        </ul>
      )}
      <ol className="flex flex-col gap-1 p-2" aria-label={`Places du groupe ${group.no}`}>
        {children}
      </ol>
    </section>
  )
}

function PartyEffects({ fx }: { fx: GroupEffects }) {
  const nicheNames = fx.niche.map((e) => e.nameFr).join(', ')
  return (
    <div role="group" aria-label="Buffs de groupe" className="flex flex-wrap items-center gap-1">
      {fx.items.map((item) =>
        item.choice ? (
          <span
            key={item.effects.map((e) => e.key).join('|')}
            title="Au choix : un seul à la fois"
            className="inline-flex items-center gap-0.5 rounded-md border border-line-strong px-0.5"
          >
            {item.effects.map((e, i) => (
              <Fragment key={e.key}>
                {i > 0 && (
                  <span aria-hidden="true" className="text-[0.65rem] text-ink-faint">
                    /
                  </span>
                )}
                <EffectIcon effect={e} size="sm" />
              </Fragment>
            ))}
            <span className="sr-only">, au choix</span>
          </span>
        ) : (
          item.effects.map((e) => <EffectIcon key={e.key} effect={e} size="sm" />)
        ),
      )}
      {fx.niche.length > 0 && (
        <span title={nicheNames} className="px-0.5 text-[0.7rem] text-ink-faint tabular">
          +{fx.niche.length}
          <span className="sr-only"> : {nicheNames}</span>
        </span>
      )}
    </div>
  )
}
