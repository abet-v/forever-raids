// Guild name, and the guild it designates on the armory (its members are suggested first when
// someone adds a character).

import { useId, useState, type FormEvent, type ReactNode } from 'react'
import type { PublicConfig, Settings } from '../../../shared/types.ts'
import { Button, Card, ErrorBox, Field, Input, Spinner, clsx, useToast } from '../../components/ui.tsx'
import { pluralize } from '../../lib/format.ts'
import { useCheckArmoryGuild, useSaveSettings } from './hooks.ts'

export function GuildCard({ settings, armory }: { settings: Settings; armory: PublicConfig['armory'] }) {
  const id = useId()
  const [draft, setDraft] = useState<string | null>(null)
  const save = useSaveSettings()
  const toast = useToast()
  const value = draft ?? settings.guildName
  const trimmed = value.trim()
  const dirty = draft != null && trimmed !== settings.guildName

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (!dirty || !trimmed) return
    save.mutate(
      { guildName: trimmed },
      {
        onSuccess: (s) => {
          setDraft(null)
          toast.ok(`La guilde s’appelle maintenant ${s.guildName}`)
        },
      },
    )
  }

  return (
    <Card title="Guilde" subtitle="Affiché en haut du site et dans l’onglet du navigateur.">
      <form onSubmit={submit} className="flex flex-wrap items-end gap-3">
        <Field label="Nom de la guilde" htmlFor={`${id}-name`} className="min-w-0 flex-1 basis-56" error={!trimmed ? 'Le nom ne peut pas être vide.' : undefined}>
          <Input id={`${id}-name`} maxLength={60} value={value} onChange={(e) => setDraft(e.target.value)} autoComplete="off" />
        </Field>
        <div className="flex gap-2">
          {draft != null && (
            <Button variant="ghost" onClick={() => setDraft(null)} disabled={save.isPending}>
              Annuler
            </Button>
          )}
          <Button type="submit" variant="primary" loading={save.isPending} disabled={!dirty || !trimmed}>
            Enregistrer
          </Button>
        </div>
      </form>
      <ErrorBox error={save.error} className="mt-3" />
      {armory.source === 'battlenet' ? (
        <ArmoryGuildStatus settings={settings} />
      ) : armory.source === 'raiderio' ? (
        <p className="mt-3 text-sm text-ink-faint">
          Sans clé Battle.net, l’armurerie ne donne pas la liste des membres : les persos sont cherchés sur Raider.IO.
        </p>
      ) : null}
    </Card>
  )
}

/**
 * Whether the guild name matches a guild on the armory, with a way to ask again. "Not found" is
 * only said when the armory answered so: a lookup that failed or is still running says that.
 */
function ArmoryGuildStatus({ settings }: { settings: Settings }) {
  const check = useCheckArmoryGuild()
  const toast = useToast()
  const guild = settings.armoryGuild
  const status = guild ? 'found' : settings.armoryGuildStatus
  const verify = () =>
    check.mutate(undefined, {
      onSuccess: (s) => {
        if (s.armoryGuild) toast.ok(`Guilde trouvée sur l’armurerie : ${s.armoryGuild.name}`)
        else toast.info(`« ${s.guildName} » est introuvable sur l’armurerie : vérifie le nom exact, accents compris.`)
      },
    })
  let text: ReactNode
  switch (status) {
    case 'found':
      text = guild && (
        <>
          <span className="text-ok">Trouvée sur l’armurerie :</span> <strong className="font-semibold">{guild.name}</strong>,{' '}
          {pluralize(guild.memberCount, 'membre', 'membres')}. Ses membres sont proposés en premier quand on ajoute un perso.
        </>
      )
      break
    case 'not_found':
      text = 'Pas trouvée sur l’armurerie : écris le nom exact de la guilde en jeu, accents compris.'
      break
    case 'failed':
      // The server's message says what failed and when to try again.
      text = settings.armoryGuildError
        ? `La guilde n’a pas pu être vérifiée. ${settings.armoryGuildError}`
        : 'La guilde n’a pas pu être vérifiée : l’armurerie n’a pas répondu.'
      break
    case 'pending':
      text = (
        <span className="inline-flex items-center gap-2">
          <Spinner className="size-4 shrink-0" /> On cherche la guilde sur l’armurerie…
        </span>
      )
      break
    default:
      text = 'Pas encore cherchée sur l’armurerie.'
  }
  const tone = status === 'found' ? 'ok' : status === 'not_found' || status === 'failed' ? 'warn' : 'neutral'
  return (
    <div className="mt-4 flex flex-col gap-2">
      <div
        role={status === 'pending' ? 'status' : undefined}
        className={clsx(
          'flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-lg border px-3 py-2.5 text-sm',
          tone === 'ok' ? 'border-ok/35 bg-ok/10' : tone === 'warn' ? 'border-warn/40 bg-warn/10' : 'border-line-strong bg-surface-2/70',
        )}
      >
        <p className={clsx('min-w-0 flex-1 basis-64', tone === 'warn' ? 'text-warn' : tone === 'ok' ? 'text-ink' : 'text-ink-muted')}>
          {text}
        </p>
        <Button size="sm" onClick={verify} loading={check.isPending}>
          Vérifier sur l’armurerie
        </Button>
      </div>
      {/* A failure the box above already shows is not repeated. */}
      {!(check.error && status === 'failed') && <ErrorBox error={check.error} />}
    </div>
  )
}
