// The two tabs of the availability page: the raid weeks shown together (yours, the guild's count
// per slot, the calendar of every player) and the usual rhythm, for planning the weeks after the
// holidays.

import { useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'wouter'
import { useQueryClient } from '@tanstack/react-query'
import { qk, useAvailability, useCharacters, useConfig, useIsOfficer, usePreferences, useRaids } from '../../api.ts'
import { Button, Card, clsx, ErrorBox, Loading, Modal } from '../../components/ui.tsx'
import { CharacterName, WowIcon } from '../../components/wow.tsx'
import { setMe, useMe } from '../../lib/identity.ts'
import { NIGHTS_CHOICES, PREFERENCE_INSTANCES, raidDayOf, slotDay, slotKind, type SlotAnswer } from '../../../shared/availability.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import type { Character } from '../../../shared/types.ts'
import { AddCharacterModal } from '../character/AddCharacterModal.tsx'
import { CharacterPickerView, useCharacterPicker } from '../character/CharacterPicker.tsx'
import { RefreshError } from '../raid/RaidBits.tsx'
import { RaidForm } from '../raid/RaidForm.tsx'
import { PreferencesEditor, WeekEditor } from './editors.tsx'
import { weekLook } from './Festive.tsx'
import { Comments, GuildCalendar, MissingPlayers } from './GuildCalendar.tsx'
import { BestSlots, SlotDetail, SlotGrid } from './Summary.tsx'
import { pluralize } from '../../lib/format.ts'
import {
  SLOT_HOURS,
  bestSlots,
  holidayWeekKind,
  holidayWeekName,
  raidsBySlot,
  relativeWeek,
  slotStartInput,
  summarize,
  weekDays,
  weekRange,
  weekShortTitle,
  weekSpan,
  weekTitle,
  weekdays,
  type DayInfo,
} from './week.ts'

/** The visitor's character, from "Qui es-tu ?" (remembered on this device). */
function useMeCharacter(): { me: Character | null; resolving: boolean } {
  const meId = useMe()
  const characters = useCharacters()
  const me = characters.data?.find((c) => c.id === meId) ?? null
  return { me, resolving: meId != null && me == null && characters.isPending }
}

/** "Choose your character": roster search, or add a character that is not on the site yet. */
function Identify({ what }: { what: string }) {
  const qc = useQueryClient()
  const [adding, setAdding] = useState(false)
  const picker = useCharacterPicker({
    onRosterPick: (s) => {
      setMe(s.characterId)
      return true
    },
  })
  return (
    <div className="flex flex-col gap-3">
      <p className="text-sm text-ink-muted">Choisis ton perso pour {what}. Le site s’en souviendra sur cet appareil.</p>
      <CharacterPickerView
        picker={picker}
        label="Ton perso"
        placeholder="Prénom ou nom de ton perso"
        rosterOnly
        existing={(c) => (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-muted">C’est ton perso ?</p>
            <Button variant="primary" size="sm" onClick={() => setMe(c.id)}>
              C’est moi
            </Button>
          </div>
        )}
      />
      <p className="text-sm text-ink-muted">
        Pas encore dans le roster ?{' '}
        <button type="button" onClick={() => setAdding(true)} className="rounded text-gold underline-offset-4 hover:underline">
          Ajoute ton perso
        </button>
      </p>
      <AddCharacterModal
        open={adding}
        onClose={() => setAdding(false)}
        onCreated={(c) => {
          setMe(c.id)
          void qc.invalidateQueries({ queryKey: qk.charactersAll })
        }}
      />
    </div>
  )
}

/** "Ce n’est pas toi ?" in a card header. */
function NotYou() {
  return (
    <button type="button" onClick={() => setMe(null)} className="rounded text-sm text-gold underline-offset-4 hover:underline">
      Ce n’est pas toi ?
    </button>
  )
}

function SlotHoursHint() {
  return (
    <p className="text-xs text-ink-faint">
      Aprem : {SLOT_HOURS.afternoon} · Soir : {SLOT_HOURS.evening}. Touche une case pour passer de « Pas dispo » à « Dispo », puis « Peut-être ».
    </p>
  )
}

/** The guild's count per slot and who comes in the one picked (the fullest by default). */
function GuildSummary({
  days,
  answers,
  title,
  subtitle,
  raids,
  onCreateRaid,
  className,
  children,
}: {
  days: readonly DayInfo[]
  answers: Parameters<typeof SlotDetail>[0]['answers']
  title: ReactNode
  subtitle: ReactNode
  className?: string
  raids?: ReturnType<typeof raidsBySlot>
  onCreateRaid?: (index: number) => void
  children?: ReactNode
}) {
  const summary = useMemo(() => summarize(answers), [answers])
  const [picked, setPicked] = useState<number | null>(null)
  const selected = picked ?? bestSlots(summary, 1)[0]?.index ?? null
  return (
    <Card title={title} subtitle={subtitle} className={className} bodyClassName="flex flex-col gap-4 p-4 sm:p-5">
      {answers.length === 0 ? (
        <p className="text-sm text-ink-faint">Personne n’a encore répondu.</p>
      ) : (
        <>
          <BestSlots days={days} summary={summary} onSelect={setPicked} />
          <SlotGrid days={days} summary={summary} selected={selected} onSelect={setPicked} raids={raids} />
          {selected != null && (
            <SlotDetail
              day={days[slotDay(selected)]!}
              index={selected}
              summary={summary[selected]!}
              answers={answers}
              raids={raids?.get(selected)}
              onCreateRaid={onCreateRaid ? () => onCreateRaid(selected) : undefined}
            />
          )}
        </>
      )}
      {children}
    </Card>
  )
}

// ---------------------------------------------------------------------------
// the raid weeks shown together

/** One week's answers and the raids already planned in it; `ready` once the data is that week's. */
function useWeek(week: string) {
  const tz = useConfig().data?.timeZone ?? 'Europe/Paris'
  const availability = useAvailability(week)
  const raidsQuery = useRaids('all')
  // While another week loads, the query may still hold the previous one's answers.
  const ready = availability.data?.week === week
  const days = useMemo(() => weekDays(week), [week])
  const answers = useMemo(() => (ready ? (availability.data?.answers ?? []) : []), [ready, availability.data])
  const raids = useMemo(() => raidsBySlot(raidsQuery.data ?? [], week, tz), [raidsQuery.data, week, tz])
  return { availability, ready, days, answers, raids, tz }
}

/** Anchor of a week's section, for the chips at the top of the page. */
export const weekAnchor = (week: string) => `semaine-${week}`

/** "Semaine de Noël" over "Semaine prochaine · du mercredi au mardi, 23 – 29 déc.". */
function WeekHeading({ week, current }: { week: string; current: string }) {
  const holiday = holidayWeekName(week)
  const look = weekLook(holidayWeekKind(week))
  return (
    <div>
      <h3 className={clsx('font-display text-base font-semibold tracking-wide', look.name)}>{weekTitle(week, current)}</h3>
      <p className="text-xs text-ink-muted">
        {holiday ? `${relativeWeek(week, current)} · ` : ''}du mercredi au mardi, {weekRange(week)}
      </p>
    </div>
  )
}

/** The head of a week's section: its name in its colours, its dates, its holidays. */
function WeekBanner({ week, current, id }: { week: string; current: string; id: string }) {
  const kind = holidayWeekKind(week)
  const look = weekLook(kind)
  const holidays = weekDays(week).filter((d) => d.holiday)
  return (
    <header className={clsx('flex items-center gap-3 rounded-card border border-l-4 border-line px-4 py-3 shadow-lg shadow-black/20 sm:px-5', look.banner)}>
      {look.icon('h-10 w-11 shrink-0')}
      <div className="min-w-0 flex-1">
        <h2 id={id} className={clsx('font-display text-xl font-semibold tracking-wide sm:text-2xl', look.name)}>
          {weekTitle(week, current)}
        </h2>
        <p className="text-sm text-ink-muted">
          {kind ? `${relativeWeek(week, current)} · ` : ''}
          {weekSpan(week)}
        </p>
        {holidays.length > 0 && (
          <p className={clsx('mt-0.5 text-sm', look.name)}>
            {holidays.map((d) => `${d.holiday} ${d.short}\u00a0${d.number}`).join(' · ')}
          </p>
        )}
      </div>
    </header>
  )
}

/** A card title followed by the week it is about, in the week's colour: "La guilde · Noël". */
function weekCardTitle(label: string, week: string, current: string): ReactNode {
  const look = weekLook(holidayWeekKind(week))
  return (
    <>
      {label} <span className={look.name}>· {weekShortTitle(week, current)}</span>
    </>
  )
}

function WeekLoading({ availability }: { availability: ReturnType<typeof useAvailability> }) {
  return availability.isError && !availability.data ? (
    <ErrorBox error={availability.error} />
  ) : (
    <Loading label="Chargement des dispos…" />
  )
}

/** The visitor's answer for one week. */
function MyWeek({ week, current, me, usual }: { week: string; current: string; me: Character; usual: readonly SlotAnswer[] | null }) {
  const { availability, ready, days, answers } = useWeek(week)
  if (week < current) return <p className="text-sm text-ink-muted">Cette semaine est finie.</p>
  if (!ready) return <WeekLoading availability={availability} />
  return (
    <WeekEditor
      key={`${week}:${me.id}`}
      week={week}
      days={days}
      character={me}
      answer={answers.find((a) => a.characterId === me.id) ?? null}
      usual={usual}
      actingAs={me}
    />
  )
}

/** The guild's count per slot for one week; officers create a raid from a slot. */
function GuildWeekSummary({ week, current, onCreateRaid }: { week: string; current: string; onCreateRaid?: (start: string) => void }) {
  const { availability, ready, days, answers, raids } = useWeek(week)
  const title = weekCardTitle('La guilde', week, current)
  const edge = weekLook(holidayWeekKind(week)).card
  if (!ready)
    return (
      <Card title={title} className={edge} bodyClassName="p-4 sm:p-5">
        <WeekLoading availability={availability} />
      </Card>
    )
  return (
    <GuildSummary
      key={week}
      days={days}
      answers={answers}
      title={title}
      className={edge}
      subtitle={`${pluralize(answers.length, 'réponse', 'réponses')} · touche un créneau pour voir qui vient`}
      raids={raids}
      onCreateRaid={
        onCreateRaid && week >= current ? (i) => onCreateRaid(slotStartInput(days[slotDay(i)]!.date!, slotKind(i))) : undefined
      }
    >
      {availability.isError && <RefreshError error={availability.error} onRetry={() => void availability.refetch()} />}
    </GuildSummary>
  )
}

/** Every player's answer for one week, those who raid and gave none, and the players' words. */
function GuildWeekCalendar({
  week,
  current,
  meId,
  onEdit,
}: {
  week: string
  current: string
  meId?: number | null
  onEdit?: (character: Character, week: string) => void
}) {
  const { availability, ready, days, answers, raids, tz } = useWeek(week)
  const summary = useMemo(() => summarize(answers), [answers])
  const edit = onEdit && week >= current ? (character: Character) => onEdit(character, week) : undefined
  return (
    <Card
      title={weekCardTitle('Calendrier de la guilde', week, current)}
      subtitle="Chaque joueur, jour par jour, l’après-midi (A) et le soir (S)."
      className={weekLook(holidayWeekKind(week)).card}
      bodyClassName="flex flex-col gap-5 p-4 sm:p-5"
    >
      {!ready ? (
        <WeekLoading availability={availability} />
      ) : (
        <>
          {answers.length > 0 ? (
            <GuildCalendar
              days={days}
              answers={answers}
              summary={summary}
              raids={raids}
              today={week === current ? raidDayOf(Date.now(), tz).day : null}
              meId={meId}
              onEdit={edit}
            />
          ) : (
            <p className="text-sm text-ink-faint">Le calendrier se remplit au fil des réponses.</p>
          )}
          <MissingPlayers characters={availability.data?.missing ?? []} onEdit={edit}>
            {edit ? ' · touche un nom pour remplir à sa place' : ' parmi ceux qui ont raidé ces dernières semaines'}
          </MissingPlayers>
          <Comments answers={answers} />
        </>
      )}
    </Card>
  )
}

/** An officer filling in another player's week. */
function EditWeek({
  week,
  current,
  character,
  actingAs,
  usual,
}: {
  week: string
  current: string
  character: Character
  actingAs: Character | null
  usual: readonly SlotAnswer[] | null
}) {
  const { availability, ready, days, answers } = useWeek(week)
  return (
    <div className="flex flex-col gap-3">
      <WeekHeading week={week} current={current} />
      <SlotHoursHint />
      {ready ? (
        <WeekEditor
          key={`${week}:${character.id}`}
          week={week}
          days={days}
          character={character}
          answer={answers.find((a) => a.characterId === character.id) ?? null}
          usual={usual}
          actingAs={actingAs}
        />
      ) : (
        <WeekLoading availability={availability} />
      )}
    </div>
  )
}

/**
 * The weeks shown together (WINDOW_WEEKS), one section each, so they never mix: the week's
 * banner, the visitor's answer beside the guild's count per slot, then the calendar of every
 * player. Each section wears its week's colours down to the edge of its cards.
 */
export function WeeksTab({ weeks, current }: { weeks: readonly string[]; current: string }) {
  const officer = useIsOfficer()
  const [, navigate] = useLocation()
  const prefs = usePreferences()
  const { me, resolving } = useMeCharacter()
  const [editing, setEditing] = useState<{ character: Character; week: string } | null>(null)
  const [raidStart, setRaidStart] = useState<string | null>(null)
  const usualOf = (id: number) => prefs.data?.answers.find((p) => p.characterId === id)?.slots ?? null

  return (
    <div className="flex flex-col gap-10">
      {weeks.map((week, n) => {
        const id = weekAnchor(week)
        return (
          <section key={week} id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-40 flex-col gap-5 sm:scroll-mt-20">
            <WeekBanner week={week} current={current} id={`${id}-title`} />
            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
              <Card
                title={weekCardTitle('Tes dispos', week, current)}
                actions={me && n === 0 && <NotYou />}
                className={weekLook(holidayWeekKind(week)).card}
                bodyClassName="flex flex-col gap-3 p-4 sm:p-5"
              >
                {resolving ? (
                  <Loading label="On retrouve ton perso…" />
                ) : !me ? (
                  n === 0 ? (
                    <Identify what="donner tes dispos" />
                  ) : (
                    <p className="text-sm text-ink-muted">Choisis d’abord ton perso, plus haut.</p>
                  )
                ) : (
                  <>
                    <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                      Pour <CharacterName character={me} isStatic />
                    </div>
                    {n === 0 && <SlotHoursHint />}
                    <MyWeek week={week} current={current} me={me} usual={usualOf(me.id)} />
                  </>
                )}
              </Card>
              <GuildWeekSummary week={week} current={current} onCreateRaid={officer ? setRaidStart : undefined} />
            </div>
            <GuildWeekCalendar
              week={week}
              current={current}
              meId={me?.id}
              onEdit={officer ? (character, w) => setEditing({ character, week: w }) : undefined}
            />
          </section>
        )
      })}

      {officer && (
        <Modal open={editing != null} onClose={() => setEditing(null)} title={editing ? `Dispos de ${editing.character.name}` : 'Dispos'}>
          {editing && (
            <EditWeek
              week={editing.week}
              current={current}
              character={editing.character}
              actingAs={me}
              usual={usualOf(editing.character.id)}
            />
          )}
        </Modal>
      )}
      {officer && (
        <RaidForm
          open={raidStart != null}
          start={raidStart}
          onClose={() => setRaidStart(null)}
          onSaved={(raid) => navigate(`/raids/${raid.id}`)}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// the usual rhythm

/** How many nights a week, and which raids, the guild wants. */
function Wishes({ answers }: { answers: { nights: number | null; instances: readonly string[] }[] }) {
  const nights = NIGHTS_CHOICES.map((n, i) => ({
    label: i === NIGHTS_CHOICES.length - 1 ? `${n} et +` : n === 1 ? '1 soir' : `${n} soirs`,
    count: answers.filter((a) => a.nights === n).length,
  }))
  const raids = PREFERENCE_INSTANCES.map((key) => ({ key, count: answers.filter((a) => a.instances.includes(key)).length }))
  const max = Math.max(1, ...nights.map((n) => n.count), ...raids.map((r) => r.count))
  const bar = (count: number) => (
    <span className="h-2 rounded-r-sm bg-[#d28e05]" style={{ width: `${(count / max) * 100}%`, minWidth: count > 0 ? 4 : 0 }} />
  )
  return (
    <div className="grid gap-5 border-t border-line pt-4 sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold text-ink">Soirs par semaine</p>
        {nights.map((n) => (
          <div key={n.label} className="grid grid-cols-[4.5rem_minmax(0,1fr)_1.5rem] items-center gap-2 text-sm">
            <span className="text-ink-muted">{n.label}</span>
            <span className="flex h-2 items-center">{bar(n.count)}</span>
            <span className="text-right text-ink tabular">{n.count}</span>
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="text-sm font-semibold text-ink">Les raids qui tentent</p>
        {raids.map((r) => (
          <div key={r.key} className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)_1.5rem] items-center gap-2 text-sm">
            <span className="inline-flex min-w-0 items-center gap-1.5 text-ink-muted">
              <WowIcon name={RAIDS[r.key]?.icon} size="xs" />
              <span className="truncate">{RAIDS[r.key]?.short}</span>
            </span>
            <span className="flex h-2 items-center">{bar(r.count)}</span>
            <span className="text-right text-ink tabular">{r.count}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

export function PreferencesTab() {
  const officer = useIsOfficer()
  const prefs = usePreferences()
  const { me, resolving } = useMeCharacter()
  const [editing, setEditing] = useState<Character | null>(null)
  const days = useMemo(() => weekdays(), [])
  const answers = useMemo(() => prefs.data?.answers ?? [], [prefs.data])
  const summary = useMemo(() => summarize(answers), [answers])
  const prefsOf = (id: number) => answers.find((a) => a.characterId === id) ?? null

  if (!prefs.data) return prefs.isError ? <ErrorBox error={prefs.error} /> : <Loading label="Chargement des préférences…" />

  return (
    <div className="flex flex-col gap-5">
      {prefs.isError && <RefreshError error={prefs.error} onRetry={() => void prefs.refetch()} />}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <Card
          title="Ton rythme habituel"
          subtitle="Pour caler les soirs de raid d’après les fêtes."
          actions={me && <NotYou />}
          bodyClassName="flex flex-col gap-3 p-4 sm:p-5"
        >
          {resolving ? (
            <Loading label="On retrouve ton perso…" />
          ) : !me ? (
            <Identify what="donner tes préférences" />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                Pour <CharacterName character={me} isStatic />
              </div>
              <SlotHoursHint />
              <PreferencesEditor key={me.id} days={days} character={me} prefs={prefsOf(me.id)} actingAs={me} />
            </>
          )}
        </Card>
        <GuildSummary
          days={days}
          answers={answers}
          title="La guilde, en temps normal"
          subtitle={`${answers.length} ${answers.length > 1 ? 'réponses' : 'réponse'} · touche un créneau pour voir qui vient`}
        >
          {answers.length > 0 && <Wishes answers={answers} />}
        </GuildSummary>
      </div>

      <Card title="Le rythme de chacun" subtitle="Chaque joueur, du mercredi au mardi, l’après-midi (A) et le soir (S)." bodyClassName="flex flex-col gap-5 p-4 sm:p-5">
        {answers.length > 0 ? (
          <GuildCalendar days={days} answers={answers} summary={summary} meId={me?.id} onEdit={officer ? setEditing : undefined} />
        ) : (
          <p className="text-sm text-ink-faint">Le tableau se remplit au fil des réponses.</p>
        )}
        <MissingPlayers characters={prefs.data.missing} onEdit={officer ? setEditing : undefined}>
          {officer ? ' · touche un nom pour remplir à sa place' : ' parmi ceux qui ont raidé ces dernières semaines'}
        </MissingPlayers>
        <Comments answers={answers} />
      </Card>

      {officer && (
        <Modal open={editing != null} onClose={() => setEditing(null)} title={editing ? `Préférences de ${editing.name}` : 'Préférences'}>
          {editing && (
            <div className="flex flex-col gap-3">
              <SlotHoursHint />
              <PreferencesEditor key={editing.id} days={days} character={editing} prefs={prefsOf(editing.id)} actingAs={me} />
            </div>
          )}
        </Modal>
      )}
    </div>
  )
}
