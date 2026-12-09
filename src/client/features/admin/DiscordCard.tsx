// Discord bot: status, invite link, announcement channel, mentioned role, reminder, events.

import { useId, useState, type FormEvent } from 'react'
import type { PublicConfig, Settings } from '../../../shared/types.ts'
import { useDiscordChannels, useDiscordRoles } from '../../api.ts'
import { Badge, Button, Card, Checkbox, ErrorBox, Field, Select, useToast } from '../../components/ui.tsx'
import { ExternalLink } from '../character/bits.tsx'
import { BOT_STATE_LABELS, botState, groupChannels, reminderLabel, reminderOptions, type BotState } from './discord.ts'
import { useSaveSettings } from './hooks.ts'

type DiscordFields = Pick<Settings, 'discordChannelId' | 'announceRoleId' | 'reminderMinutes' | 'discordEvents'>
const FIELDS = ['discordChannelId', 'announceRoleId', 'reminderMinutes', 'discordEvents'] as const satisfies readonly (keyof DiscordFields)[]

const STATE_TONES: Record<BotState, 'ok' | 'bad' | 'neutral'> = {
  connected: 'ok',
  offline: 'bad',
  unconfigured: 'neutral',
}

export function DiscordCard({ settings, discord }: { settings: Settings; discord: PublicConfig['discord'] }) {
  const state = botState(discord)
  return (
    <Card
      title="Discord"
      subtitle="Le bot annonce les raids, prend les inscriptions et rappelle l’heure."
      actions={<Badge tone={STATE_TONES[state]}>Bot {BOT_STATE_LABELS[state]}</Badge>}
    >
      {state === 'unconfigured' ? (
        <p className="max-w-2xl text-sm text-ink-muted">
          Le bot n’est pas configuré : le secret <code className="rounded bg-surface-3 px-1 text-ink">DISCORD_TOKEN</code> manque
          sur le serveur. Ajoute-le avec{' '}
          <code className="rounded bg-surface-3 px-1 whitespace-nowrap text-ink">fly secrets set DISCORD_TOKEN=…</code>, le site redémarre et le bot
          se connecte tout seul.
        </p>
      ) : (
        <DiscordForm settings={settings} discord={discord} state={state} />
      )}
    </Card>
  )
}

function DiscordForm({ settings, discord, state }: { settings: Settings; discord: PublicConfig['discord']; state: BotState }) {
  const id = useId()
  const channels = useDiscordChannels(true)
  const roles = useDiscordRoles(true)
  const save = useSaveSettings()
  const toast = useToast()
  const [draft, setDraft] = useState<Partial<DiscordFields>>({})

  const get = <K extends keyof DiscordFields>(key: K): DiscordFields[K] => {
    const v = draft[key]
    return v === undefined ? settings[key] : v
  }
  const set = <K extends keyof DiscordFields>(key: K, value: DiscordFields[K]) => setDraft((d) => ({ ...d, [key]: value }))
  const changed = FIELDS.filter((k) => draft[k] !== undefined && draft[k] !== settings[k])

  const channelId = get('discordChannelId')
  const roleId = get('announceRoleId')
  const groups = groupChannels(channels.data ?? [])
  const channelKnown = !channelId || !channels.data || channels.data.some((c) => c.id === channelId)
  const role = roles.data?.find((r) => r.id === roleId) ?? null
  const roleKnown = !roleId || !roles.data || !!role

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (changed.length === 0) return
    const patch = Object.fromEntries(changed.map((k) => [k, draft[k]])) as Partial<Settings>
    save.mutate(patch, {
      onSuccess: () => {
        setDraft({})
        toast.ok('Réglages Discord enregistrés')
      },
    })
  }

  const unknownChannelLabel =
    channelId && discord.channelId === channelId && discord.channelName ? `#${discord.channelName}` : `Salon introuvable (${channelId})`

  return (
    <form onSubmit={submit} className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-2/60 px-3 py-2.5 text-sm">
        <p className="text-ink-muted">
          Serveur : <span className="text-ink">{discord.guildName ?? 'aucun'}</span>
          {discord.channelName && (
            <>
              {' '}
              · annonces dans <span className="text-ink">#{discord.channelName}</span>
            </>
          )}
        </p>
        {discord.inviteUrl && <ExternalLink href={discord.inviteUrl}>Inviter le bot</ExternalLink>}
      </div>
      {state === 'offline' && (
        <p className="-mt-2 text-sm text-warn">
          Le bot ne répond pas pour l’instant : les listes de salons et de rôles peuvent rester vides le temps qu’il se reconnecte.
        </p>
      )}
      {state === 'connected' && !discord.guildName && (
        <p className="-mt-2 text-sm text-warn">
          {discord.inviteUrl
            ? 'Le bot n’est sur aucun serveur : invite-le avec le bouton ci-dessus.'
            : 'Le bot n’est sur aucun serveur : invite-le sur le serveur Discord de la guilde.'}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Salon des annonces" htmlFor={`${id}-channel`} hint="Le bot y poste chaque raid avec ses boutons d’inscription.">
          <Select
            id={`${id}-channel`}
            value={channelId ?? ''}
            disabled={channels.isPending}
            onChange={(e) => set('discordChannelId', e.target.value || null)}
          >
            <option value="">{channels.isPending ? 'Chargement des salons…' : 'Aucun salon'}</option>
            {!channelKnown && channelId && <option value={channelId}>{unknownChannelLabel}</option>}
            {groups.map((g) =>
              g.parent ? (
                <optgroup key={`p:${g.parent}`} label={g.parent}>
                  {g.channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </optgroup>
              ) : (
                g.channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    #{c.name}
                  </option>
                ))
              ),
            )}
          </Select>
        </Field>

        <Field label="Rôle à mentionner" htmlFor={`${id}-role`} hint="Mentionné dans chaque annonce de raid.">
          <Select
            id={`${id}-role`}
            value={roleId ?? ''}
            disabled={roles.isPending}
            onChange={(e) => set('announceRoleId', e.target.value || null)}
          >
            <option value="">{roles.isPending ? 'Chargement des rôles…' : 'Personne'}</option>
            {!roleKnown && roleId && <option value={roleId}>Rôle introuvable ({roleId})</option>}
            {roles.data?.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name.startsWith('@') ? r.name : `@${r.name}`}
                {r.mentionable ? '' : ' (non mentionnable)'}
              </option>
            ))}
          </Select>
        </Field>

        {role && !role.mentionable && (
          <p role="note" className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn sm:col-span-2">
            {role.name.startsWith('@') ? role.name : `@${role.name}`} n’est pas mentionnable : l’annonce ne préviendra personne, sauf si
            le bot a la permission de mentionner @everyone. Sur Discord, ouvre les réglages du rôle et autorise tout le monde à le
            @mentionner.
          </p>
        )}

        <Field label="Rappel avant le raid" htmlFor={`${id}-reminder`} hint="Le bot mentionne les inscrits peu avant l’heure.">
          <Select
            id={`${id}-reminder`}
            value={String(get('reminderMinutes'))}
            onChange={(e) => set('reminderMinutes', Number(e.target.value))}
          >
            {reminderOptions(settings.reminderMinutes).map((m) => (
              <option key={m} value={m}>
                {reminderLabel(m)}
              </option>
            ))}
          </Select>
        </Field>

        <div className="flex flex-col justify-center gap-1.5">
          <Checkbox
            label="Créer un événement Discord pour chaque raid"
            checked={get('discordEvents')}
            onChange={(e) => set('discordEvents', e.target.checked)}
          />
          <p className="text-xs text-ink-faint">Le raid apparaît dans les événements du serveur. « Intéressé » n’y vaut pas inscription.</p>
        </div>
      </div>

      {(channels.error || roles.error) && (
        <div className="flex flex-wrap items-center gap-3">
          <ErrorBox error={channels.error ?? roles.error} className="flex-1" />
          <Button
            size="sm"
            loading={channels.isFetching || roles.isFetching}
            onClick={() => {
              void channels.refetch()
              void roles.refetch()
            }}
          >
            Réessayer
          </Button>
        </div>
      )}
      <ErrorBox error={save.error} />

      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        {changed.length > 0 && (
          <Button variant="ghost" onClick={() => setDraft({})} disabled={save.isPending}>
            Annuler
          </Button>
        )}
        <Button type="submit" variant="primary" loading={save.isPending} disabled={changed.length === 0}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
}
