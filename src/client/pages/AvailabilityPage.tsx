// Availability page (/dispos): each player says when they can raid, afternoons and evenings, in
// the next two raid weeks at once (a raid week runs from one Wednesday 05:00 reset to the next),
// and the whole guild shows in one calendar per week. A second tab holds everyone's usual rhythm.
// During the holidays it wears its Christmas look (FESTIVE_SEASONS).

import { useMemo } from 'react'
import { useLocation, useParams, useSearchParams } from 'wouter'
import { useConfig } from '../api.ts'
import { Button, clsx, PageHeader, Tabs } from '../components/ui.tsx'
import { MAX_WEEKS_AHEAD, addWeeks, isWeekKey, raidWeekOf } from '../../shared/availability.ts'
import { FestiveBanner, Snowfall, weekLook } from '../features/availability/Festive.tsx'
import { PreferencesTab, WeeksTab, weekAnchor } from '../features/availability/tabs.tsx'
import {
  WINDOW_WEEKS,
  defaultFirstWeek,
  holidayWeekKind,
  isFestive,
  weekRange,
  weekTitle,
  windowWeeks,
} from '../features/availability/week.ts'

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

/**
 * The weeks shown, each a chip in its colours that leads to its section, and a step of one week
 * back or forward for those who look further.
 */
function WindowBar({ weeks, current, onChange }: { weeks: readonly string[]; current: string; onChange: (first: string) => void }) {
  const first = weeks[0]!
  const lastFirst = addWeeks(current, MAX_WEEKS_AHEAD - (WINDOW_WEEKS - 1))
  return (
    <nav
      aria-label="Semaines affichées"
      className="flex items-center gap-2 rounded-card border border-line bg-surface/90 px-2 py-2 shadow-lg shadow-black/20 sm:px-3"
    >
      <Button variant="ghost" size="sm" onClick={() => onChange(addWeeks(first, -1))} disabled={first <= current} aria-label="Une semaine plus tôt">
        <Chevron side="left" />
      </Button>
      <div className="flex min-w-0 flex-1 flex-wrap items-center justify-center gap-2" aria-live="polite">
        {weeks.map((week) => {
          const look = weekLook(holidayWeekKind(week))
          return (
            <a
              key={week}
              href={`#${weekAnchor(week)}`}
              className={clsx('inline-flex min-w-0 items-center gap-2 rounded-lg border px-3 py-1.5 transition-colors', look.chip)}
            >
              {look.icon('h-6 w-7 shrink-0')}
              <span className="min-w-0 text-left leading-tight">
                <span className={clsx('block font-display text-sm font-semibold tracking-wide', look.name)}>{weekTitle(week, current)}</span>
                <span className="block text-xs text-ink-muted">{weekRange(week)}</span>
              </span>
            </a>
          )
        })}
      </div>
      <Button variant="ghost" size="sm" onClick={() => onChange(addWeeks(first, 1))} disabled={first >= lastFirst} aria-label="Une semaine plus tard">
        <Chevron side="right" />
      </Button>
    </nav>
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
  // `?semaine=` holds the first week shown, when someone stepped away from the default ones.
  const fallback = defaultFirstWeek(current)
  const asked = search.get('semaine')
  const lastFirst = addWeeks(current, MAX_WEEKS_AHEAD - (WINDOW_WEEKS - 1))
  const first = isWeekKey(asked) && asked >= current && asked <= lastFirst ? asked : fallback
  const weeks = useMemo(() => windowWeeks(first), [first])
  const tab: TabKey = params.tab === 'preferences' ? 'preferences' : 'semaine'
  const festive = isFestive(now)

  const changeFirst = (next: string) =>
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
        onChange={(key) => navigate(key === 'semaine' ? `/dispos${first === fallback ? '' : `?semaine=${first}`}` : '/dispos/preferences')}
      />
      {tab === 'semaine' ? (
        <div className="flex flex-col gap-5">
          <WindowBar weeks={weeks} current={current} onChange={changeFirst} />
          <WeeksTab weeks={weeks} current={current} />
        </div>
      ) : (
        <PreferencesTab />
      )}
    </>
  )
}
