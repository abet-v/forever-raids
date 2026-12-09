// "Ton inscription": the visitor's own answer to a raid. With a remembered character
// (useMe) it is a status change; without one, NewSignup finds the character (roster or
// armory), signs it up and remembers it on this device.

import { useId, useState, type FormEvent } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { invalidateRaid, useCharacters, useIsOfficer } from '../../api.ts'
import { Button, Card, Spinner, useToast } from '../../components/ui.tsx'
import { CharacterName, StatusBadge } from '../../components/wow.tsx'
import { setMe, useMe } from '../../lib/identity.ts'
import type { Character, RaidDetail, Signup, SignupStatus, SpecKey } from '../../../shared/types.ts'
import { LockIcon } from './icons.tsx'
import { useSignupMutation } from './mutations.ts'
import { NewSignup } from './NewSignup.tsx'
import {
  CLOSED_TEXT,
  actingAsName,
  answerKey,
  closedReason,
  explainSignupError,
  takesComment,
  type ClosedReason,
} from './roster.ts'
import { announceSaved, CommentField, SignupError, SpecField } from './SignupFields.tsx'
import { StatusPicker } from './StatusPicker.tsx'

export function MySignup({ raid }: { raid: RaidDetail }) {
  const meId = useMe()
  const officer = useIsOfficer()
  const characters = useCharacters()
  const closed = closedReason(raid)
  const mine = meId != null ? (raid.signups.find((s) => s.characterId === meId) ?? null) : null
  const me = mine?.character ?? characters.data?.find((c) => c.id === meId) ?? null
  const resolving = meId != null && me == null && characters.isPending
  const canEdit = closed == null || officer

  return (
    <Card
      title="Ton inscription"
      actions={
        me && (
          <button
            type="button"
            onClick={() => setMe(null)}
            className="rounded text-sm text-gold underline-offset-4 hover:underline"
          >
            Ce n’est pas toi ?
          </button>
        )
      }
    >
      {closed && <ClosedNotice reason={closed} officer={officer} />}
      {resolving ? (
        <p className="flex items-center gap-2 text-sm text-ink-muted" role="status">
          <Spinner className="size-4" /> On retrouve ton perso…
        </p>
      ) : me ? (
        // Keyed on the stored answer: the form starts over when it changes (save, officer edit),
        // not when an officer only moves the player between groups.
        <KnownSignup key={answerKey(me, mine)} raid={raid} character={me} signup={mine} canEdit={canEdit} />
      ) : (
        <NewSignup raid={raid} canEdit={canEdit} />
      )}
    </Card>
  )
}

function ClosedNotice({ reason, officer }: { reason: ClosedReason; officer: boolean }) {
  return (
    <p className="mb-4 flex items-start gap-2 rounded-lg border border-line-strong bg-surface-2 px-3 py-2 text-sm text-ink-muted">
      <LockIcon className="mt-0.5 text-ink-faint" />
      <span>
        {CLOSED_TEXT[reason]}
        {officer && ' Tu es officier : tu peux quand même modifier.'}
      </span>
    </p>
  )
}

function KnownSignup({
  raid,
  character,
  signup,
  canEdit,
}: {
  raid: RaidDetail
  character: Character
  signup: Signup | null
  canEdit: boolean
}) {
  const toast = useToast()
  const qc = useQueryClient()
  const uid = useId()
  const [status, setStatus] = useState<SignupStatus | null>(signup?.status ?? null)
  const [spec, setSpec] = useState<SpecKey>(signup?.spec ?? character.spec)
  const [comment, setComment] = useState(signup?.comment ?? '')
  const mutation = useSignupMutation(raid.id)

  if (!canEdit)
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <CharacterName character={character} spec={signup?.spec} showSurname />
        {signup ? <StatusBadge status={signup.status} /> : <span className="text-sm text-ink-faint">Pas de réponse de ta part.</span>}
        {signup?.comment && <span className="min-w-0 text-sm break-words text-ink-muted">« {signup.comment} »</span>}
      </div>
    )

  const dirty =
    status != null &&
    (!signup ||
      status !== signup.status ||
      spec !== signup.spec ||
      (takesComment(status) && comment.trim() !== (signup.comment ?? '')))
  const error = mutation.error ? explainSignupError(mutation.error) : null

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!status || mutation.isPending) return
    mutation.mutate(
      {
        characterId: character.id,
        status,
        spec,
        comment: takesComment(status) ? comment.trim() || null : null,
        actingAs: actingAsName(character),
      },
      {
        onSuccess: (res) => announceSaved(toast, res),
        onError: (err) => {
          if (explainSignupError(err).refresh) invalidateRaid(qc, raid.id)
        },
      },
    )
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <CharacterName character={character} spec={spec} showSurname />
        {signup ? (
          <span className="inline-flex items-center gap-1.5 text-sm text-ink-muted">
            Ta réponse : <StatusBadge status={signup.status} />
          </span>
        ) : (
          <span className="text-sm text-ink-faint">Pas encore de réponse pour ce raid.</span>
        )}
      </div>
      <StatusPicker value={status} saved={signup?.status ?? null} onChange={setStatus} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,19rem)_minmax(0,1fr)]">
        <SpecField id={`${uid}-spec`} cls={character.class} value={spec} onChange={setSpec} />
        {takesComment(status) && <CommentField id={`${uid}-comment`} status={status} value={comment} onChange={setComment} />}
      </div>
      {error && <SignupError error={error} />}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" variant="primary" loading={mutation.isPending} disabled={!dirty}>
          {signup ? 'Mettre à jour' : 'Valider ma réponse'}
        </Button>
        {!status && <span className="text-sm text-ink-faint">Choisis une réponse ci-dessus.</span>}
        {status && signup && !dirty && <span className="text-sm text-ink-faint">C’est à jour.</span>}
      </div>
    </form>
  )
}
