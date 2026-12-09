// "Stuff" tab: source and age of the snapshot, refresh from the armory, import from the game,
// detected spec, and the paper doll.

import { useId, useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { SPECS } from '../../../shared/game/specs.ts'
import { deName } from '../../../shared/text.ts'
import type { CharacterDetail, PublicConfig } from '../../../shared/types.ts'
import { api } from '../../api.ts'
import { Button, ErrorBox, useToast } from '../../components/ui.tsx'
import { SpecIcon } from '../../components/wow.tsx'
import { formatDateTime, pluralize } from '../../lib/format.ts'
import {
  detectedSpecSuggestion,
  formatIlvl,
  gearSourceLabel,
  layoutGear,
  promoteSpecPatch,
  summarizeTalents,
  updatedAgo,
  type PaperDollLayout,
  type TalentSummary,
} from './gear.ts'
import { applyCharacterDetail, applyCharacterUpdate } from './cache.ts'
import { GearImport } from './GearImport.tsx'
import { PaperDoll } from './PaperDoll.tsx'

const ARMORY_SOURCE_LABELS: Record<NonNullable<PublicConfig['armory']['source']>, string> = {
  battlenet: 'l’armurerie Blizzard',
  raiderio: 'Raider.IO',
}

export function GearTab({
  character,
  armory,
  inlineErrors,
}: {
  character: CharacterDetail
  armory: PublicConfig['armory'] | null
  /** Show errors next to the buttons too (toasts are hidden under an open dialog). */
  inlineErrors: boolean
}) {
  const gear = character.gear
  const layout = useMemo(() => layoutGear(gear?.items), [gear])
  const talents = useMemo(() => summarizeTalents(gear?.talents, character.class), [gear, character.class])
  const suggestion = detectedSpecSuggestion(character, gear)
  const [importOpen, setImportOpen] = useState(false)
  const hintId = useId()
  const qc = useQueryClient()
  const toast = useToast()

  const refresh = useMutation({
    mutationFn: () => api.refreshGear(character.id),
    onSuccess: (detail) => {
      applyCharacterDetail(qc, detail)
      toast.ok(`Stuff ${deName(character.name)} actualisé`)
    },
    onError: (err) => toast.error(err),
  })

  const promote = useMutation({
    mutationFn: (spec: string) => api.updateCharacter(character.id, promoteSpecPatch(character, spec)),
    onSuccess: (updated) => {
      applyCharacterUpdate(qc, updated)
      toast.ok(`Spé principale : ${SPECS[updated.spec]?.nameFr ?? updated.spec}`)
    },
    onError: (err) => toast.error(err),
  })

  const armoryEnabled = !!armory?.enabled
  const canRefresh = armoryEnabled && !!character.surname
  // The automatic refresh empties armory gear the armory no longer serves (private or deleted
  // profile) and armory gear older than Blizzard's 30 days.
  const armoryEmptied = gear?.source === 'armory' && gear.items.length === 0

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-muted">
          {gear ? (
            <>
              Source : <span className="text-ink">{gearSourceLabel(gear.source)}</span> · mis à jour{' '}
              <time dateTime={gear.capturedAt} title={formatDateTime(gear.capturedAt)}>
                {updatedAgo(gear.capturedAt)}
              </time>
            </>
          ) : (
            'Aucun stuff enregistré pour l’instant.'
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          {armoryEnabled && (
            <Button
              size="sm"
              onClick={() => refresh.mutate()}
              loading={refresh.isPending}
              disabled={!canRefresh}
              aria-describedby={!character.surname ? hintId : undefined}
            >
              Actualiser depuis l’armurerie
            </Button>
          )}
          <Button
            size="sm"
            variant={gear ? 'secondary' : 'primary'}
            onClick={() => setImportOpen((o) => !o)}
            aria-expanded={importOpen}
          >
            Importer depuis le jeu
          </Button>
        </div>
      </div>

      {armoryEnabled && !character.surname && (
        <p id={hintId} className="-mt-2 text-xs text-ink-faint">
          Sans son nom de famille, impossible de le trouver dans l’armurerie : ajoute-le dans l’onglet Infos.
        </p>
      )}
      {armoryEnabled && character.surname && armory?.source && (
        <p className="-mt-2 text-xs text-ink-faint">
          L’actualisation passe par {ARMORY_SOURCE_LABELS[armory.source]}
          {armory.source === 'raiderio' ? ', qui peut avoir quelques jours de retard.' : ', à jour à chaque déconnexion du joueur.'}
        </p>
      )}
      {armoryEmptied && (
        <p className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn">
          L’armurerie ne montre plus le stuff {deName(character.name)} : profil masqué, ou données de plus de 30 jours effacées.{' '}
          {canRefresh ? 'Actualise-le, ou importe-le depuis le jeu.' : 'Importe-le depuis le jeu.'}
        </p>
      )}
      {inlineErrors && <ErrorBox error={refresh.error ?? promote.error} />}

      {importOpen && (
        <GearImport
          characterId={character.id}
          characterName={character.name}
          inlineErrors={inlineErrors}
          onCancel={() => setImportOpen(false)}
          onDone={() => setImportOpen(false)}
        />
      )}

      {suggestion && (
        <button
          type="button"
          onClick={() => promote.mutate(suggestion)}
          disabled={promote.isPending}
          className="flex w-full flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-gold/40 bg-gold/10 px-3 py-2 text-left text-sm text-gold-strong transition-colors hover:bg-gold/20 disabled:opacity-60"
        >
          <SpecIcon spec={suggestion} size="sm" />
          <span>
            Spé détectée : <strong className="font-semibold">{SPECS[suggestion]?.nameFr ?? suggestion}</strong> · utiliser comme
            spé principale
          </span>
        </button>
      )}

      <PaperDoll
        layout={layout}
        dimmed={layout.equipped === 0}
        center={<GearSummary layout={layout} talents={talents} ilvl={gear?.averageItemLevel ?? character.ilvl} hasGear={!!gear} />}
      />
    </div>
  )
}

function GearSummary({
  layout,
  talents,
  ilvl,
  hasGear,
}: {
  layout: PaperDollLayout
  talents: TalentSummary | null
  ilvl: number | null
  hasGear: boolean
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 rounded-card border border-line bg-surface-2/60 px-4 py-5 text-center">
      <div>
        <p className="text-xs font-medium tracking-wider text-ink-faint uppercase">Niveau d’objet moyen</p>
        <p className="tabular font-display text-4xl font-semibold text-gold-strong">{formatIlvl(ilvl)}</p>
      </div>
      {talents ? (
        <div className="w-full">
          <p className="text-xs font-medium tracking-wider text-ink-faint uppercase">Talents</p>
          <p className="tabular font-display text-xl text-ink">{talents.points}</p>
          <ul className="mt-2 flex flex-col gap-1.5 text-left text-xs">
            {talents.trees.map((t, i) => (
              <li key={i}>
                <div className="flex justify-between gap-2">
                  <span className="truncate text-ink-muted">{t.name}</span>
                  <span className="tabular text-ink">{t.points}</span>
                </div>
                <span aria-hidden="true" className="mt-0.5 block h-1 overflow-hidden rounded-full bg-surface-3">
                  <span className="block h-full rounded-full bg-gold/70" style={{ width: `${Math.min(100, (t.points / 51) * 100)}%` }} />
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        hasGear && layout.equipped > 0 && <p className="text-xs text-ink-faint">Talents inconnus pour cette source.</p>
      )}
      <p className="text-xs text-ink-faint">
        {!hasGear
          ? 'Pas encore de stuff enregistré.'
          : layout.equipped === 0
            ? 'Aucun objet dans ce relevé.'
            : `${pluralize(layout.equipped, 'emplacement', 'emplacements')} sur ${layout.total} ${layout.equipped > 1 ? 'équipés' : 'équipé'}`}
      </p>
    </div>
  )
}
