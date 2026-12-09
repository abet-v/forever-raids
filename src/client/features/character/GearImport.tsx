// Gear import from the game: how to get the add-on, then a box to paste its code.

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { deName } from '../../../shared/text.ts'
import type { CharacterDetail } from '../../../shared/types.ts'
import { api } from '../../api.ts'
import { Button, ErrorBox, Field, Textarea, useToast } from '../../components/ui.tsx'
import { buttonLinkClass } from './bits.tsx'
import { applyCharacterDetail } from './cache.ts'

export const ADDON_URL = '/addon/ForeverRaids.zip'
export const ADDON_FOLDER = 'World of Warcraft/_forever_/Interface/AddOns'

function Kbd({ children }: { children: string }) {
  return (
    <kbd className="rounded border border-line-strong bg-surface-3 px-1.5 py-0.5 font-mono text-[0.8em] text-ink">{children}</kbd>
  )
}

/** The four steps to export gear from the game; also shown on the settings page. */
export function AddonSteps({ className, lastStep = 'Colle-le ici et valide.' }: { className?: string; lastStep?: ReactNode }) {
  return (
    <ol className={className ?? 'flex list-decimal flex-col gap-2 pl-5 text-sm text-ink-muted marker:text-gold'}>
      <li>
        <a href={ADDON_URL} download className="font-medium text-gold underline-offset-4 hover:underline">
          Télécharge l’add-on ForeverRaids
        </a>{' '}
        (une fois suffit, il sert pour tous tes persos).
      </li>
      <li>
        Dézippe-le dans <code className="rounded bg-surface-3 px-1 py-0.5 text-xs break-all text-ink">{ADDON_FOLDER}</code>, puis
        relance le jeu.
      </li>
      <li>
        En jeu, tape <Kbd>/fraid</Kbd> : une fenêtre affiche ton code, déjà sélectionné. Copie-le avec <Kbd>Ctrl+C</Kbd>.
      </li>
      <li>{lastStep}</li>
    </ol>
  )
}

export function GearImport({
  characterId,
  characterName,
  onDone,
  onCancel,
  inlineErrors,
}: {
  characterId: number
  characterName: string
  onDone: (detail: CharacterDetail) => void
  onCancel: () => void
  /** Also show errors next to the form (toasts are hidden under an open dialog). */
  inlineErrors: boolean
}) {
  const id = useId()
  const [text, setText] = useState('')
  const qc = useQueryClient()
  const toast = useToast()

  const importGear = useMutation({
    mutationFn: (code: string) => api.importGear(characterId, code),
    onSuccess: (detail) => {
      applyCharacterDetail(qc, detail)
      const count = detail.gear?.items.length ?? 0
      toast.ok(`Stuff ${deName(characterName)} importé (${count} objet${count > 1 ? 's' : ''})`)
      onDone(detail)
    },
    onError: (err) => toast.error(err),
  })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const code = text.trim()
    if (code) importGear.mutate(code)
  }

  return (
    <section aria-labelledby={`${id}-title`} className="rounded-card border border-gold/30 bg-surface-2/80 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <h3 id={`${id}-title`} className="font-display text-base font-semibold tracking-wide text-gold">
          Importer depuis le jeu
        </h3>
        <a href={ADDON_URL} download className={buttonLinkClass}>
          ForeverRaids.zip
        </a>
      </div>
      <AddonSteps />
      <form onSubmit={submit} className="mt-4 flex flex-col gap-3">
        <Field
          label={`Code du stuff ${deName(characterName)}`}
          htmlFor={`${id}-code`}
          hint="L’export JSON de WoWSims Exporter (/wse) marche aussi."
        >
          <Textarea
            id={`${id}-code`}
            autoFocus
            rows={4}
            spellCheck={false}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="off"
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Colle ton code ici (Ctrl+V)"
            className="font-mono text-xs break-all"
          />
        </Field>
        {inlineErrors && <ErrorBox error={importGear.error} />}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Annuler
          </Button>
          <Button type="submit" variant="primary" loading={importGear.isPending} disabled={!text.trim()}>
            Importer
          </Button>
        </div>
      </form>
    </section>
  )
}
