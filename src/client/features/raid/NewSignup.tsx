// "Ton inscription" for a visitor the site does not know on this device: find your character
// (roster, guild, armory), confirm it, then answer. A roster character means "c’est moi"; a
// character from the armory is created with the sign-up, its class taken from the armory and
// never picked by hand, unless the armory does not know it. Then it is remembered here.

import { useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateRaid, qk, useCharacters, useConfig } from '../../api.ts'
import { Button, ErrorBox, useToast } from '../../components/ui.tsx'
import { setMe } from '../../lib/identity.ts'
import { CharacterPickerView, useCharacterPicker } from '../character/CharacterPicker.tsx'
import { armorySpec, resolutionKey, talentsWhere, type ManualPrefill } from '../character/picker.ts'
import { DEFAULT_SPEC } from '../../../shared/game/specs.ts'
import type { ArmoryCharacter, RaidDetail, SignupStatus, SpecKey } from '../../../shared/types.ts'
import { useSignupMutation } from './mutations.ts'
import { actingAsName, checkCharacterName, explainSignupError, takesComment, type NameCheck } from './roster.ts'
import {
  announceSaved,
  CommentField,
  ManualCharacterFields,
  manualValue,
  SignupError,
  SpecField,
  type ManualCharacterValue,
} from './SignupFields.tsx'
import { StatusPicker } from './StatusPicker.tsx'

export function NewSignup({ raid, canEdit }: { raid: RaidDetail; canEdit: boolean }) {
  const characters = useCharacters()
  const lookup = !!useConfig().data?.armory.lookup
  const qc = useQueryClient()
  const roster = characters.data ?? []

  const identify = (id: number) => {
    setMe(id)
    // A character this page's list does not have yet (added a moment ago): fetch it.
    if (!characters.data?.some((c) => c.id === id)) void qc.invalidateQueries({ queryKey: qk.charactersAll })
  }
  const picker = useCharacterPicker({
    onRosterPick: (s) => {
      identify(s.characterId)
      return true
    },
  })
  const r = picker.resolution

  // Sign-ups closed: the field only finds the visitor's roster character, to show their answer.
  if (!canEdit && roster.length === 0) return <ErrorBox error={characters.error} />

  return (
    <div className="flex flex-col gap-5">
      <CharacterPickerView
        picker={picker}
        // The field and the card stay compact; a notice above the manual fields takes their width.
        className={r.kind === 'manual' ? undefined : 'max-w-2xl'}
        label="Ton perso"
        placeholder="Prénom ou nom de ton perso"
        rosterOnly={!canEdit}
        hint={
          !canEdit
            ? 'Choisis ton perso pour retrouver ta réponse.'
            : lookup
              ? 'Ta classe, ton niveau et ta guilde viennent de l’armurerie : rien à choisir à la main.'
              : 'Déjà venu ? Choisis ton perso. Sinon, la dernière ligne permet de l’entrer à la main.'
        }
        existing={(c) => (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-muted">C’est ton perso ? Il est déjà dans le roster.</p>
            <Button variant="primary" size="sm" onClick={() => identify(c.id)}>
              C’est moi
            </Button>
          </div>
        )}
      />
      {/* Without the roster the suggestions miss the guild's characters: say why. */}
      {!characters.data && <ErrorBox error={characters.error} />}
      {canEdit && (r.kind === 'found' || r.kind === 'manual') && (
        <NewSignupForm
          key={resolutionKey(r)}
          raid={raid}
          armory={r.kind === 'found' ? r.character : null}
          prefill={r.kind === 'manual' ? r.prefill : null}
        />
      )}
    </div>
  )
}

interface NewSignupErrors {
  name?: string
  surname?: string
  class?: string
  status?: string
}

/**
 * Status, spec and comment for a character not in the roster yet: `armory` when the armory
 * found it (name and class fixed), else the hand-entered fields, started from `prefill`.
 */
function NewSignupForm({
  raid,
  armory,
  prefill,
}: {
  raid: RaidDetail
  armory: ArmoryCharacter | null
  prefill: ManualPrefill | null
}) {
  const toast = useToast()
  const qc = useQueryClient()
  const uid = useId()
  const id = (key: string) => `${uid}-${key}`
  const [manual, setManual] = useState<ManualCharacterValue>(() => manualValue(prefill))
  const [armorySpecKey, setArmorySpecKey] = useState<SpecKey>(() => (armory ? armorySpec(armory) : ''))
  // The class preset alone must not rewrite the sign-up spec of a character already in the
  // roster (a returning player who typed their name): only a spec picked here is sent as such.
  const [specPicked, setSpecPicked] = useState(false)
  const [status, setStatus] = useState<SignupStatus | null>(null)
  const [comment, setComment] = useState('')
  const [errors, setErrors] = useState<NewSignupErrors>({})
  const mutation = useSignupMutation(raid.id)
  const error = mutation.error ? explainSignupError(mutation.error) : null
  const cls = armory?.class ?? manual.cls
  const spec = armory ? armorySpecKey : manual.spec

  const changeManual = (next: ManualCharacterValue, field: 'first' | 'last' | 'class' | 'spec') => {
    setManual(next)
    if (field === 'spec') setSpecPicked(true)
    if (field === 'class') setSpecPicked(false)
    const key = field === 'first' ? 'name' : field === 'last' ? 'surname' : field === 'class' ? 'class' : null
    if (key) setErrors((e) => ({ ...e, [key]: undefined }))
  }

  const chooseStatus = (next: SignupStatus) => {
    setStatus(next)
    setErrors((e) => ({ ...e, status: undefined }))
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (mutation.isPending) return
    const name: NameCheck = armory
      ? { ok: true, name: armory.name, surname: armory.surname }
      : checkCharacterName(manual.first, manual.last)
    const next: NewSignupErrors = {}
    if (!name.ok) next[name.field] = name.message
    if (!cls) next.class = 'Choisis ta classe.'
    if (!status) next.status = 'Choisis ta réponse.'
    setErrors(next)
    if (!name.ok || !cls || !status) return
    const specKey = spec || DEFAULT_SPEC[cls]
    mutation.mutate(
      {
        // character.spec only counts when the server creates the character.
        character: { name: name.name, surname: name.surname, class: cls, spec: specKey },
        status,
        spec: specPicked ? specKey : undefined,
        comment: takesComment(status) ? comment.trim() || null : null,
        actingAs: actingAsName(name),
      },
      {
        onSuccess: (res) => {
          setMe(res.signup.characterId)
          announceSaved(toast, res)
        },
        onError: (err) => {
          if (explainSignupError(err).refresh) invalidateRaid(qc, raid.id)
        },
      },
    )
  }

  const statusField = (
    <div className="flex flex-col gap-1.5">
      <StatusPicker value={status} onChange={chooseStatus} describedBy={errors.status ? id('status-error') : undefined} />
      {errors.status && (
        <p id={id('status-error')} className="text-xs text-bad">
          {errors.status}
        </p>
      )}
    </div>
  )

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {armory ? (
        <>
          {statusField}
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
            <SpecField
              id={id('spec')}
              cls={armory.class}
              value={armorySpecKey}
              onChange={(next) => {
                setArmorySpecKey(next)
                setSpecPicked(true)
              }}
              hint={
                armory.detectedSpec && armorySpecKey === armory.detectedSpec ? `D’après tes talents ${talentsWhere(armory)}.` : undefined
              }
            />
            {takesComment(status) && <CommentField id={id('comment')} status={status} value={comment} onChange={setComment} />}
          </div>
        </>
      ) : (
        <>
          <ManualCharacterFields idPrefix={uid} value={manual} onChange={changeManual} errors={errors} />
          {statusField}
          {takesComment(status) && <CommentField id={id('comment')} status={status} value={comment} onChange={setComment} />}
        </>
      )}
      {error && <SignupError error={error} />}
      <div>
        <Button type="submit" variant="primary" loading={mutation.isPending}>
          M’inscrire
        </Button>
      </div>
    </form>
  )
}
