// Create or edit a raid (officers). The form lives inside the modal body, so it starts
// fresh every time the modal opens.

import { useId, useMemo, useState, type FormEvent } from 'react'
import {
  api,
  invalidateRaid,
  useApiMutation,
  useCharacters,
  useConfig,
  type RaidCreateInput,
  type RaidPatchInput,
} from '../../api.ts'
import { Button, Checkbox, ErrorBox, Field, Input, Modal, Select, Textarea, useToast } from '../../components/ui.tsx'
import { WowIcon } from '../../components/wow.tsx'
import { formatLongDate, formatTime } from '../../lib/format.ts'
import { RAIDS, RAID_LIST } from '../../../shared/game/raids.ts'
import type { Raid } from '../../../shared/types.ts'
import {
  changedFields,
  draftFromRaid,
  newDraft,
  validateDraft,
  withInstance,
  withStart,
  withTitle,
  type DraftErrors,
  type RaidDraft,
} from './draft.ts'
import { invalidateRaidPeople } from './mutations.ts'
import {
  formatDuration,
  formatOpeningDate,
  instanceLabel,
  moveToDate,
  opensLater,
  parseLocalInput,
  sizeEditable,
  startsBeforeOpening,
  suggestTitle,
} from './schedule.ts'

export function RaidForm({
  open,
  onClose,
  raid = null,
  start,
  onSaved,
}: {
  open: boolean
  onClose: () => void
  /** The raid to edit; null to create one. */
  raid?: Raid | null
  /** Start of a new raid (datetime-local value), e.g. a slot picked on the availability page. */
  start?: string | null
  onSaved?: (raid: Raid) => void
}) {
  return (
    <Modal open={open} onClose={onClose} title={raid ? 'Modifier le raid' : 'Nouveau raid'}>
      <RaidFormBody raid={raid} initialStart={start ?? null} onClose={onClose} onSaved={onSaved} />
    </Modal>
  )
}

function RaidFormBody({
  raid,
  initialStart,
  onClose,
  onSaved,
}: {
  raid: Raid | null
  initialStart: string | null
  onClose: () => void
  onSaved?: (raid: Raid) => void
}) {
  const discord = useConfig().data?.discord
  const canAnnounce = !raid && !!discord?.ready && !!discord.channelId
  // What the form opened with: an edit sends only the fields changed since.
  const [opened] = useState<RaidDraft>(() =>
    raid ? draftFromRaid(raid) : newDraft(new Date(), canAnnounce, initialStart ?? undefined),
  )
  const [draft, setDraft] = useState<RaidDraft>(opened)
  const [errors, setErrors] = useState<DraftErrors>({})
  const toast = useToast()
  const characters = useCharacters()
  const uid = useId()
  const id = (key: string) => `${uid}-${key}`
  const now = useMemo(() => new Date(), [])

  const create = useApiMutation((input: RaidCreateInput) => api.createRaid(input), {
    invalidate: (saved, _args, qc) => invalidateRaid(qc, saved.id),
  })
  const update = useApiMutation(({ raidId, patch }: { raidId: number; patch: RaidPatchInput }) => api.updateRaid(raidId, patch), {
    invalidate: (saved, _args, qc) => {
      invalidateRaid(qc, saved.id)
      // Title, date and instance also show in the characters' raid history.
      invalidateRaidPeople(qc)
    },
  })
  const pending = create.isPending || update.isPending

  const info = RAIDS[draft.instance]
  const start = parseLocalInput(draft.start)
  const startIso = start?.toISOString() ?? null
  const openingDate = startsBeforeOpening(draft.instance, start)
  const editableSize = sizeEditable(draft.instance)
  const duration = Number(draft.duration)
  const durationHint =
    draft.duration.trim() && Number.isInteger(duration) && duration >= 15 ? `Soit ${formatDuration(duration)}.` : 'Laisse vide si tu ne sais pas.'

  const instanceHint = (() => {
    if (!info) return undefined
    if (info.availability === 'upcoming') return 'Pas encore dans le jeu : date et taille à confirmer.'
    if (info.availability === 'custom') return 'Sortie libre : choisis la taille.'
    const bosses = `${info.bosses.length} boss`
    return info.opensAt && opensLater(info, now) ? `${bosses}, ouvre le ${formatOpeningDate(info.opensAt)}.` : `${bosses}.`
  })()

  const set = (fn: (d: RaidDraft) => RaidDraft) => setDraft(fn)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (pending) return
    const check = validateDraft(draft)
    if (!check.ok) {
      setErrors(check.errors)
      return
    }
    setErrors({})
    if (raid) {
      // Only what the officer changed: the rest may have been changed by another officer
      // since the form opened.
      const before = validateDraft(opened)
      const patch = before.ok ? changedFields(before.value, check.value) : check.value
      if (Object.keys(patch).length === 0) {
        toast.info('Aucun changement à enregistrer')
        onClose()
        return
      }
      update.mutate(
        { raidId: raid.id, patch },
        {
          onSuccess: (saved) => {
            toast.ok(saved.discordMessageId ? 'Raid mis à jour, l’annonce Discord suit' : 'Raid mis à jour')
            onSaved?.(saved)
            onClose()
          },
        },
      )
      return
    }
    const announce = canAnnounce && draft.announce
    create.mutate(
      { ...check.value, announce },
      {
        onSuccess: (saved) => {
          if (announce && (saved.discordError || !saved.discordMessageId))
            toast.info(
              `Raid créé, mais l’annonce Discord n’est pas partie${saved.discordError ? ` (${saved.discordError})` : ''} : relance-la depuis la page du raid.`,
            )
          else toast.ok(announce ? 'Raid créé et annoncé sur Discord' : 'Raid créé')
          onSaved?.(saved)
          onClose()
        },
      },
    )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-4">
      <Field label="Instance" htmlFor={id('instance')} hint={instanceHint}>
        <div className="flex items-center gap-2">
          <WowIcon name={info?.icon} size="md" />
          <Select id={id('instance')} value={draft.instance} onChange={(e) => set((d) => withInstance(d, e.target.value))}>
            {RAID_LIST.map((r) => (
              <option key={r.key} value={r.key}>
                {instanceLabel(r, now)}
              </option>
            ))}
          </Select>
        </div>
      </Field>

      <Field label="Titre" htmlFor={id('title')} error={errors.title} hint={draft.titleEdited ? undefined : 'Proposé d’après le raid et le jour.'}>
        <Input
          id={id('title')}
          value={draft.title}
          maxLength={120}
          placeholder={suggestTitle(draft.instance, start)}
          onChange={(e) => set((d) => withTitle(d, e.target.value))}
          aria-invalid={errors.title ? true : undefined}
        />
      </Field>

      <Field
        label="Date et heure"
        htmlFor={id('start')}
        error={errors.start}
        hint={startIso ? `${formatLongDate(startIso)} à ${formatTime(startIso)}, heure de ton appareil.` : undefined}
      >
        <Input
          id={id('start')}
          type="datetime-local"
          value={draft.start}
          onChange={(e) => set((d) => withStart(d, e.target.value))}
          aria-invalid={errors.start ? true : undefined}
        />
      </Field>
      {openingDate && (
        <p className="-mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn">
          {info?.nameFr ?? 'Ce raid'} n’ouvre que le {formatOpeningDate(openingDate)}.
          <button
            type="button"
            className="rounded font-medium underline underline-offset-4 hover:text-gold-strong"
            onClick={() => set((d) => withStart(d, moveToDate(d.start, openingDate)))}
          >
            Caler le raid sur le {formatOpeningDate(openingDate, 'short')}
          </button>
        </p>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Durée (minutes)" htmlFor={id('duration')} error={errors.duration} hint={durationHint}>
          <Input
            id={id('duration')}
            type="number"
            inputMode="numeric"
            min={15}
            max={1440}
            step={15}
            value={draft.duration}
            onChange={(e) => set((d) => ({ ...d, duration: e.target.value }))}
            aria-invalid={errors.duration ? true : undefined}
          />
        </Field>
        <Field
          label="Taille"
          htmlFor={id('size')}
          error={errors.size}
          hint={editableSize ? 'De 5 à 40 joueurs.' : 'Taille fixe sur Forever.'}
        >
          <Input
            id={id('size')}
            type="number"
            inputMode="numeric"
            min={5}
            max={40}
            disabled={!editableSize}
            value={editableSize ? draft.size : String(info?.size ?? draft.size)}
            onChange={(e) => set((d) => ({ ...d, size: e.target.value }))}
            aria-invalid={errors.size ? true : undefined}
          />
        </Field>
      </div>

      <Field label="Raid lead" htmlFor={id('leader')} hint="Optionnel.">
        <Input
          id={id('leader')}
          list={id('leaders')}
          maxLength={60}
          autoComplete="off"
          value={draft.leader}
          onChange={(e) => set((d) => ({ ...d, leader: e.target.value }))}
        />
        <datalist id={id('leaders')}>
          {(characters.data ?? []).map((c) => (
            <option key={c.id} value={c.name} />
          ))}
        </datalist>
      </Field>

      <Field label="Description" htmlFor={id('description')} hint="Consignes, consommables, point de rendez-vous… Optionnel.">
        <Textarea
          id={id('description')}
          rows={3}
          maxLength={2000}
          value={draft.description}
          onChange={(e) => set((d) => ({ ...d, description: e.target.value }))}
        />
      </Field>

      {canAnnounce && (
        <Checkbox
          label={`Annoncer sur Discord${discord?.channelName ? ` dans #${discord.channelName}` : ''}`}
          checked={draft.announce}
          onChange={(e) => set((d) => ({ ...d, announce: e.target.checked }))}
        />
      )}

      <ErrorBox error={create.error ?? update.error} />
      <div className="flex flex-wrap justify-end gap-2 border-t border-line pt-4">
        <Button variant="ghost" onClick={onClose}>
          Annuler
        </Button>
        <Button type="submit" variant="primary" loading={pending}>
          {raid ? 'Enregistrer' : 'Créer le raid'}
        </Button>
      </div>
    </form>
  )
}
