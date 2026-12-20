// Availability page (/dispos): each player says when they can raid in a raid week (from one
// Wednesday 05:00 reset to the next), afternoons and evenings, and the whole guild shows in one
// calendar. A second tab holds everyone's usual rhythm. During the holidays it wears its
// Christmas look (FESTIVE_SEASONS).

import { useMemo } from 'react'
import { useLocation, useParams, useSearchParams } from 'wouter'
import { useConfig } from '../api.ts'
import { Button, PageHeader, Tabs } from '../components/ui.tsx'
import { MAX_WEEKS_AHEAD, addWeeks, isWeekKey, raidWeekOf } from '../../shared/availability.ts'
import { FestiveBanner, Snowfall } from '../features/availability/Festive.tsx'
import { PreferencesTab, WeekTab } from '../features/availability/tabs.tsx'
import { holidayWeekName, isFestive, relativeWeek, weekRange } from '../features/availability/week.ts'

type TabKey = 'semaine' | 'preferences'

function Chevron({ side }: { side: 'left' | 'right' }) {
  return (
    <svg viewBox="0 0 20 20" className="size-4" aria-hidden="true" focusable="false">
      <path
        d={side === 'left' ? 'M12.5 4.5 7 10l5.5 5.5' : 'M7.5 4.5 13 10l-5.5 5.5'}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/** Previous and next week around the name of the week shown. */
function WeekBar({ week, current, onChange }: { week: string; current: string; onChange: (week: string) => void }) {
  const last = addWeeks(current, MAX_WEEKS_AHEAD)
  const relative = relativeWeek(week, current)
  const holiday = holidayWeekName(week)
  return (
    <div className="flex items-center gap-2 rounded-card border border-line bg-surface/90 px-2 py-2 shadow-lg shadow-black/20 sm:px-3">
      <Button variant="ghost" size="sm" onClick={() => onChange(addWeeks(week, -1))} disabled={week <= current} aria-label="Semaine précédente">
        <Chevron side="left" />
      </Button>
      <div className="min-w-0 flex-1 text-center" aria-live="polite">
        <p className="font-display text-base font-semibold tracking-wide text-gold">{holiday ?? relative}</p>
        <p className="text-sm text-ink-muted">
          {holiday ? `${relative} · ` : ''}du mercredi au mardi, {weekRange(week)}
        </p>
      </div>
      <Button variant="ghost" size="sm" onClick={() => onChange(addWeeks(week, 1))} disabled={week >= last} aria-label="Semaine suivante">
        <Chevron side="right" />
      </Button>
    </div>
  )
}

export default function AvailabilityPage() {
  const params = useParams<{ tab?: string }>()
  const [, navigate] = useLocation()
  const [search, setSearch] = useSearchParams()
  const tz = useConfig().data?.timeZone ?? 'Europe/Paris'
  // Read once: the page does not jump to another week while it is open.
  const now = useMemo(() => Date.now(), [])
  const current = raidWeekOf(now, tz)
  const fallback = addWeeks(current, 1)
  const asked = search.get('semaine')
  const week = isWeekKey(asked) && asked >= current && asked <= addWeeks(current, MAX_WEEKS_AHEAD) ? asked : fallback
  const tab: TabKey = params.tab === 'preferences' ? 'preferences' : 'semaine'
  const festive = isFestive(now)

  const changeWeek = (next: string) =>
    setSearch(
      (prev) => {
        const out = new URLSearchParams(prev)
        if (next === fallback) out.delete('semaine')
        else out.set('semaine', next)
        return out
      },
      { replace: true },
    )

  const subtitle =
    tab === 'semaine'
      ? 'Dis quand tu peux raider : les officiers calent les raids d’après la guilde. La semaine de raid va du reset du mercredi (5\u00a0h) au mardi soir.'
      : 'Tes soirs de raid en temps normal, pour caler le rythme de la guilde après les fêtes.'

  return (
    <>
      {festive && <Snowfall />}
      {festive ? (
        <FestiveBanner title="Dispos des fêtes" subtitle={<p>Joyeux Noël ! {subtitle}</p>} />
      ) : (
        <PageHeader title="Dispos" subtitle={subtitle} />
      )}
      <Tabs<TabKey>
        className="mb-5"
        items={[
          { key: 'semaine', label: 'Calendrier' },
          { key: 'preferences', label: 'Préférences' },
        ]}
        value={tab}
        onChange={(key) => navigate(key === 'semaine' ? `/dispos${week === fallback ? '' : `?semaine=${week}`}` : '/dispos/preferences')}
      />
      {tab === 'semaine' ? (
        <div className="flex flex-col gap-5">
          <WeekBar week={week} current={current} onChange={changeWeek} />
          <WeekTab week={week} current={current} />
        </div>
      ) : (
        <PreferencesTab />
      )}
    </>
  )
}
