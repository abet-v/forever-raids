// /reglages: officers only. Guild name, Discord bot, armory source and add-on, journal,
// archived characters.

import { useEffect, useRef, type ReactNode } from 'react'
import type { PublicConfig } from '../../shared/types.ts'
import { useCharacters, useConfig, useSettings } from '../api.ts'
import { Button, EmptyState, ErrorBox, Loading, PageHeader } from '../components/ui.tsx'
import { ArchivedCard } from '../features/admin/ArchivedCard.tsx'
import { ArmoryCard } from '../features/admin/ArmoryCard.tsx'
import { AuditCard } from '../features/admin/AuditCard.tsx'
import { DiscordCard } from '../features/admin/DiscordCard.tsx'
import { GuildCard } from '../features/admin/GuildCard.tsx'
import { useAudit } from '../features/admin/hooks.ts'
import { RefreshFailed } from '../features/character/bits.tsx'

const SECTIONS = [
  { id: 'guilde', label: 'Guilde' },
  { id: 'discord', label: 'Discord' },
  { id: 'armurerie', label: 'Armurerie' },
  { id: 'journal', label: 'Journal' },
  { id: 'archives', label: 'Archivés' },
] as const

function Section({ id, children }: { id: (typeof SECTIONS)[number]['id']; children: ReactNode }) {
  return (
    <div id={id} className="scroll-mt-32 sm:scroll-mt-24">
      {children}
    </div>
  )
}

/** Scrolls to #section once the page has its content (links such as /reglages#archives). */
function useHashScroll(ready: boolean) {
  const done = useRef(false)
  useEffect(() => {
    if (!ready || done.current) return
    done.current = true
    let id = ''
    try {
      id = decodeURIComponent(window.location.hash.slice(1))
    } catch {
      return // malformed hash such as "#%E0": nothing to scroll to
    }
    if (id) document.getElementById(id)?.scrollIntoView({ block: 'start' })
  }, [ready])
}

export default function AdminPage() {
  const config = useConfig().data
  if (!config) return null
  if (config.role !== 'officer')
    return (
      <EmptyState title="Réservé aux officiers">
        Les réglages de la guilde sont pour les officiers. Si tu en es un, connecte-toi avec le bouton « Officier » en haut à droite.
      </EmptyState>
    )
  return <OfficerSettings config={config} />
}

function OfficerSettings({ config }: { config: PublicConfig }) {
  const settings = useSettings(true)
  // Same queries as the journal and archive cards (shared cache): the hash scroll waits for
  // them, since they change the height of the page.
  const audit = useAudit()
  const archived = useCharacters({ archived: true })
  useHashScroll(!settings.isPending && !audit.isPending && !archived.isPending)

  return (
    <>
      <PageHeader title="Réglages" subtitle="Guilde, bot Discord, armurerie et journal des actions." />
      <nav aria-label="Sections des réglages" className="-mt-2 mb-6 flex flex-wrap gap-2">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            className="rounded-md border border-line-strong bg-surface-2 px-3 py-1.5 text-sm text-ink-muted transition-colors hover:border-gold/50 hover:text-ink"
          >
            {s.label}
          </a>
        ))}
      </nav>

      <div className="flex flex-col gap-6">
        {settings.isPending ? (
          <Loading label="Chargement des réglages…" />
        ) : !settings.data ? (
          <div className="flex flex-col items-start gap-3">
            <ErrorBox error={settings.error ?? new Error('Réglages indisponibles')} />
            <Button size="sm" onClick={() => void settings.refetch()} loading={settings.isFetching}>
              Réessayer
            </Button>
          </div>
        ) : (
          <>
            {/* A failed refetch keeps the forms (and what is being typed) on screen. */}
            <RefreshFailed error={settings.error} onRetry={() => void settings.refetch()} retrying={settings.isFetching} />
            <Section id="guilde">
              <GuildCard settings={settings.data} armory={config.armory} />
            </Section>
            <Section id="discord">
              <DiscordCard settings={settings.data} discord={config.discord} />
            </Section>
          </>
        )}
        <Section id="armurerie">
          <ArmoryCard armory={config.armory} />
        </Section>
        <Section id="journal">
          <AuditCard />
        </Section>
        <Section id="archives">
          <ArchivedCard />
        </Section>
      </div>
    </>
  )
}
