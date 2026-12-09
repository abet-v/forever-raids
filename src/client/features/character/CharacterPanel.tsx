// Character panel: identity header, then the Stuff, Infos, Raids and Butin tabs. Any CharacterName
// click opens it in the drawer (src/client/features/character/drawer.tsx); /persos/:id shows
// it full page.

import { useState } from 'react'
import { ApiError, useCharacter, useConfig } from '../../api.ts'
import { Button, EmptyState, ErrorBox, Loading, Tabs, type TabItem } from '../../components/ui.tsx'
import { RefreshFailed } from './bits.tsx'
import { CharacterHeader } from './CharacterHeader.tsx'
import { GearTab } from './GearTab.tsx'
import { InfoTab } from './InfoTab.tsx'
import { RaidsTab } from './RaidsTab.tsx'
import { CharacterLootTab } from '../loot/CharacterLootTab.tsx'

export const PANEL_TABS = ['gear', 'infos', 'raids', 'butin'] as const
export type PanelTab = (typeof PANEL_TABS)[number]

export function isPanelTab(v: unknown): v is PanelTab {
  return typeof v === 'string' && (PANEL_TABS as readonly string[]).includes(v)
}

const TAB_LABELS: Record<PanelTab, string> = { gear: 'Stuff', infos: 'Infos', raids: 'Raids', butin: 'Butin' }

export default function CharacterPanel({
  characterId,
  onClose,
  variant = 'drawer',
  tab: controlledTab,
  onTabChange,
}: {
  characterId: number
  /** Drawer: closes it. Page: goes back to the roster. Also called after a deletion. */
  onClose: () => void
  variant?: 'drawer' | 'page'
  /** Controlled tab (the page keeps it in the URL); the drawer keeps its own. */
  tab?: PanelTab
  onTabChange?: (tab: PanelTab) => void
}) {
  const query = useCharacter(characterId)
  const config = useConfig().data ?? null
  const officer = config?.role === 'officer'
  const [localTab, setLocalTab] = useState<PanelTab>('gear')
  const tab = controlledTab ?? localTab
  const setTab = onTabChange ?? setLocalTab
  const inDrawer = variant === 'drawer'

  if (query.isPending && query.fetchStatus !== 'idle') return <Loading label="Chargement du perso…" />
  if (query.error instanceof ApiError && query.error.status === 404)
    return (
      <EmptyState
        title="Ce perso n’existe plus"
        action={<Button onClick={onClose}>{inDrawer ? 'Fermer' : 'Retour au roster'}</Button>}
      >
        Il a sans doute été supprimé du roster.
      </EmptyState>
    )
  const character = query.data
  if (!character) {
    if (!query.error) return null
    return (
      <div className="flex flex-col items-start gap-3">
        <ErrorBox error={query.error} />
        <Button size="sm" onClick={() => void query.refetch()} loading={query.isFetching}>
          Réessayer
        </Button>
      </div>
    )
  }

  const tabs: TabItem<PanelTab>[] = [
    { key: 'gear', label: TAB_LABELS.gear },
    { key: 'infos', label: TAB_LABELS.infos },
    { key: 'raids', label: TAB_LABELS.raids, count: character.raids.length },
    { key: 'butin', label: TAB_LABELS.butin },
  ]

  return (
    <div className="flex flex-col gap-5">
      {/* A failed refetch keeps the sheet (and the Infos form being typed) on screen. */}
      <RefreshFailed error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />
      <CharacterHeader
        character={character}
        config={config}
        headingLevel={inDrawer ? 3 : 1}
        pageHref={inDrawer ? `/persos/${character.id}` : undefined}
        onNavigate={inDrawer ? onClose : undefined}
      />
      <div>
        <Tabs items={tabs} value={tab} onChange={setTab} />
        {/* Keyed by character: forms, open import box and mutation errors never carry over. */}
        <div key={character.id} role="tabpanel" aria-label={TAB_LABELS[tab]} className="pt-4">
          {tab === 'gear' && <GearTab character={character} armory={config?.armory ?? null} inlineErrors={inDrawer} />}
          {tab === 'infos' && <InfoTab character={character} officer={officer} inlineErrors={inDrawer} onDeleted={onClose} />}
          {tab === 'raids' && <RaidsTab character={character} onNavigate={inDrawer ? onClose : undefined} />}
          {tab === 'butin' && <CharacterLootTab character={character} onNavigate={inDrawer ? onClose : undefined} />}
        </div>
      </div>
    </div>
  )
}
