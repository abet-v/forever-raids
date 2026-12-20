// The two tabs of the availability page: a raid week (yours, the guild's count per slot, the
// calendar of every player) and the usual rhythm, for planning the weeks after the holidays.

import { useMemo, useState, type ReactNode } from 'react'
import { useLocation } from 'wouter'
import { useQueryClient } from '@tanstack/react-query'
import { qk, useAvailability, useCharacters, useConfig, useIsOfficer, usePreferences, useRaids } from '../../api.ts'
import { Button, Card, ErrorBox, Loading, Modal } from '../../components/ui.tsx'
import { CharacterName, WowIcon } from '../../components/wow.tsx'
import { setMe, useMe } from '../../lib/identity.ts'
import { NIGHTS_CHOICES, PREFERENCE_INSTANCES, raidDayOf, slotDay, slotKind } from '../../../shared/availability.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import type { Character } from '../../../shared/types.ts'
import { AddCharacterModal } from '../character/AddCharacterModal.tsx'
import { CharacterPickerView, useCharacterPicker } from '../character/CharacterPicker.tsx'
import { RefreshError } from '../raid/RaidBits.tsx'
import { RaidForm } from '../raid/RaidForm.tsx'
import { PreferencesEditor, WeekEditor } from './editors.tsx'
import { Comments, GuildCalendar, MissingPlayers } from './GuildCalendar.tsx'
import { BestSlots, SlotDetail, SlotGrid } from './Summary.tsx'
import { SLOT_HOURS, bestSlots, raidsBySlot, slotStartInput, summarize, weekDays, weekdays, type DayInfo } from './week.ts'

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
  children,
}: {
  days: readonly DayInfo[]
  answers: Parameters<typeof SlotDetail>[0]['answers']
  title: string
  subtitle: ReactNode
  raids?: ReturnType<typeof raidsBySlot>
  onCreateRaid?: (index: number) => void
  children?: ReactNode
}) {
  const summary = useMemo(() => summarize(answers), [answers])
  const [picked, setPicked] = useState<number | null>(null)
  const selected = picked ?? bestSlots(summary, 1)[0]?.index ?? null
  return (
    <Card title={title} subtitle={subtitle} bodyClassName="flex flex-col gap-4 p-4 sm:p-5">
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
// a raid week

export function WeekTab({ week, current }: { week: string; current: string }) {
  const tz = useConfig().data?.timeZone ?? 'Europe/Paris'
  const officer = useIsOfficer()
  const [, navigate] = useLocation()
  const availability = useAvailability(week)
  const prefs = usePreferences()
  const raidsQuery = useRaids('all')
  const { me, resolving } = useMeCharacter()
  const [editing, setEditing] = useState<Character | null>(null)
  const [raidStart, setRaidStart] = useState<string | null>(null)

  const days = useMemo(() => weekDays(week), [week])
  const answers = useMemo(() => availability.data?.answers ?? [], [availability.data])
  const summary = useMemo(() => summarize(answers), [answers])
  const raids = useMemo(() => raidsBySlot(raidsQuery.data ?? [], week, tz), [raidsQuery.data, week, tz])
  const today = week === current ? raidDayOf(Date.now(), tz).day : null
  const finished = week < current
  const answerOf = (id: number) => answers.find((a) => a.characterId === id) ?? null
  const usualOf = (id: number) => prefs.data?.answers.find((p) => p.characterId === id)?.slots ?? null
  // The data on screen may still be the previous week's while the new one loads.
  const current_ = availability.data?.week === week

  if (!availability.data)
    return availability.isError ? <ErrorBox error={availability.error} /> : <Loading label="Chargement des dispos…" />

  return (
    <div className="flex flex-col gap-5">
      {availability.isError && <RefreshError error={availability.error} onRetry={() => void availability.refetch()} />}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]">
        <Card title="Tes dispos" actions={me && <NotYou />} bodyClassName="flex flex-col gap-3 p-4 sm:p-5">
          {resolving ? (
            <Loading label="On retrouve ton perso…" />
          ) : !me ? (
            <Identify what="donner tes dispos" />
          ) : finished ? (
            <p className="text-sm text-ink-muted">Cette semaine est finie.</p>
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2 text-sm text-ink-muted">
                Pour <CharacterName character={me} isStatic />
              </div>
              <SlotHoursHint />
              {current_ && (
                <WeekEditor
                  key={`${week}:${me.id}`}
                  week={week}
                  days={days}
                  character={me}
                  answer={answerOf(me.id)}
                  usual={usualOf(me.id)}
                  actingAs={me}
                />
              )}
            </>
          )}
        </Card>
        <GuildSummary
          days={days}
          answers={answers}
          title="La guilde"
          subtitle={`${answers.length} ${answers.length > 1 ? 'réponses' : 'réponse'} · touche un créneau pour voir qui vient`}
          raids={raids}
          onCreateRaid={officer && !finished ? (i) => setRaidStart(slotStartInput(days[slotDay(i)]!.date!, slotKind(i))) : undefined}
        />
      </div>

      <Card title="Calendrier de la guilde" subtitle="Chaque joueur, jour par jour, l’après-midi (A) et le soir (S)." bodyClassName="flex flex-col gap-5 p-4 sm:p-5">
        {answers.length > 0 ? (
          <GuildCalendar
            days={days}
            answers={answers}
            summary={summary}
            raids={raids}
            today={today}
            meId={me?.id}
            onEdit={officer && !finished ? setEditing : undefined}
          />
        ) : (
          <p className="text-sm text-ink-faint">Le calendrier se remplit au fil des réponses.</p>
        )}
        <MissingPlayers characters={availability.data.missing} onEdit={officer && !finished ? setEditing : undefined}>
          {officer ? ' · touche un nom pour remplir à sa place' : ' parmi ceux qui ont raidé ces dernières semaines'}
        </MissingPlayers>
        <Comments answers={answers} />
      </Card>

      {officer && (
        <Modal open={editing != null} onClose={() => setEditing(null)} title={editing ? `Dispos de ${editing.name}` : 'Dispos'}>
          {editing && (
            <div className="flex flex-col gap-3">
              <SlotHoursHint />
              <WeekEditor
                key={`${week}:${editing.id}`}
                week={week}
                days={days}
                character={editing}
                answer={answerOf(editing.id)}
                usual={usualOf(editing.id)}
                actingAs={me}
              />
            </div>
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
