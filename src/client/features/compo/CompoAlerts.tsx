// "À surveiller": essentials nobody brings, essentials that depend on talents, and the places
// where one caster will have to choose (curses, blessings, totems of one element...).

import type { ReactNode } from 'react'
import clsx from 'clsx'
import type { CompoAnalysis, EffectCoverage } from '../../../shared/compo.ts'
import { Card } from '../../components/ui.tsx'
import { ClassIcon, WowIcon } from '../../components/wow.tsx'
import { WarnGlyph } from './EffectIcon.tsx'
import { effectStatus, pressureSentence, SLOT_HINTS, standbyText } from './wording.ts'

export function CompoAlerts({ analysis, onShowEffect }: { analysis: CompoAnalysis; onShowEffect: (key: string) => void }) {
  const core = analysis.effects.filter((c) => c.effect.importance === 'core')
  const missing = core.filter((c) => effectStatus(c) === 'missing')
  const maybe = core.filter((c) => effectStatus(c) === 'maybe')
  const { pressures } = analysis

  if (missing.length === 0 && maybe.length === 0 && pressures.length === 0)
    return (
      <p className="rounded-card border border-ok/30 bg-ok/10 px-4 py-3 text-sm text-ok">
        Rien d’essentiel ne manque : les buffs, debuffs et utilitaires clés sont tous couverts.
      </p>
    )

  return (
    <Card title="À surveiller" bodyClassName="flex flex-col gap-5">
      {missing.length > 0 && (
        <AlertBlock tone="bad" title={missing.length > 1 ? 'Personne ne les apporte' : 'Personne ne l’apporte'} count={missing.length}>
          <EffectButtons list={missing} tone="bad" onShow={onShowEffect} />
        </AlertBlock>
      )}
      {maybe.length > 0 && (
        <AlertBlock tone="warn" title="Selon les talents" count={maybe.length} hint="Possible avec certains builds : vérifie avec les joueurs concernés.">
          <EffectButtons list={maybe} tone="warn" onShow={onShowEffect} />
        </AlertBlock>
      )}
      {pressures.length > 0 && (
        <AlertBlock tone="warn" title="Il faudra choisir" count={pressures.length}>
          <ul className="flex flex-col gap-2 text-sm">
            {pressures.map((p) => (
              <li key={`${p.class}-${p.slot}`} className="flex items-start gap-2">
                <span aria-hidden="true" className="mt-0.5 inline-flex">
                  <ClassIcon cls={p.class} size="xs" />
                </span>
                <p className="min-w-0">
                  <span className="text-ink">{pressureSentence(p)}.</span> <span className="text-ink-faint">{SLOT_HINTS[p.slot]}</span>
                </p>
              </li>
            ))}
          </ul>
        </AlertBlock>
      )}
    </Card>
  )
}

function AlertBlock({
  tone,
  title,
  count,
  hint,
  children,
}: {
  tone: 'bad' | 'warn'
  title: string
  count: number
  hint?: string
  children: ReactNode
}) {
  return (
    <section>
      <h3 className={clsx('flex items-center gap-1.5 text-sm font-semibold', tone === 'bad' ? 'text-bad' : 'text-warn')}>
        <WarnGlyph />
        {title}
        <span className="rounded bg-surface-3 px-1.5 text-xs font-medium text-ink-muted tabular">{count}</span>
      </h3>
      {hint && <p className="mt-0.5 text-xs text-ink-faint">{hint}</p>}
      <div className="mt-2">{children}</div>
    </section>
  )
}

function EffectButtons({ list, tone, onShow }: { list: EffectCoverage[]; tone: 'bad' | 'warn'; onShow: (key: string) => void }) {
  return (
    <ul className="flex flex-wrap gap-1.5">
      {list.map((c) => {
        const ifComes = standbyText(c.standby.map((p) => p.name))
        return (
          <li key={c.effect.key}>
            <button
              type="button"
              onClick={() => onShow(c.effect.key)}
              title="Voir le détail plus bas"
              className={clsx(
                'inline-flex max-w-full items-center gap-1.5 rounded-md border bg-surface-2 py-1 pr-2 pl-1 text-left text-sm text-ink transition-colors',
                tone === 'bad' ? 'border-bad/40 hover:border-bad' : 'border-warn/40 hover:border-warn',
              )}
            >
              <WowIcon name={c.effect.icon} size="xs" />
              <span className="min-w-0">
                {c.effect.nameFr}
                {ifComes && <span className="text-ink-faint"> · {ifComes}</span>}
              </span>
            </button>
          </li>
        )
      })}
    </ul>
  )
}
