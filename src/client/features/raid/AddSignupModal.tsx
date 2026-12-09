// Officers add someone to a raid with a status (someone who answered in voice chat, a late
// replacement...): a roster character from the list, or someone not in the roster yet, found
// by name on the armory and created with the sign-up. The modal stays open so several people
// can be added in a row.

import { useId, useMemo, useState, type FormEvent } from 'react'
import { useCharacters, useConfig } from '../../api.ts'
import { Badge, Button, ErrorBox, Field, Input, Modal, Segmented, Select, clsx, useToast } from '../../components/ui.tsx'
import { CharacterName, statusTone } from '../../components/wow.tsx'
import { pluralize } from '../../lib/format.ts'
import { CharacterPickerView, useCharacterPicker } from '../character/CharacterPicker.tsx'
import { armorySpec, resolutionKey, talentsWhere, type ManualPrefill } from '../character/picker.ts'
import { DEFAULT_SPEC, specsOfClass } from '../../../shared/game/specs.ts'
import { ROLE_LABELS, STATUS_LABELS } from '../../../shared/labels.ts'
import { deName } from '../../../shared/text.ts'
import { SIGNUP_STATUSES, type ArmoryCharacter, type RaidDetail, type SignupStatus, type SpecKey } from '../../../shared/types.ts'
import { useSignupMutation } from './mutations.ts'
import { checkCharacterName, fullName, replacedNotice, type NameCheck } from './roster.ts'
import { ManualCharacterFields, manualValue, SpecField, type ManualCharacterValue } from './SignupFields.tsx'

export function AddSignupModal({ raid, open, onClose }: { raid: RaidDetail; open: boolean; onClose: () => void }) {
  return (
    <Modal open={open} onClose={onClose} title="Ajouter quelqu’un" size="sm">
      <AddSignupForm raid={raid} onClose={onClose} />
    </Modal>
  )
}

type Toast = ReturnType<typeof useToast>

function announceAdded(toast: Toast, res: { signup: { status: SignupStatus; character: { name: string } }; replaced: Parameters<typeof replacedNotice>[0] }) {
  toast.ok(`${res.signup.character.name} ajouté : ${STATUS_LABELS[res.signup.status]}`)
  // Same Discord account as someone already in the raid: the server swapped them.
  const notice = replacedNotice(res.replaced)
  if (notice) toast.info(notice)
}

function StatusField({ name, value, onChange }: { name: string; value: SignupStatus; onChange: (s: SignupStatus) => void }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-ink" aria-hidden="true">
        Statut {deName(name)}
      </span>
      <Segmented
        ariaLabel={`Statut ${deName(name)}`}
        value={value}
        onChange={onChange}
        options={SIGNUP_STATUSES.map((s) => ({ key: s, label: STATUS_LABELS[s], tone: statusTone(s) }))}
      />
    </div>
  )
}

function AddSignupForm({ raid, onClose }: { raid: RaidDetail; onClose: () => void }) {
  const characters = useCharacters()
  const lookup = !!useConfig().data?.armory.lookup
  const toast = useToast()
  const uid = useId()
  const [newcomer, setNewcomer] = useState(false)
  const [query, setQuery] = useState('')
  const [characterId, setCharacterId] = useState<number | null>(null)
  const [status, setStatus] = useState<SignupStatus>('confirmed')
  const [spec, setSpec] = useState<SpecKey>('')
  const mutation = useSignupMutation(raid.id)

  const taken = useMemo(() => new Set(raid.signups.map((s) => s.characterId)), [raid.signups])
  const available = useMemo(() => (characters.data ?? []).filter((c) => !taken.has(c.id)), [characters.data, taken])
  const shown = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('fr-FR')
    return needle ? available.filter((c) => fullName(c).toLocaleLowerCase('fr-FR').includes(needle)) : available
  }, [available, query])
  const selected = available.find((c) => c.id === characterId) ?? null

  const choose = (id: number) => {
    const c = available.find((x) => x.id === id)
    setCharacterId(id)
    setSpec(c?.spec ?? '')
    mutation.reset()
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!selected || mutation.isPending) return
    mutation.mutate(
      { characterId: selected.id, status, spec: spec || selected.spec },
      {
        onSuccess: (res) => {
          announceAdded(toast, res)
          setCharacterId(null)
          setSpec('')
          setQuery('')
        },
      },
    )
  }

  if (newcomer)
    return (
      <NewcomerSignup
        raid={raid}
        taken={taken}
        initialText={query}
        onRoster={(id) => {
          // A roster character found through the search: back to the list, selected.
          const c = available.find((x) => x.id === id)
          setNewcomer(false)
          if (c) {
            setQuery(fullName(c))
            choose(id)
          }
        }}
        onBack={() => setNewcomer(false)}
        onDone={() => {
          setNewcomer(false)
          setQuery('')
          setCharacterId(null)
        }}
      />
    )

  // A failed background refresh keeps the list it already has.
  if (!characters.data)
    return characters.isError ? (
      <ErrorBox error={characters.error} />
    ) : (
      <p className="py-6 text-center text-sm text-ink-muted">Chargement du roster…</p>
    )

  const newcomerLink = (
    <button
      type="button"
      onClick={() => setNewcomer(true)}
      className="self-start rounded text-sm text-gold underline-offset-4 hover:underline"
    >
      {lookup ? 'Pas dans le roster ? Le chercher sur l’armurerie' : 'Pas dans le roster ? L’ajouter à la main'}
    </button>
  )

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      {available.length === 0 ? (
        <>
          <p className="text-sm text-ink-muted">
            Tout le roster a déjà répondu à ce raid. Un nouveau joueur peut s’inscrire lui-même depuis la page du raid.
          </p>
          {newcomerLink}
        </>
      ) : (
        <>
          <Field
            label="Personnage"
            htmlFor={`${uid}-q`}
            hint={`${pluralize(available.length, 'perso du roster', 'persos du roster')} sans réponse.`}
          >
            <Input
              id={`${uid}-q`}
              type="search"
              placeholder="Filtrer par nom…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              autoComplete="off"
            />
          </Field>
          <ul
            className="scrollbar-thin -mt-2 max-h-56 overflow-y-auto rounded-lg border border-line bg-surface-2/50 p-1"
            aria-label="Personnages du roster"
          >
            {shown.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  aria-pressed={c.id === characterId}
                  onClick={() => choose(c.id)}
                  className={clsx(
                    'flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm hover:bg-surface-3',
                    c.id === characterId && 'bg-gold/15 ring-1 ring-gold/50',
                  )}
                >
                  <CharacterName character={c} isStatic showSurname />
                </button>
              </li>
            ))}
            {shown.length === 0 && <li className="px-2 py-3 text-center text-sm text-ink-faint">Aucun perso ne correspond.</li>}
          </ul>
          {newcomerLink}
          {selected && (
            <>
              <StatusField name={selected.name} value={status} onChange={setStatus} />
              {specsOfClass(selected.class).length > 1 && (
                <Field label="Spé pour ce raid" htmlFor={`${uid}-spec`}>
                  <Select id={`${uid}-spec`} value={spec || selected.spec} onChange={(e) => setSpec(e.target.value)}>
                    {specsOfClass(selected.class).map((s) => (
                      <option key={s.key} value={s.key}>
                        {s.nameFr} · {ROLE_LABELS[s.role]}
                      </option>
                    ))}
                  </Select>
                </Field>
              )}
            </>
          )}
        </>
      )}
      <ErrorBox error={mutation.error} />
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onClose}>
          Fermer
        </Button>
        {available.length > 0 && (
          <Button type="submit" variant="primary" loading={mutation.isPending} disabled={!selected}>
            Ajouter
          </Button>
        )}
      </div>
    </form>
  )
}

/** Someone not in the roster: found by name, created with the sign-up. */
function NewcomerSignup({
  raid,
  taken,
  initialText,
  onRoster,
  onBack,
  onDone,
}: {
  raid: RaidDetail
  taken: ReadonlySet<number>
  initialText: string
  /** A roster character without an answer yet was picked. */
  onRoster: (characterId: number) => void
  onBack: () => void
  onDone: () => void
}) {
  const picker = useCharacterPicker({
    initial: { step: 'search', text: initialText },
    onRosterPick: (s) => {
      if (taken.has(s.characterId)) return false
      onRoster(s.characterId)
      return true
    },
  })
  const r = picker.resolution
  return (
    <div className="flex flex-col gap-4">
      <CharacterPickerView
        picker={picker}
        label="Personnage"
        placeholder="Prénom ou nom du perso"
        autoFocus
        onNavigate={onBack}
        badge={(s) => (s.characterId != null && taken.has(s.characterId) ? <Badge tone="info">Déjà inscrit</Badge> : null)}
        existing={(c) =>
          taken.has(c.id) ? (
            <p className="text-sm text-ink-muted">{c.name} a déjà répondu à ce raid : change son statut dans le roster du raid.</p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm text-ink-muted">Il est déjà dans le roster.</p>
              <Button size="sm" variant="primary" onClick={() => onRoster(c.id)}>
                Le choisir
              </Button>
            </div>
          )
        }
      />
      {r.kind === 'found' || r.kind === 'manual' ? (
        <NewcomerForm
          key={resolutionKey(r)}
          raid={raid}
          armory={r.kind === 'found' ? r.character : null}
          prefill={r.kind === 'manual' ? r.prefill : null}
          onBack={onBack}
          onDone={onDone}
        />
      ) : (
        <div className="flex justify-end gap-2 border-t border-line pt-4">
          <Button variant="ghost" onClick={onBack}>
            Retour à la liste
          </Button>
          <Button variant="primary" disabled>
            Ajouter
          </Button>
        </div>
      )}
    </div>
  )
}

function NewcomerForm({
  raid,
  armory,
  prefill,
  onBack,
  onDone,
}: {
  raid: RaidDetail
  armory: ArmoryCharacter | null
  prefill: ManualPrefill | null
  onBack: () => void
  onDone: () => void
}) {
  const toast = useToast()
  const uid = useId()
  const [manual, setManual] = useState<ManualCharacterValue>(() => manualValue(prefill))
  const [armorySpecKey, setArmorySpecKey] = useState<SpecKey>(() => (armory ? armorySpec(armory) : ''))
  // As on the sign-up form: only a spec chosen here overrides the spec of a character that
  // turns out to exist already.
  const [specPicked, setSpecPicked] = useState(false)
  const [status, setStatus] = useState<SignupStatus>('confirmed')
  const [errors, setErrors] = useState<{ name?: string; surname?: string; class?: string }>({})
  const mutation = useSignupMutation(raid.id)
  const cls = armory?.class ?? manual.cls
  const spec = armory ? armorySpecKey : manual.spec

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (mutation.isPending) return
    const name: NameCheck = armory
      ? { ok: true, name: armory.name, surname: armory.surname }
      : checkCharacterName(manual.first, manual.last)
    const next: typeof errors = {}
    if (!name.ok) next[name.field] = name.message
    if (!cls) next.class = 'Choisis sa classe.'
    setErrors(next)
    if (!name.ok || !cls) return
    const specKey = spec || DEFAULT_SPEC[cls]
    mutation.mutate(
      {
        character: { name: name.name, surname: name.surname, class: cls, spec: specKey },
        status,
        spec: specPicked ? specKey : undefined,
      },
      {
        onSuccess: (res) => {
          announceAdded(toast, res)
          onDone()
        },
      },
    )
  }

  const displayed = armory?.name ?? (manual.first.trim() || 'ce perso')
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      {armory ? (
        specsOfClass(armory.class).length > 1 && (
          <SpecField
            id={`${uid}-spec`}
            cls={armory.class}
            value={armorySpecKey}
            onChange={(next) => {
              setArmorySpecKey(next)
              setSpecPicked(true)
            }}
            hint={armory.detectedSpec && armorySpecKey === armory.detectedSpec ? `D’après ses talents ${talentsWhere(armory)}.` : undefined}
          />
        )
      ) : (
        <ManualCharacterFields
          idPrefix={uid}
          value={manual}
          you={false}
          errors={errors}
          onChange={(next, field) => {
            setManual(next)
            if (field === 'spec') setSpecPicked(true)
            if (field === 'class') setSpecPicked(false)
            const key = field === 'first' ? 'name' : field === 'last' ? 'surname' : field === 'class' ? 'class' : null
            if (key) setErrors((er) => ({ ...er, [key]: undefined }))
          }}
        />
      )}
      <StatusField name={displayed} value={status} onChange={setStatus} />
      <ErrorBox error={mutation.error} />
      <div className="flex justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onBack}>
          Retour à la liste
        </Button>
        <Button type="submit" variant="primary" loading={mutation.isPending}>
          Ajouter
        </Button>
      </div>
    </form>
  )
}
