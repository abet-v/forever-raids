// Pieces shared by the sign-up forms: the spec for the raid, the comment, a sign-up error
// with its hint, the saved toast, and the hand-entered character (first name, surname,
// class, spec) used when the armory cannot tell the class.

import type { ReactNode } from 'react'
import { Field, Input, Select, useToast } from '../../components/ui.tsx'
import { CLASS_LIST, isClassKey } from '../../../shared/game/classes.ts'
import { DEFAULT_SPEC, specsOfClass } from '../../../shared/game/specs.ts'
import { ROLE_LABELS, STATUS_LABELS } from '../../../shared/labels.ts'
import type { ClassKey, SpecKey } from '../../../shared/types.ts'
import type { UpsertSignupResult } from '../../api.ts'
import { replacedNotice, type CommentedStatus, type ErrorExplanation } from './roster.ts'
import { COMMENT_PLACEHOLDERS } from './StatusPicker.tsx'

type Toast = ReturnType<typeof useToast>

export function announceSaved(toast: Toast, res: UpsertSignupResult) {
  toast.ok(`C’est noté : ${STATUS_LABELS[res.signup.status]}`)
  const notice = replacedNotice(res.replaced)
  if (notice) toast.info(notice)
}

export function SignupError({ error }: { error: ErrorExplanation }) {
  return (
    <div role="alert" className="rounded-lg border border-bad/40 bg-bad/10 px-3 py-2 text-sm">
      <p className="text-bad">{error.message}</p>
      {error.hint && <p className="mt-1 text-ink-muted">{error.hint}</p>}
    </div>
  )
}

export function SpecField({
  id,
  cls,
  value,
  onChange,
  label = 'Spé pour ce raid',
  hint,
}: {
  id: string
  cls: ClassKey
  value: SpecKey
  onChange: (spec: SpecKey) => void
  label?: string
  hint?: ReactNode
}) {
  return (
    <Field label={label} htmlFor={id} hint={hint}>
      <Select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {specsOfClass(cls).map((s) => (
          <option key={s.key} value={s.key}>
            {s.nameFr} · {ROLE_LABELS[s.role]}
          </option>
        ))}
      </Select>
    </Field>
  )
}

export function CommentField({
  id,
  status,
  value,
  onChange,
}: {
  id: string
  status: CommentedStatus
  value: string
  onChange: (value: string) => void
}) {
  return (
    <Field
      label="Commentaire"
      htmlFor={id}
      hint={status === 'absent' ? 'Seuls les officiers le verront.' : 'Optionnel, visible par la guilde.'}
    >
      <Input
        id={id}
        maxLength={200}
        value={value}
        placeholder={COMMENT_PLACEHOLDERS[status]}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}

/** A character typed by hand. */
export interface ManualCharacterValue {
  first: string
  last: string
  cls: ClassKey | ''
  /** Empty until a class is chosen. */
  spec: SpecKey
}

export type ManualField = 'first' | 'last' | 'class' | 'spec'

export function manualValue(prefill: { name: string; surname: string; cls: ClassKey | null } | null): ManualCharacterValue {
  return {
    first: prefill?.name ?? '',
    last: prefill?.surname ?? '',
    cls: prefill?.cls ?? '',
    spec: prefill?.cls ? DEFAULT_SPEC[prefill.cls] : '',
  }
}

/**
 * First name, surname, class and spec, as the sign-up form always had them. `onChange` says
 * which field moved, so the caller can clear its error (or note a spec picked by hand).
 */
export function ManualCharacterFields({
  idPrefix,
  value,
  onChange,
  errors,
  you = true,
}: {
  idPrefix: string
  value: ManualCharacterValue
  onChange: (next: ManualCharacterValue, field: ManualField) => void
  errors: { name?: string; surname?: string; class?: string }
  /** Addressed to the player ("ta classe") rather than to an officer ("sa classe"). */
  you?: boolean
}) {
  const id = (key: string) => `${idPrefix}-${key}`
  const chooseClass = (raw: string) => {
    const cls = isClassKey(raw) ? raw : ''
    onChange({ ...value, cls, spec: cls ? DEFAULT_SPEC[cls] : '' }, 'class')
  }
  return (
    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
      <Field label="Prénom" htmlFor={id('first')} error={errors.name}>
        <Input
          id={id('first')}
          value={value.first}
          onChange={(e) => onChange({ ...value, first: e.target.value }, 'first')}
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          maxLength={50}
          placeholder="Ex. : Esteban"
          aria-invalid={errors.name ? true : undefined}
        />
      </Field>
      <Field
        label="Nom de famille"
        htmlFor={id('last')}
        error={errors.surname}
        hint={`Recommandé : il sert à retrouver ${you ? 'ton' : 'son'} perso sur l’armurerie.`}
      >
        <Input
          id={id('last')}
          value={value.last}
          onChange={(e) => onChange({ ...value, last: e.target.value }, 'last')}
          autoComplete="off"
          autoCapitalize="words"
          spellCheck={false}
          maxLength={24}
          placeholder="Ex. : Delsol"
          aria-invalid={errors.surname ? true : undefined}
        />
      </Field>
      <Field label="Classe" htmlFor={id('class')} error={errors.class}>
        <Select
          id={id('class')}
          value={value.cls}
          onChange={(e) => chooseClass(e.target.value)}
          aria-invalid={errors.class ? true : undefined}
        >
          <option value="">Choisis…</option>
          {CLASS_LIST.map((c) => (
            <option key={c.key} value={c.key}>
              {c.nameFr}
            </option>
          ))}
        </Select>
      </Field>
      {value.cls ? (
        <SpecField id={id('spec')} cls={value.cls} value={value.spec} onChange={(spec) => onChange({ ...value, spec }, 'spec')} label="Spé" />
      ) : (
        <Field label="Spé" htmlFor={id('spec')}>
          <Select id={id('spec')} value="" disabled>
            <option value="">{you ? 'Choisis d’abord ta classe' : 'Choisis d’abord sa classe'}</option>
          </Select>
        </Field>
      )}
    </div>
  )
}
