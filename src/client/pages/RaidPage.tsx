// Raid page: header with the officer actions, then tabs kept in the URL:
// /raids/:id/inscriptions, /compo, /groupes, /strat, /recap, /butin. /raids/:id shows the raid's
// default tab: the sign-ups, or the recap once the raid is done.

import { lazy, Suspense, useEffect } from 'react'
import { Link, useLocation, useParams } from 'wouter'
import { useQueryClient } from '@tanstack/react-query'
import { ApiError, qk, useConfig, useIsOfficer, useRaid, useRaidLoot, useRaidRecap } from '../api.ts'
import { EmptyState, ErrorBox, Loading, Tabs, clsx, type TabItem } from '../components/ui.tsx'
import type { RaidDetail } from '../../shared/types.ts'
import { ArrowLeftIcon } from '../features/raid/icons.tsx'
import { RefreshError } from '../features/raid/RaidBits.tsx'
import { RaidHeader } from '../features/raid/RaidHeader.tsx'
import { isPresentStatus } from '../features/raid/roster.ts'
import { raidPhase } from '../features/raid/schedule.ts'
import { SignupTab } from '../features/raid/SignupTab.tsx'
import { TabBoundary } from '../features/raid/TabBoundary.tsx'
import { canSeeReport, defaultTab, hasStrat, resolveTab, tabHref, type RaidTab } from '../features/raid/tabs.ts'

// The composition and group tabs carry their own heavier code (drag and drop): load on demand.
const CompoTab = lazy(() => import('../features/raid/CompoTab.tsx').then((m) => ({ default: m.CompoTab })))
const GroupsTab = lazy(() => import('../features/raid/GroupsTab.tsx').then((m) => ({ default: m.GroupsTab })))
const RaidLootTab = lazy(() => import('../features/loot/RaidLootTab.tsx').then((m) => ({ default: m.RaidLootTab })))
const StratTab = lazy(() => import('../features/strat/StratTab.tsx').then((m) => ({ default: m.StratTab })))
const RecapTab = lazy(() => import('../features/recap/RecapTab.tsx').then((m) => ({ default: m.RecapTab })))

const TAB_LABELS: Record<RaidTab, string> = {
  inscriptions: 'Inscriptions',
  compo: 'Compo',
  groupes: 'Groupes',
  strat: 'Strat',
  recap: 'Récap',
  butin: 'Butin',
}

export default function RaidPage() {
  const params = useParams<{ id: string; tab?: string }>()
  const id = Number(params.id)
  const valid = Number.isInteger(id) && id > 0
  const raid = useRaid(valid ? id : null)
  const qc = useQueryClient()
  const { refetch } = raid

  // The live "raid deleted" event drops this raid from the cache without telling the page,
  // which would stay up for good. Refetching rebuilds the query: 404, "Raid introuvable".
  useEffect(() => {
    if (!valid) return
    let timer: number | undefined
    const unsubscribe = qc.getQueryCache().subscribe((event) => {
      if (event.type !== 'removed') return
      const [scope, raidId] = event.query.queryKey
      if (scope !== qk.raid(id)[0] || raidId !== id) return
      window.clearTimeout(timer)
      // The live event can beat the DELETE response by a tick: give an officer deleting it from
      // here the time to be sent back to the list, then only refetch if still on this raid.
      timer = window.setTimeout(() => {
        if (window.location.pathname.split('/')[2] === String(id)) void refetch()
      }, 250)
    })
    return () => {
      unsubscribe()
      window.clearTimeout(timer)
    }
  }, [qc, id, valid, refetch])

  if (!valid || (raid.isError && raid.error instanceof ApiError && raid.error.status === 404)) return <RaidNotFound />
  // A failed background refresh (server restarting, phone offline) keeps the raid on screen,
  // with what is being typed in it, and says so.
  if (raid.data)
    return (
      <>
        {raid.isError && <RefreshError error={raid.error} onRetry={() => void refetch()} className="mb-4" />}
        {/* Keyed on the id: local state (open panels, forms) never leaks from one raid to another. */}
        <RaidView key={raid.data.id} raid={raid.data} tabParam={params.tab} />
      </>
    )
  if (raid.isError) return <ErrorBox error={raid.error} />
  return <Loading label="Chargement du raid…" />
}

function RaidNotFound() {
  return (
    <EmptyState
      title="Raid introuvable"
      action={
        <Link href="/" className="rounded text-gold hover:underline">
          Retour aux raids
        </Link>
      }
    >
      Il a peut-être été supprimé, ou le lien est incomplet.
    </EmptyState>
  )
}

function RaidView({ raid, tabParam }: { raid: RaidDetail; tabParam: string | undefined }) {
  const officer = useIsOfficer()
  const guildName = useConfig().data?.guildName
  const [, navigate] = useLocation()
  const reportVisible = canSeeReport(raid, officer)
  const loot = useRaidLoot(raid.id)
  const hasLoot = !!loot.data && (loot.data.awards.length > 0 || loot.data.reserves.length > 0)
  // While the loot loads, a link to the loot tab waits for it instead of falling back.
  const lootVisible = officer || hasLoot || (tabParam === 'butin' && loot.isPending)
  const stratVisible = hasStrat(raid)
  const home = defaultTab(raid, reportVisible)
  const tab = resolveTab(tabParam, reportVisible, lootVisible, stratVisible, home)
  // Asks for the recap while its tab's code downloads, not after.
  useRaidRecap(raid.id, tab === 'recap')
  const present = raid.signups.filter((s) => isPresentStatus(s.status)).length
  const phase = raidPhase(raid)
  const fromHistory = phase === 'done' || phase === 'cancelled' || phase === 'unclosed'

  useEffect(() => {
    const previous = document.title
    document.title = guildName ? `${raid.title} · ${guildName}` : raid.title
    return () => {
      document.title = previous
    }
  }, [raid.title, guildName])

  const items: TabItem<RaidTab>[] = [
    {
      key: 'inscriptions',
      // Same pill as the kit's `count`, but dropped on phones so four tabs fit in 360 px
      // (the roster right below repeats the number).
      label: (
        <>
          {TAB_LABELS.inscriptions}
          <span
            className={clsx(
              'hidden rounded px-1.5 text-xs tabular sm:inline',
              tab === 'inscriptions' ? 'bg-gold/20' : 'bg-surface-3',
            )}
          >
            {present}
          </span>
        </>
      ),
    },
    { key: 'compo', label: TAB_LABELS.compo },
    { key: 'groupes', label: TAB_LABELS.groupes },
  ]
  if (stratVisible) items.push({ key: 'strat', label: TAB_LABELS.strat })
  if (reportVisible) items.push({ key: 'recap', label: TAB_LABELS.recap })
  if (lootVisible) items.push({ key: 'butin', label: TAB_LABELS.butin })

  return (
    <div className="flex flex-col gap-5">
      <Link
        href={fromHistory ? '/historique' : '/'}
        className="inline-flex w-fit items-center gap-1 rounded text-sm text-ink-muted transition-colors hover:text-gold"
      >
        <ArrowLeftIcon />
        {fromHistory ? 'Historique' : 'Tous les raids'}
      </Link>

      <RaidHeader raid={raid} />

      <div>
        <Tabs items={items} value={tab} onChange={(key) => navigate(tabHref(raid.id, key, home))} />
        <div role="tabpanel" aria-label={TAB_LABELS[tab]} className="pt-5">
          <TabBoundary resetKey={tab}>
            <Suspense fallback={<Loading />}>
              {tab === 'inscriptions' && <SignupTab raid={raid} />}
              {tab === 'compo' && <CompoTab raid={raid} />}
              {tab === 'groupes' && <GroupsTab raid={raid} />}
              {tab === 'strat' && <StratTab raid={raid} />}
              {tab === 'recap' && <RecapTab raid={raid} />}
              {tab === 'butin' && <RaidLootTab raid={raid} />}
            </Suspense>
          </TabBoundary>
        </div>
      </div>
    </div>
  )
}
