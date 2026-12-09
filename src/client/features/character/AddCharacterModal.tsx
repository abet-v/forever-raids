// "Ajouter un personnage": find it by name (roster, guild, armory), check what the armory says
// (class, level, guild), pick its specs. First name, surname and class are typed by hand only
// when the armory does not know the character (or is not set up).

import { useId, useState, type FormEvent } from 'react'
import { Link } from 'wouter'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DEFAULT_SPEC } from '../../../shared/game/specs.ts'
import type { ArmoryCharacter, Character, ClassKey } from '../../../shared/types.ts'
import { api, qk, useConfig } from '../../api.ts'
import { Button, ErrorBox, Field, Input, Modal, useToast } from '../../components/ui.tsx'
import { buttonLinkClass } from './bits.tsx'
import { parseCharacterName, type ClassSpecValue } from './characterForm.ts'
import { CharacterPickerView, useCharacterPicker } from './CharacterPicker.tsx'
import { ClassPicker, SpecPickers } from './ClassSpecFields.tsx'
import { armoryClassSpec, resolutionKey, talentsWhere, type ManualPrefill } from './picker.ts'

export function AddCharacterModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated?: (character: Character) => void
}) {
  return (
    <Modal open={open} onClose={onClose} title="Ajouter un personnage" size="md">
      {/* Mounted only while open, so the form starts empty each time. */}
      <AddCharacterForm onClose={onClose} onCreated={onCreated} />
    </Modal>
  )
}

interface FormProps {
  onClose: () => void
  onCreated?: (character: Character) => void
}

function AddCharacterForm({ onClose, onCreated }: FormProps) {
  const lookup = !!useConfig().data?.armory.lookup
  const picker = useCharacterPicker()
  const r = picker.resolution
  return (
    <div className="flex flex-col gap-4">
      <CharacterPickerView
        picker={picker}
        label="Personnage"
        placeholder="Prénom ou nom du perso"
        autoFocus
        hint={lookup ? 'Sa classe, son niveau et sa guilde viennent de l’armurerie.' : undefined}
        onNavigate={onClose}
        existing={(c) => (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm text-ink-muted">Il est déjà dans le roster : rien à ajouter.</p>
            <Link href={`/persos/${c.id}`} onClick={onClose} className={buttonLinkClass}>
              Voir sa fiche
            </Link>
          </div>
        )}
      />
      {r.kind === 'found' ? (
        <ArmoryAddForm key={resolutionKey(r)} character={r.character} onClose={onClose} onCreated={onCreated} />
      ) : r.kind === 'manual' ? (
        <ManualAddForm key={resolutionKey(r)} prefill={r.prefill} onClose={onClose} onCreated={onCreated} />
      ) : (
        <Footer onClose={onClose} />
      )}
    </div>
  )
}

function Footer({ onClose, loading, ready = false }: { onClose: () => void; loading?: boolean; ready?: boolean }) {
  return (
    <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-4">
      <Button variant="ghost" onClick={onClose}>
        Annuler
      </Button>
      <Button type="submit" variant="primary" loading={loading} disabled={!ready}>
        Ajouter au roster
      </Button>
    </div>
  )
}

function useCreateCharacter({ onClose, onCreated }: FormProps) {
  const qc = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: api.createCharacter,
    onSuccess: (character) => {
      void qc.invalidateQueries({ queryKey: qk.charactersAll })
      // Suggestions and lookups now have to say "on the site".
      void qc.invalidateQueries({ queryKey: qk.armorySearchAll, refetchType: 'none' })
      void qc.invalidateQueries({ queryKey: qk.armoryCharacterAll, refetchType: 'none' })
      toast.ok(`${character.name}${character.surname ? ` ${character.surname}` : ''} rejoint le roster`)
      onCreated?.(character)
      onClose()
    },
  })
}

/** Found on the armory: name and class are settled, only the specs are chosen. */
function ArmoryAddForm({ character, ...props }: FormProps & { character: ArmoryCharacter }) {
  const [specs, setSpecs] = useState<ClassSpecValue>(() => armoryClassSpec(character))
  const create = useCreateCharacter(props)
  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (create.isPending) return
    create.mutate({
      name: character.name,
      surname: character.surname,
      class: character.class,
      spec: specs.spec,
      offspec: specs.offspec,
    })
  }
  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <SpecPickers value={specs} onChange={setSpecs} />
      {character.detectedSpec && specs.spec === character.detectedSpec && (
        <p className="-mt-2 text-xs text-ink-faint">Spé principale d’après ses talents {talentsWhere(character)}.</p>
      )}
      <ErrorBox error={create.error} />
      <Footer onClose={props.onClose} loading={create.isPending} ready />
    </form>
  )
}

/** The armory cannot tell: the form as it always was, started from what was typed. */
function ManualAddForm({ prefill, ...props }: FormProps & { prefill: ManualPrefill }) {
  const id = useId()
  const [name, setName] = useState(prefill.name)
  const [surname, setSurname] = useState(prefill.surname)
  const [cls, setCls] = useState<ClassKey | null>(prefill.cls)
  const [specs, setSpecs] = useState<ClassSpecValue | null>(() =>
    prefill.cls ? { cls: prefill.cls, spec: DEFAULT_SPEC[prefill.cls], offspec: null } : null,
  )
  const [fieldError, setFieldError] = useState<{ field: 'name' | 'surname' | 'class'; message: string } | null>(null)
  const create = useCreateCharacter(props)

  const pickClass = (next: ClassKey) => {
    setCls(next)
    setSpecs((prev) => (prev?.cls === next ? prev : { cls: next, spec: DEFAULT_SPEC[next], offspec: null }))
    if (fieldError?.field === 'class') setFieldError(null)
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (create.isPending) return
    const parsed = parseCharacterName(name, surname)
    if (!parsed.ok) return setFieldError({ field: parsed.field, message: parsed.error })
    if (!cls || !specs) return setFieldError({ field: 'class', message: 'Choisis sa classe.' })
    setFieldError(null)
    create.mutate({ name: parsed.name, surname: parsed.surname, class: cls, spec: specs.spec, offspec: specs.offspec })
  }

  const errorOf = (field: 'name' | 'surname' | 'class') => (fieldError?.field === field ? fieldError.message : undefined)

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Prénom" htmlFor={`${id}-name`} error={errorOf('name')}>
          <Input
            id={`${id}-name`}
            autoComplete="off"
            spellCheck={false}
            maxLength={50}
            value={name}
            onChange={(e) => setName(e.target.value)}
            aria-invalid={!!errorOf('name')}
            placeholder="Jaina"
          />
        </Field>
        <Field
          label="Nom de famille"
          htmlFor={`${id}-surname`}
          error={errorOf('surname')}
          hint="Facultatif, mais l’armurerie en a besoin."
        >
          <Input
            id={`${id}-surname`}
            autoComplete="off"
            spellCheck={false}
            maxLength={24}
            value={surname}
            onChange={(e) => setSurname(e.target.value)}
            aria-invalid={!!errorOf('surname')}
            placeholder="Portvaillant"
          />
        </Field>
      </div>
      <ClassPicker value={cls} onChange={pickClass} />
      {errorOf('class') && <p className="-mt-2 text-xs text-bad">{errorOf('class')}</p>}
      {specs && <SpecPickers value={specs} onChange={setSpecs} />}
      <ErrorBox error={create.error} />
      <Footer onClose={props.onClose} loading={create.isPending} ready />
    </form>
  )
}
