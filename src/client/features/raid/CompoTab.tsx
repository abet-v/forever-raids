// Compo tab: what the roster brings and what it lacks. Everything comes from the shared
// composition analysis (src/shared/compo.ts) over the raid's sign-ups.

import { useMemo, useState } from 'react'
import { analyzeComposition } from '../../../shared/compo.ts'
import { PERSONAL_DEBUFFS_NOTE } from '../../../shared/game/effects.ts'
import type { RaidDetail } from '../../../shared/types.ts'
import { useIsOfficer } from '../../api.ts'
import { EmptyState, Segmented } from '../../components/ui.tsx'
import { pluralize } from '../../lib/format.ts'
import { CompoAlerts } from '../compo/CompoAlerts.tsx'
import { CompoSummary } from '../compo/CompoSummary.tsx'
import { useGroupDraft } from '../compo/draftStore.ts'
import { effectAnchorId, EffectSections } from '../compo/EffectSections.tsx'
import { FILTER_LABELS, filterEffects, type EffectFilter } from '../compo/wording.ts'

const FILTERS: readonly EffectFilter[] = ['essentials', 'all', 'missing']

function revealEffect(key: string) {
  const el = document.getElementById(effectAnchorId(key))
  if (!el) return
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  el.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' })
  el.focus({ preventScroll: true })
  el.dataset.flash = '1'
  window.setTimeout(() => {
    delete el.dataset.flash
  }, 1600)
}

export function CompoTab({ raid }: { raid: RaidDetail }) {
  const analysis = useMemo(() => analyzeComposition(raid.signups), [raid.signups])
  const [filter, setFilter] = useState<EffectFilter>('essentials')
  const officer = useIsOfficer()
  const draft = useGroupDraft(raid.id)

  if (analysis.present.length === 0)
    return (
      <EmptyState title="Personne n’est encore annoncé présent">
        La compo se remplit avec les inscriptions «&nbsp;Présent&nbsp;» et «&nbsp;En retard&nbsp;».
        {analysis.standby.length > 0 && (
          <> Pour l’instant, {pluralize(analysis.standby.length, 'joueur est', 'joueurs sont')} en peut-être ou en réserve.</>
        )}
      </EmptyState>
    )

  const missingCount = filterEffects(analysis.effects, 'missing').length
  const groupsAssigned = analysis.present.some((s) => s.groupNo != null)

  return (
    <div className="flex flex-col gap-4">
      {officer && draft && (
        <p role="status" className="rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
          Tes changements de groupes ne sont pas encore enregistrés : les groupes indiqués ici sont ceux du serveur.
        </p>
      )}
      <CompoSummary raid={raid} analysis={analysis} />
      <CompoAlerts analysis={analysis} onShowEffect={revealEffect} />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel="Effets à afficher"
          value={filter}
          onChange={setFilter}
          options={FILTERS.map((key) => ({
            key,
            label: key === 'missing' ? `${FILTER_LABELS[key]} (${missingCount})` : FILTER_LABELS[key],
            title:
              key === 'essentials'
                ? 'Les effets importants et utiles'
                : key === 'all'
                  ? 'Ajoute les effets de niche (résistances, contrôles…)'
                  : 'Les essentiels que personne n’apporte à coup sûr',
          }))}
        />
        <p className="text-xs text-ink-faint">Les icônes mènent à Wowhead (infobulle au survol).</p>
      </div>

      <EffectSections effects={analysis.effects} filter={filter} groupsAssigned={groupsAssigned} />

      <footer className="rounded-card border border-line bg-surface-2/60 px-4 py-3 text-xs leading-relaxed text-ink-muted">
        <p>{PERSONAL_DEBUFFS_NOTE}</p>
        <p className="mt-1">Aucune limite de debuffs annoncée dans Forever pour l’instant.</p>
      </footer>
    </div>
  )
}
