// What a player fills in: their week (afternoons and evenings, a word for the guild) and their
// usual rhythm. Both save on each click; an officer uses the same forms for another player.

import { useEffect, useId, useRef, useState } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api, qk } from '../../api.ts'
import { Button, Checkbox, ConfirmButton, Input, Segmented, useToast } from '../../components/ui.tsx'
import { WowIcon } from '../../components/wow.tsx'
import { RAIDS } from '../../../shared/game/raids.ts'
import {
  AVAILABILITY_LIMITS,
  NIGHTS_CHOICES,
  PREFERENCE_INSTANCES,
  emptySlots,
  slotKind,
  type RaidPreferences,
  type SlotAnswer,
  type WeekAnswer,
} from '../../../shared/availability.ts'
import type { Character } from '../../../shared/types.ts'
import { actingAsName } from '../raid/roster.ts'
import { useAutosave } from './autosave.ts'
import { SaveStatus, SlotPicker } from './bits.tsx'
import type { DayInfo } from './week.ts'

const sameSlots = (a: readonly SlotAnswer[], b: readonly SlotAnswer[]) => a.length === b.length && a.every((v, i) => v === b[i])

function QuickButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <Button size="sm" variant="ghost" onClick={onClick} className="border-line-strong">
      {children}
    </Button>
  )
}

// ---------------------------------------------------------------------------
// a raid week

interface WeekDraft {
  slots: SlotAnswer[]
  comment: string
}

const weekDraftOf = (answer: WeekAnswer | null): WeekDraft => ({
  slots: answer ? [...answer.slots] : emptySlots(),
  comment: answer?.comment ?? '',
})

/**
 * A player's answer for one week. `actingAs` is who is at the keyboard (the visitor's character),
 * for the journal; `usual` is their usual rhythm, offered as a starting point.
 */
export function WeekEditor({
  week,
  days,
  character,
  answer,
  usual,
  actingAs,
}: {
  week: string
  days: readonly DayInfo[]
  character: Character
  answer: WeekAnswer | null
  usual?: readonly SlotAnswer[] | null
  actingAs: Character | null
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const commentId = useId()
  const who = actingAs ? actingAsName(actingAs) : null
  const [draft, setDraft] = useState<WeekDraft>(() => weekDraftOf(answer))
  const [removing, setRemoving] = useState(false)
  const autosave = useAutosave((value: WeekDraft) =>
    api
      .setAvailability(week, character.id, { slots: value.slots, comment: value.comment.trim() || null, actingAs: who })
      .then(() => qc.invalidateQueries({ queryKey: qk.availability(week) })),
  )
  // What the server has, once nothing of ours is on its way: someone else (an officer) may
  // have changed it, or this page in another tab. A comment being typed stays: it is saved on
  // leaving the field.
  const typing = useRef(false)
  const serverKey = `${answer?.updatedAt ?? 'none'}`
  const lastServerKey = useRef(serverKey)
  useEffect(() => {
    if (serverKey === lastServerKey.current) return
    lastServerKey.current = serverKey
    if (autosave.busy() || autosave.state === 'error') return
    const next = weekDraftOf(answer)
    setDraft((d) => (typing.current ? { ...next, comment: d.comment } : next))
  }, [serverKey, answer, autosave])

  const update = (next: WeekDraft) => {
    setDraft(next)
    autosave.push(next)
  }
  const setSlots = (slots: SlotAnswer[]) => update({ ...draft, slots })
  // Only a changed word is saved: leaving the empty field must not answer for the player.
  const saveComment = () => {
    if ((answer?.comment ?? '') !== draft.comment.trim()) update({ ...draft, comment: draft.comment.trim() })
  }
  const remove = async () => {
    setRemoving(true)
    try {
      await api.clearAvailability(week, character.id, who)
      setDraft(weekDraftOf(null))
      await qc.invalidateQueries({ queryKey: qk.availability(week) })
    } catch (err) {
      toast.error(err)
    } finally {
      setRemoving(false)
    }
  }

  const answered = answer != null || autosave.state === 'saved'
  const own = actingAs?.id === character.id
  const evenings = draft.slots.map((s, i) => (slotKind(i) === 'evening' ? 'yes' : s))
  return (
    <div className="flex flex-col gap-3">
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-2">
        {answered ? (
          <SaveStatus autosave={autosave} answered={answered} />
        ) : (
          <p className="text-sm text-warn">
            {own ? 'Pas encore répondu : touche les créneaux où tu peux venir.' : `${character.name} n’a pas encore répondu.`}
          </p>
        )}
      </div>
      <SlotPicker days={days} value={draft.slots} onChange={setSlots} />
      <div className="flex flex-wrap gap-2">
        {!sameSlots(evenings, draft.slots) && <QuickButton onClick={() => setSlots(evenings)}>Tous les soirs</QuickButton>}
        {usual && usual.some((s) => s !== 'no') && !sameSlots(usual, draft.slots) && (
          <QuickButton onClick={() => setSlots([...usual])}>Comme d’habitude</QuickButton>
        )}
        {(!answered || draft.slots.some((s) => s !== 'no')) && (
          <QuickButton onClick={() => setSlots(emptySlots())}>Pas dispo de la semaine</QuickButton>
        )}
      </div>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={commentId} className="text-sm font-medium text-ink">
          Un mot pour la guilde <span className="font-normal text-ink-faint">(facultatif, visible de tous)</span>
        </label>
        <Input
          id={commentId}
          value={draft.comment}
          maxLength={AVAILABILITY_LIMITS.comment}
          placeholder="Dispo après 21 h samedi, pas lundi…"
          onChange={(e) => setDraft({ ...draft, comment: e.target.value })}
          onFocus={() => {
            typing.current = true
          }}
          onBlur={() => {
            typing.current = false
            saveComment()
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
        />
      </div>
      {answer && (
        <div className="flex justify-end border-t border-line pt-3">
          <ConfirmButton variant="ghost" question="Retirer la réponse ?" confirmLabel="Retirer" onConfirm={() => void remove()} loading={removing}>
            {own ? 'Retirer ma réponse' : 'Retirer sa réponse'}
          </ConfirmButton>
        </div>
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------
// the usual rhythm

interface PreferencesDraft {
  slots: SlotAnswer[]
  nights: number | null
  instances: string[]
  comment: string
}

const preferencesDraftOf = (prefs: RaidPreferences | null): PreferencesDraft => ({
  slots: prefs ? [...prefs.slots] : emptySlots(),
  nights: prefs?.nights ?? null,
  instances: prefs ? [...prefs.instances] : [],
  comment: prefs?.comment ?? '',
})

const NIGHT_OPTIONS = [
  ...NIGHTS_CHOICES.map((n, i) => ({ key: String(n), label: i === NIGHTS_CHOICES.length - 1 ? `${n} et +` : String(n) })),
  { key: 'any', label: 'Peu importe' },
]

export function PreferencesEditor({
  days,
  character,
  prefs,
  actingAs,
}: {
  days: readonly DayInfo[]
  character: Character
  prefs: RaidPreferences | null
  actingAs: Character | null
}) {
  const qc = useQueryClient()
  const toast = useToast()
  const uid = useId()
  const who = actingAs ? actingAsName(actingAs) : null
  const [draft, setDraft] = useState<PreferencesDraft>(() => preferencesDraftOf(prefs))
  const [removing, setRemoving] = useState(false)
  const autosave = useAutosave((value: PreferencesDraft) =>
    api
      .setPreferences(character.id, {
        slots: value.slots,
        nights: value.nights,
        instances: value.instances,
        comment: value.comment.trim() || null,
        actingAs: who,
      })
      .then(() => qc.invalidateQueries({ queryKey: qk.preferences })),
  )
  // As for a week: the server copy wins once nothing of ours is on its way, except a comment being typed.
  const typing = useRef(false)
  const serverKey = `${prefs?.updatedAt ?? 'none'}`
  const lastServerKey = useRef(serverKey)
  useEffect(() => {
    if (serverKey === lastServerKey.current) return
    lastServerKey.current = serverKey
    if (autosave.busy() || autosave.state === 'error') return
    const next = preferencesDraftOf(prefs)
    setDraft((d) => (typing.current ? { ...next, comment: d.comment } : next))
  }, [serverKey, prefs, autosave])

  const update = (next: PreferencesDraft) => {
    setDraft(next)
    autosave.push(next)
  }
  const toggleInstance = (key: string) =>
    update({
      ...draft,
      instances: draft.instances.includes(key) ? draft.instances.filter((k) => k !== key) : [...draft.instances, key],
    })
  const remove = async () => {
    setRemoving(true)
    try {
      await api.clearPreferences(character.id, who)
      setDraft(preferencesDraftOf(null))
      await qc.invalidateQueries({ queryKey: qk.preferences })
    } catch (err) {
      toast.error(err)
    } finally {
      setRemoving(false)
    }
  }

  const answered = prefs != null || autosave.state === 'saved'
  const own = actingAs?.id === character.id
  return (
    <div className="flex flex-col gap-4">
      <div className="flex min-h-5 flex-wrap items-center justify-between gap-2">
        {answered ? (
          <SaveStatus autosave={autosave} answered={answered} />
        ) : (
          <p className="text-sm text-warn">Pas encore rempli : les officiers s’en servent pour caler les soirs de raid.</p>
        )}
      </div>
      <div className="flex flex-col gap-1">
        <p className="text-sm font-medium text-ink">Les créneaux où tu peux raider, en temps normal</p>
        <SlotPicker days={days} value={draft.slots} onChange={(slots) => update({ ...draft, slots })} />
      </div>
      <div className="flex flex-col gap-1.5">
        <p id={`${uid}-nights`} className="text-sm font-medium text-ink">
          Soirs de raid par semaine
        </p>
        <Segmented
          ariaLabel="Soirs de raid par semaine"
          options={NIGHT_OPTIONS}
          value={draft.nights == null ? (answered ? 'any' : null) : String(draft.nights)}
          onChange={(key) => update({ ...draft, nights: key === 'any' ? null : Number(key) })}
        />
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-ink">Les raids qui te tentent</legend>
        {PREFERENCE_INSTANCES.map((key) => {
          const info = RAIDS[key]!
          return (
            <Checkbox
              key={key}
              checked={draft.instances.includes(key)}
              onChange={() => toggleInstance(key)}
              label={
                <span className="inline-flex items-center gap-2">
                  <WowIcon name={info.icon} size="xs" />
                  {info.nameFr} <span className="text-ink-faint tabular">({info.size})</span>
                </span>
              }
            />
          )
        })}
      </fieldset>
      <div className="flex flex-col gap-1.5">
        <label htmlFor={`${uid}-comment`} className="text-sm font-medium text-ink">
          Un mot pour la guilde <span className="font-normal text-ink-faint">(facultatif, visible de tous)</span>
        </label>
        <Input
          id={`${uid}-comment`}
          value={draft.comment}
          maxLength={AVAILABILITY_LIMITS.comment}
          placeholder="Pas avant 21 h en semaine, jamais le dimanche…"
          onChange={(e) => setDraft({ ...draft, comment: e.target.value })}
          onFocus={() => {
            typing.current = true
          }}
          onBlur={() => {
            typing.current = false
            if ((prefs?.comment ?? '') !== draft.comment.trim()) update({ ...draft, comment: draft.comment.trim() })
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
          }}
        />
      </div>
      {prefs && (
        <div className="flex justify-end border-t border-line pt-3">
          <ConfirmButton variant="ghost" question="Tout effacer ?" confirmLabel="Effacer" onConfirm={() => void remove()} loading={removing}>
            {own ? 'Effacer mes préférences' : 'Effacer ses préférences'}
          </ConfirmButton>
        </div>
      )}
    </div>
  )
}
