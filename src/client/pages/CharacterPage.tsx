// /persos/:id: the character panel as a full page, with its tab in the URL (?onglet=infos).

import { Link, useLocation, useParams, useSearchParams } from 'wouter'
import { EmptyState } from '../components/ui.tsx'
import CharacterPanel, { isPanelTab, type PanelTab } from '../features/character/CharacterPanel.tsx'

function BackLink() {
  return (
    <Link
      href="/roster"
      className="mb-4 inline-flex items-center gap-1.5 rounded-md text-sm text-ink-muted underline-offset-4 hover:text-gold-strong hover:underline"
    >
      <svg viewBox="0 0 20 20" aria-hidden="true" className="size-4">
        <path d="M12.5 4.5 7 10l5.5 5.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      Roster
    </Link>
  )
}

export default function CharacterPage() {
  const params = useParams<{ id: string }>()
  const id = Number(params.id)
  const [, navigate] = useLocation()
  const [search, setSearch] = useSearchParams()
  const raw = search.get('onglet')
  const tab: PanelTab = isPanelTab(raw) ? raw : 'gear'

  if (!Number.isInteger(id) || id <= 0)
    return (
      <EmptyState title="Perso introuvable" action={<BackLink />}>
        Ce lien ne mène à aucun personnage.
      </EmptyState>
    )

  return (
    <div>
      <BackLink />
      <div className="rounded-card border border-line bg-surface/90 p-4 shadow-lg shadow-black/20 sm:p-6">
        <CharacterPanel
          key={id}
          characterId={id}
          variant="page"
          onClose={() => navigate('/roster')}
          tab={tab}
          onTabChange={(next) => setSearch(next === 'gear' ? {} : { onglet: next }, { replace: true })}
        />
      </div>
    </div>
  )
}
