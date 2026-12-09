// "Infos" tab: edit name, surname, class, specs and note. Officers also manage the Discord
// link, archiving and deletion.

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { Character, CharacterDetail } from '../../../shared/types.ts'
import { api, qk, type CharacterPatchInput } from '../../api.ts'
import { Button, ConfirmButton, ErrorBox, Field, Input, Textarea, useToast } from '../../components/ui.tsx'
import { DiscordGlyph } from './bits.tsx'
import { applyCharacterUpdate } from './cache.ts'
import { buildCharacterPatch, formValues, rebaseForm, type CharacterFormValues } from './characterForm.ts'
import { ClassSpecFields } from './ClassSpecFields.tsx'

interface FormState {
  /** updatedAt of the server copy the form is based on. */
  at: string
  base: CharacterFormValues
  values: CharacterFormValues
}

function freshState(c: Character): FormState {
  const values = formValues(c)
  return { at: c.updatedAt, base: values, values }
}

export function InfoTab({
  character,
  officer,
  inlineErrors,
  onDeleted,
}: {
  character: CharacterDetail
  officer: boolean
  inlineErrors: boolean
  /** Called after a successful deletion (closes the drawer or leaves the page). */
  onDeleted: () => void
}) {
  // Keyed by character only: live updates from others never overwrite what is being typed
  // (CharacterForm merges them into the fields left alone).
  return (
    <div className="flex flex-col gap-6">
      <CharacterForm key={character.id} character={character} inlineErrors={inlineErrors} />
      {officer && <OfficerTools character={character} inlineErrors={inlineErrors} onDeleted={onDeleted} />}
    </div>
  )
}

function CharacterForm({ character, inlineErrors }: { character: CharacterDetail; inlineErrors: boolean }) {
  const id = useId()
  const [form, setForm] = useState(() => freshState(character))
  // A newer copy arrived (someone else saved): the fields left alone follow it, so a later save
  // only sends what was edited here and never reverts their change. Comparing updatedAt also
  // ignores the older copy still cached for a moment right after our own save.
  if (character.updatedAt > form.at) {
    setForm({ at: character.updatedAt, base: formValues(character), values: rebaseForm(form.values, form.base, formValues(character)) })
  }
  const values = form.values
  const [fieldError, setFieldError] = useState<{ field: 'name' | 'surname' | 'spec'; message: string } | null>(null)
  const qc = useQueryClient()
  const toast = useToast()

  const save = useMutation({
    mutationFn: (patch: CharacterPatchInput) => api.updateCharacter(character.id, patch),
    onSuccess: (updated) => {
      applyCharacterUpdate(qc, updated)
      // Show the values as the server stored them (capitalised names, split "Prénom Nom").
      setForm(freshState(updated))
      toast.ok(`${updated.name} enregistré`)
    },
    onError: (err) => toast.error(err),
  })

  const result = buildCharacterPatch(character, values)
  const dirty = !result.ok || Object.keys(result.patch).length > 0

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!result.ok) return setFieldError({ field: result.field, message: result.error })
    setFieldError(null)
    if (Object.keys(result.patch).length > 0) save.mutate(result.patch)
  }

  const set = <K extends keyof CharacterFormValues>(key: K, value: CharacterFormValues[K]) => {
    setForm((f) => ({ ...f, values: { ...f.values, [key]: value } }))
    if (fieldError?.field === key) setFieldError(null)
  }
  const errorOf = (field: 'name' | 'surname' | 'spec') => (fieldError?.field === field ? fieldError.message : undefined)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prénom" htmlFor={`${id}-name`} error={errorOf('name')}>
          <Input
            id={`${id}-name`}
            autoComplete="off"
            spellCheck={false}
            maxLength={50}
            value={values.name}
            onChange={(e) => set('name', e.target.value)}
            aria-invalid={!!errorOf('name')}
          />
        </Field>
        <Field label="Nom de famille" htmlFor={`${id}-surname`} error={errorOf('surname')} hint="Sert pour l’armurerie et Raider.IO.">
          <Input
            id={`${id}-surname`}
            autoComplete="off"
            spellCheck={false}
            maxLength={24}
            value={values.surname}
            onChange={(e) => set('surname', e.target.value)}
            aria-invalid={!!errorOf('surname')}
          />
        </Field>
      </div>
      <ClassSpecFields
        value={{ cls: values.cls, spec: values.spec, offspec: values.offspec }}
        onChange={(v) => {
          setForm((f) => ({ ...f, values: { ...f.values, ...v } }))
          if (fieldError?.field === 'spec') setFieldError(null)
        }}
      />
      {errorOf('spec') && <p className="-mt-2 text-xs text-bad">{errorOf('spec')}</p>}
      {values.cls !== character.class && (
        <p className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn">
          Changer de classe met aussi à jour la spé de ses inscriptions aux raids à venir.
        </p>
      )}
      <Field label="Note" htmlFor={`${id}-note`} hint="Visible par toute la guilde (dispo, rôle préféré…).">
        <Textarea id={`${id}-note`} maxLength={500} rows={3} value={values.note} onChange={(e) => set('note', e.target.value)} />
      </Field>
      {inlineErrors && <ErrorBox error={save.error} />}
      <div className="flex flex-wrap justify-end gap-2">
        <Button
          variant="ghost"
          disabled={!dirty || save.isPending}
          onClick={() => {
            setForm(freshState(character))
            setFieldError(null)
          }}
        >
          Annuler les modifs
        </Button>
        <Button type="submit" variant="primary" loading={save.isPending} disabled={!dirty}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
}

function ToolRow({ title, description, children }: { title: string; description: ReactNode; children?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0">
      <div className="min-w-0">
        <p className="font-medium text-ink">{title}</p>
        <div className="mt-0.5 text-ink-faint">{description}</div>
      </div>
      {children}
    </div>
  )
}

function OfficerTools({
  character,
  inlineErrors,
  onDeleted,
}: {
  character: CharacterDetail
  inlineErrors: boolean
  onDeleted: () => void
}) {
  const id = useId()
  const qc = useQueryClient()
  const toast = useToast()

  const update = useMutation({
    mutationFn: (patch: CharacterPatchInput) => api.updateCharacter(character.id, patch),
    onSuccess: (updated, patch) => {
      applyCharacterUpdate(qc, updated)
      if (patch.discordUserId === null) toast.ok(`${updated.name} n’est plus lié à Discord`)
      else if (patch.archived === true) toast.ok(`${updated.name} est archivé`)
      else if (patch.archived === false) toast.ok(`${updated.name} est de retour dans le roster`)
    },
    onError: (err) => toast.error(err),
  })

  const remove = useMutation({
    mutationFn: () => api.deleteCharacter(character.id),
    onSuccess: () => {
      toast.ok(`${character.name} est supprimé`)
      // Leave first: refetching the deleted character from a mounted panel would 404.
      onDeleted()
      void qc.invalidateQueries({ queryKey: qk.charactersAll })
      void qc.invalidateQueries({ queryKey: ['raid'] })
    },
    onError: (err) => toast.error(err),
  })

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card border border-line bg-surface-2/60 p-4">
      <h3 id={`${id}-title`} className="mb-3 font-display text-sm font-semibold tracking-wider text-gold uppercase">
        Réservé aux officiers
      </h3>
      <div className="flex flex-col divide-y divide-line text-sm">
        <ToolRow
          title="Compte Discord"
          description={
            character.discordUserId ? (
              <span className="flex min-w-0 items-center gap-1.5 text-ink">
                <DiscordGlyph className="size-4 text-info" />
                <span className="truncate">{character.discordName ?? `Utilisateur ${character.discordUserId}`}</span>
              </span>
            ) : (
              'Aucun compte lié.'
            )
          }
        >
          {character.discordUserId && (
            <ConfirmButton
              variant="secondary"
              question="Délier ce compte ?"
              confirmLabel="Délier"
              loading={update.isPending && update.variables?.discordUserId === null}
              onConfirm={() => update.mutate({ discordUserId: null })}
            >
              Délier Discord
            </ConfirmButton>
          )}
        </ToolRow>
        <ToolRow
          title={character.archived ? 'Perso archivé' : 'Archiver'}
          description={
            character.archived
              ? 'Il n’apparaît plus dans le roster et ne peut plus s’inscrire. Son historique est gardé.'
              : 'Il disparaît du roster et ne peut plus s’inscrire, mais garde son historique.'
          }
        >
          <Button
            size="sm"
            loading={update.isPending && update.variables?.archived !== undefined}
            onClick={() => update.mutate({ archived: !character.archived })}
          >
            {character.archived ? 'Restaurer' : 'Archiver'}
          </Button>
        </ToolRow>
        <ToolRow title="Supprimer" description="Définitif : ses inscriptions et sa présence aux raids partent avec lui.">
          <ConfirmButton question="Supprimer pour de bon ?" confirmLabel="Supprimer" loading={remove.isPending} onConfirm={() => remove.mutate()}>
            Supprimer
          </ConfirmButton>
        </ToolRow>
      </div>
      {inlineErrors && <ErrorBox error={update.error ?? remove.error} className="mt-3" />}
    </section>
  )
}
