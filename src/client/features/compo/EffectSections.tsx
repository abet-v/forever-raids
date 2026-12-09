// Buffs, Debuffs and Utilitaires: one row per effect with its status, who brings it, who would
// bring it if they came, and where it applies.

import { Fragment, useState } from 'react'
import clsx from 'clsx'
import { byCategory, type EffectCoverage, type ProviderMatch } from '../../../shared/compo.ts'
import { CLASSES } from '../../../shared/game/classes.ts'
import { EFFECTS_BY_KEY, GROUP_LABELS, type EffectInfo, type EffectKind } from '../../../shared/game/effects.ts'
import { Badge, Card } from '../../components/ui.tsx'
import { CharacterName } from '../../components/wow.tsx'
import { EffectIcon } from './EffectIcon.tsx'
import {
  effectStatus,
  filterEffects,
  groupsText,
  listFr,
  listSeparators,
  scopeHint,
  scopeLabel,
  type EffectFilter,
  type EffectStatus,
} from './wording.ts'

const SECTIONS: readonly { kind: EffectKind; title: string }[] = [
  { kind: 'buff', title: 'Buffs' },
  { kind: 'debuff', title: 'Debuffs' },
  { kind: 'utility', title: 'Utilitaires' },
]

/** Provider chips shown before the "+N" toggle. */
const MAX_PROVIDERS = 8

export function effectAnchorId(key: string): string {
  return `effet-${key}`
}

export function EffectSections({
  effects,
  filter,
  groupsAssigned,
}: {
  effects: readonly EffectCoverage[]
  filter: EffectFilter
  /** Some present player has a group: party-scoped rows then say which groups have the effect. */
  groupsAssigned: boolean
}) {
  return (
    <>
      {SECTIONS.map(({ kind, title }) => (
        <EffectSection
          key={kind}
          title={title}
          items={filterEffects(
            effects.filter((c) => c.effect.kind === kind),
            filter,
          )}
          filter={filter}
          groupsAssigned={groupsAssigned}
        />
      ))}
    </>
  )
}

function sectionSummary(items: readonly EffectCoverage[]): string {
  let covered = 0
  let maybe = 0
  let missing = 0
  for (const c of items) {
    const s = effectStatus(c)
    if (s === 'covered' || s === 'satisfied') covered++
    else if (s === 'maybe') maybe++
    else missing++
  }
  return [
    covered > 0 ? `${covered} couvert${covered > 1 ? 's' : ''}` : null,
    maybe > 0 ? `${maybe} possible${maybe > 1 ? 's' : ''}` : null,
    missing > 0 ? `${missing} manquant${missing > 1 ? 's' : ''}` : null,
  ]
    .filter(Boolean)
    .join(' · ')
}

/** Missing core effects first inside a category, the rest in the data order. */
function gapsFirst(items: readonly EffectCoverage[]): EffectCoverage[] {
  const loud = (c: EffectCoverage) => (c.effect.importance === 'core' && effectStatus(c) === 'missing' ? 0 : 1)
  return [...items].sort((a, b) => loud(a) - loud(b))
}

function EffectSection({
  title,
  items,
  filter,
  groupsAssigned,
}: {
  title: string
  items: EffectCoverage[]
  filter: EffectFilter
  groupsAssigned: boolean
}) {
  return (
    <Card title={title} subtitle={items.length > 0 ? sectionSummary(items) : undefined}>
      {items.length === 0 ? (
        <p className="text-sm text-ok">{filter === 'missing' ? 'Rien ne manque ici.' : 'Rien à afficher.'}</p>
      ) : (
        <div className="flex flex-col gap-5">
          {byCategory(items).map(({ category, items: rows }) => (
            <section key={category} aria-label={category}>
              <h3 className="text-xs font-semibold tracking-wider text-ink-faint uppercase">{category}</h3>
              <ul className="mt-1 divide-y divide-line/70">
                {gapsFirst(rows).map((c) => (
                  <EffectRow key={c.effect.key} c={c} groupsAssigned={groupsAssigned} />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </Card>
  )
}

/**
 * How each class brings the effect, when several classes do and one of them needs explaining
 * ("Démoniste : Dévorer la magie du chasseur corrompu" next to the priests and paladins).
 */
function providerNotes(effect: EffectInfo): string[] {
  if (new Set(effect.providers.map((p) => p.class)).size < 2) return []
  return effect.providers.filter((p) => p.note).map((p) => `${CLASSES[p.class].nameFr} : ${p.note}`)
}

function EffectRow({ c, groupsAssigned }: { c: EffectCoverage; groupsAssigned: boolean }) {
  const status = effectStatus(c)
  const { effect } = c
  const loud = status === 'missing' && effect.importance === 'core'
  const talents = [...new Set(effect.providers.map((p) => p.talent).filter((t): t is string => !!t))]
  const notes = providerNotes(effect)
  return (
    <li
      id={effectAnchorId(effect.key)}
      tabIndex={-1}
      className={clsx(
        '-mx-2 flex scroll-mt-28 gap-3 rounded-md px-2 py-3 transition-colors duration-500 outline-none data-[flash=1]:bg-gold/15',
        loud && 'border-l-2 border-bad bg-bad/[0.07]',
      )}
    >
      <EffectIcon effect={effect} size="md" className="mt-0.5 self-start" />
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
          <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
            <h4 className={clsx('font-semibold', loud ? 'text-bad' : 'text-ink')}>{effect.nameFr}</h4>
            <Badge title={scopeHint(effect)}>{scopeLabel(effect)}</Badge>
          </div>
          <StatusPill c={c} status={status} />
        </div>
        <p className="mt-0.5 text-sm text-ink-muted">{effect.effect}</p>

        <ProviderList providers={c.providers} />
        {(status === 'missing' || status === 'maybe') && c.standby.length > 0 && <StandbyLine standby={c.standby} />}
        {effect.scope === 'party' && groupsAssigned && <PartyGroupsLine c={c} />}

        {(effect.group || effect.note || talents.length > 0 || notes.length > 0) && (
          <div className="mt-1.5 flex flex-col gap-0.5 text-xs text-ink-faint">
            {effect.group && <p>Même famille : {GROUP_LABELS[effect.group] ?? effect.group}</p>}
            {talents.length > 0 && <p>Talent : {listFr(talents)}</p>}
            {notes.map((n) => (
              <p key={n}>{n}</p>
            ))}
            {effect.note && <p>{effect.note}</p>}
          </div>
        )}
      </div>
    </li>
  )
}

function StatusPill({ c, status }: { c: EffectCoverage; status: EffectStatus }) {
  switch (status) {
    case 'covered':
      return <Badge tone="ok">Couvert</Badge>
    case 'maybe':
      return (
        <span className="inline-flex items-center gap-1.5">
          <Badge tone="warn">Possible</Badge>
          <span className="text-xs text-warn/80">selon les talents</span>
        </span>
      )
    case 'satisfied':
      return (
        <span className="inline-flex max-w-full items-center rounded-md border border-line-strong bg-surface-3 px-1.5 py-0.5 text-xs font-medium text-ink-muted">
          Couvert par {listFr(c.groupSatisfiedBy.map((k) => EFFECTS_BY_KEY[k]?.nameFr ?? k))}
        </span>
      )
    case 'missing':
      return c.effect.importance === 'core' ? (
        <span className="inline-flex items-center rounded-md border border-bad bg-bad px-1.5 py-0.5 text-xs font-bold whitespace-nowrap text-bg">
          Manquant
        </span>
      ) : (
        <Badge tone="bad">Manquant</Badge>
      )
  }
}

function asCharacter(p: ProviderMatch) {
  return { id: p.characterId, name: p.name, surname: null, class: p.class, spec: p.spec }
}

function Uncertain() {
  return (
    <>
      <span aria-hidden="true" className="font-bold text-warn">
        ?
      </span>
      <span className="sr-only"> (selon ses talents)</span>
    </>
  )
}

function ProviderList({ providers }: { providers: readonly ProviderMatch[] }) {
  const [expanded, setExpanded] = useState(false)
  if (providers.length === 0) return null
  const shown = expanded ? providers : providers.slice(0, MAX_PROVIDERS)
  const hidden = providers.length - shown.length
  return (
    <ul className="mt-1.5 flex flex-wrap items-center gap-1.5" aria-label="Qui l’apporte">
      {shown.map((p) => (
        <li
          key={p.signupId}
          title={p.certain ? undefined : 'Possible selon ses talents'}
          className={clsx('inline-flex max-w-full rounded-md border border-line bg-surface-2 px-1.5 py-0.5 text-sm', !p.certain && 'opacity-60')}
        >
          <CharacterName character={asCharacter(p)} spec={p.spec} suffix={p.certain ? undefined : <Uncertain />} />
        </li>
      ))}
      {(hidden > 0 || expanded) && providers.length > MAX_PROVIDERS && (
        <li>
          <button
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((v) => !v)}
            className="rounded-md px-1.5 py-0.5 text-xs text-ink-muted hover:bg-surface-3 hover:text-ink"
          >
            {expanded ? 'Réduire' : `+${hidden} autre${hidden > 1 ? 's' : ''}`}
          </button>
        </li>
      )}
    </ul>
  )
}

function StandbyLine({ standby }: { standby: readonly ProviderMatch[] }) {
  const seps = listSeparators(standby.length, 'ou')
  return (
    <p className="mt-1.5 text-sm text-ink-muted">
      si{' '}
      {standby.map((p, i) => (
        <Fragment key={p.signupId}>
          <CharacterName character={asCharacter(p)} spec={p.spec} showIcon={false} suffix={p.certain ? undefined : <Uncertain />} />
          {i < seps.length && seps[i]}
        </Fragment>
      ))}{' '}
      vient
    </p>
  )
}

function PartyGroupsLine({ c }: { c: EffectCoverage }) {
  if (c.groups.length > 0) return <p className="mt-1.5 text-xs text-info">{groupsText(c.groups)}</p>
  if (c.coverage === 'covered') return <p className="mt-1.5 text-xs text-warn">Ceux qui l’apportent ne sont dans aucun groupe pour l’instant.</p>
  return null
}
