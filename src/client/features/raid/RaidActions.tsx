// Officer actions on a raid: edit, Discord announcement, lock sign-ups, cancel or restore,
// delete.

import { useState } from 'react'
import { useLocation } from 'wouter'
import { useQueryClient } from '@tanstack/react-query'
import { api, invalidateRaid, qk, useApiMutation, useConfig, useSettings, type RaidPatchInput } from '../../api.ts'
import { Button, ConfirmButton, Modal, useToast } from '../../components/ui.tsx'
import type { RaidDetail } from '../../../shared/types.ts'
import { DiscordIcon, ExternalIcon, LockIcon } from './icons.tsx'
import { invalidateRaidPeople } from './mutations.ts'
import { RaidForm } from './RaidForm.tsx'
import { discordMessageUrl } from './roster.ts'

export function RaidActions({ raid }: { raid: RaidDetail }) {
  const discord = useConfig().data?.discord ?? null
  const settings = useSettings(!!discord?.enabled)
  const toast = useToast()
  const qc = useQueryClient()
  const [, navigate] = useLocation()
  const [editing, setEditing] = useState(false)
  const [cancelling, setCancelling] = useState(false)
  const [announcedUrl, setAnnouncedUrl] = useState<string | null>(null)

  const patch = useApiMutation((p: RaidPatchInput) => api.updateRaid(raid.id, p), {
    invalidate: (_res, args, c) => {
      invalidateRaid(c, raid.id)
      // Reopening a done raid changes everyone's attendance; any status shows in their history.
      if (args.status !== undefined) invalidateRaidPeople(c)
    },
  })
  const announce = useApiMutation((_: void) => api.announceRaid(raid.id), {
    invalidate: (_res, _args, c) => invalidateRaid(c, raid.id),
  })
  const remove = useApiMutation((_: void) => api.deleteRaid(raid.id), {
    invalidate: (_res, _args, c) => {
      void c.invalidateQueries({ queryKey: qk.raidsAll })
      // Its sign-ups go with it (attendance, character histories).
      invalidateRaidPeople(c)
    },
  })

  const pendingField = patch.isPending ? patch.variables : undefined
  const messageUrl = raid.discordMessageId
    ? (discordMessageUrl(discord?.guildId ?? settings.data?.discordGuildId, raid.discordChannelId, raid.discordMessageId) ??
      announcedUrl)
    : null
  const discordBlocked = !discord?.enabled
    ? null
    : !discord.ready
      ? 'Bot Discord hors ligne'
      : !discord.channelId
        ? 'Aucun salon d’annonce : règle-le dans Réglages'
        : null
  const showDiscord = !!discord?.enabled && (raid.status === 'planned' || !!raid.discordMessageId)

  const changeStatus = (status: RaidDetail['status'], message: string, after?: () => void) =>
    patch.mutate(
      { status },
      {
        onSuccess: () => {
          toast.ok(message)
          after?.()
        },
        onError: (e) => toast.error(e),
      },
    )

  const toggleLock = () =>
    patch.mutate(
      { signupsLocked: !raid.signupsLocked },
      {
        onSuccess: (saved) => toast.ok(saved.signupsLocked ? 'Inscriptions verrouillées' : 'Inscriptions rouvertes'),
        onError: (e) => toast.error(e),
      },
    )

  const sendAnnouncement = () =>
    announce.mutate(undefined, {
      onSuccess: (res) => {
        setAnnouncedUrl(res.url)
        toast.ok(raid.discordMessageId ? 'Annonce Discord mise à jour' : 'Raid annoncé sur Discord')
      },
      onError: (e) => toast.error(e),
    })

  const deleteRaid = () =>
    remove.mutate(undefined, {
      onSuccess: (res) => {
        navigate('/')
        qc.removeQueries({ queryKey: qk.raid(raid.id) })
        if (res.discordError)
          toast.info(
            `Raid supprimé, mais l’annonce Discord est restée : supprime-la à la main sur Discord (${res.discordError}).`,
          )
        else toast.ok(`« ${raid.title} » supprimé`)
      },
      onError: (e) => toast.error(e),
    })

  return (
    <div role="group" aria-label="Actions officier" className="flex flex-wrap items-center gap-2 border-t border-line px-4 py-3 sm:px-5">
      <Button size="sm" onClick={() => setEditing(true)}>
        Modifier
      </Button>

      {showDiscord && (
        <>
          <Button
            size="sm"
            icon={<DiscordIcon className="text-[#8c94f5]" />}
            onClick={sendAnnouncement}
            loading={announce.isPending}
            disabled={discordBlocked != null}
          >
            {raid.discordMessageId ? 'Mettre à jour sur Discord' : 'Annoncer sur Discord'}
          </Button>
          {discordBlocked && <span className="text-xs text-ink-faint">{discordBlocked}</span>}
          {messageUrl && (
            <a
              href={messageUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded text-sm text-gold hover:underline"
            >
              Voir le message
              <ExternalIcon className="size-3.5" />
            </a>
          )}
        </>
      )}

      {raid.status === 'planned' && (
        <Button
          size="sm"
          icon={<LockIcon className="size-3.5" />}
          onClick={toggleLock}
          loading={pendingField?.signupsLocked !== undefined}
        >
          {raid.signupsLocked ? 'Déverrouiller les inscriptions' : 'Verrouiller les inscriptions'}
        </Button>
      )}

      <span className="hidden flex-1 sm:block" aria-hidden="true" />

      {raid.status === 'planned' && (
        <Button size="sm" variant="ghost" onClick={() => setCancelling(true)}>
          Annuler le raid
        </Button>
      )}
      {raid.status === 'cancelled' && (
        <Button
          size="sm"
          variant="ghost"
          loading={pendingField?.status !== undefined}
          onClick={() => changeStatus('planned', 'Raid rétabli')}
        >
          Rétablir
        </Button>
      )}
      {raid.status === 'done' && (
        <ConfirmButton
          variant="ghost"
          question="Le repasser en prévu ?"
          confirmLabel="Rouvrir"
          loading={pendingField?.status !== undefined}
          onConfirm={() => changeStatus('planned', 'Raid rouvert : il ne compte plus dans la présence')}
        >
          Rouvrir
        </ConfirmButton>
      )}
      <ConfirmButton question="Supprimer ce raid ?" confirmLabel="Supprimer" loading={remove.isPending} onConfirm={deleteRaid}>
        Supprimer
      </ConfirmButton>

      <RaidForm open={editing} onClose={() => setEditing(false)} raid={raid} />

      <Modal open={cancelling} onClose={() => setCancelling(false)} title="Annuler le raid ?" size="sm">
        <p className="text-sm text-ink-muted">
          « {raid.title} » restera visible avec le statut Annulé et les inscriptions seront fermées.
          {raid.discordMessageId ? ' L’annonce Discord sera mise à jour.' : ''} Tu pourras le rétablir ensuite.
        </p>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => setCancelling(false)}>
            Garder le raid
          </Button>
          <Button
            variant="danger"
            loading={pendingField?.status !== undefined}
            onClick={() => changeStatus('cancelled', 'Raid annulé', () => setCancelling(false))}
          >
            Annuler le raid
          </Button>
        </div>
      </Modal>
    </div>
  )
}
