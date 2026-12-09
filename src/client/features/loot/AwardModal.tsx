// Officers add an award by hand (an item the add-on missed) or correct one: winner, kind,
// roll, boss, note.

import { useId, useState, type FormEvent } from 'react'
import type { LootAddInput, LootPatchInput } from '../../api.ts'
import { CLASS_LIST } from '../../../shared/game/classes.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import { LOOT_KINDS, LOOT_KIND_LABELS, LOOT_KIND_SHORT, type LootAward, type LootKind } from '../../../shared/loot.ts'
import type { ClassKey, RaidDetail } from '../../../shared/types.ts'
import { Button, Checkbox, ErrorBox, Field, Input, Modal, Segmented, Select, useToast } from '../../components/ui.tsx'
import { characterLabel } from './stats.ts'
import { LootItem } from './LootBits.tsx'
import { useLootAdd, useLootUpdate } from './mutations.ts'

const OTHER = 'autre'
const MAX_ROLL = 1_000_000

interface WinnerOption {
  value: string
  label: string
}

/** The raid's sign-ups (and the current winner, signed up or not), by name. */
function winnerOptions(raid: RaidDetail, award: LootAward | null): WinnerOption[] {
  const options = new Map<string, WinnerOption>()
  for (const su of raid.signups) options.set(`c:${su.characterId}`, { value: `c:${su.characterId}`, label: characterLabel(su.character) })
  if (award?.character)
    options.set(`c:${award.character.id}`, { value: `c:${award.character.id}`, label: characterLabel(award.character) })
  return [...options.values()].sort((a, b) => a.label.localeCompare(b.label, 'fr'))
}

export function AwardModal({ raid, award, onClose }: { raid: RaidDetail; award: LootAward | null; onClose: () => void }) {
  const ids = useId()
  const toast = useToast()
  const add = useLootAdd(raid.id)
  const update = useLootUpdate()
  const bosses = RAIDS[raid.instance]?.bosses ?? []
  const options = winnerOptions(raid, award)

  const initialWinner = award ? (award.character ? `c:${award.character.id}` : OTHER) : ''
  const [item, setItem] = useState('')
  const [winner, setWinner] = useState(initialWinner)
  const [otherName, setOtherName] = useState(award && !award.character ? award.playerName : '')
  const [otherClass, setOtherClass] = useState<ClassKey | ''>(award && !award.character ? (award.playerClass ?? '') : '')
  const [kind, setKind] = useState<LootKind>(award?.kind ?? 'ms')
  const [roll, setRoll] = useState(award?.roll != null ? String(award.roll) : '')
  const [bossKey, setBossKey] = useState(award?.bossKey ?? '')
  const [note, setNote] = useState(award?.note ?? '')
  const [traded, setTraded] = useState(award?.traded ?? true)
  const [errors, setErrors] = useState<{ item?: string; winner?: string; roll?: string }>({})
  const [error, setError] = useState<unknown>(null)

  const rollValue = roll.trim() === '' ? null : Number(roll)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const found: typeof errors = {}
    if (!award && !item.trim()) found.item = 'Donne le numéro de l’objet ou son lien Wowhead.'
    if (!winner) found.winner = 'Choisis le gagnant.'
    else if (winner === OTHER && !otherName.trim()) found.winner = 'Écris le nom du gagnant.'
    if (rollValue != null && (!Number.isInteger(rollValue) || rollValue < 0 || rollValue > MAX_ROLL)) found.roll = 'Un nombre entier, de 0 à 1 000 000.'
    setErrors(found)
    if (Object.keys(found).length > 0) return
    setError(null)

    const who =
      winner === OTHER
        ? { characterId: null, playerName: otherName.trim(), playerClass: otherClass || null }
        : { characterId: Number(winner.slice(2)) }
    const done = (message: string) => () => {
      toast.ok(message)
      onClose()
    }

    if (!award) {
      const input: LootAddInput = { item: item.trim(), ...who, kind, roll: rollValue, bossKey: bossKey || null, note: note.trim() || null }
      add.mutate(input, { onSuccess: done('Objet ajouté au butin'), onError: setError })
      return
    }
    const patch: LootPatchInput = {}
    const winnerChanged =
      winner !== initialWinner ||
      (winner === OTHER && (otherName.trim() !== award.playerName || (otherClass || null) !== award.playerClass))
    if (winnerChanged) Object.assign(patch, who)
    if (kind !== award.kind) patch.kind = kind
    if (rollValue !== award.roll) patch.roll = rollValue
    if ((bossKey || null) !== award.bossKey) patch.bossKey = bossKey || null
    if ((note.trim() || null) !== award.note) patch.note = note.trim() || null
    if (traded !== award.traded) patch.traded = traded
    if (Object.keys(patch).length === 0) {
      onClose()
      return
    }
    update.mutate({ id: award.id, patch }, { onSuccess: done('Correction enregistrée'), onError: setError })
  }

  const busy = add.isPending || update.isPending
  return (
    <Modal
      open
      onClose={onClose}
      title={award ? 'Corriger l’attribution' : 'Ajouter un objet'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Annuler
          </Button>
          <Button variant="primary" type="submit" form={`${ids}-form`} loading={busy}>
            {award ? 'Enregistrer' : 'Ajouter'}
          </Button>
        </>
      }
    >
      <form id={`${ids}-form`} onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {award ? (
          <div className="flex flex-col gap-1">
            <LootItem item={award} />
            {award.source === 'addon' && (
              <p className="text-xs text-ink-faint">
                Importé de l’add-on : un nouvel import de la soirée garde ta correction.
              </p>
            )}
          </div>
        ) : (
          <Field
            label="Objet"
            htmlFor={`${ids}-item`}
            hint="Son numéro, ou son lien Wowhead (…/item=12345)."
            error={errors.item}
          >
            <Input id={`${ids}-item`} autoFocus value={item} onChange={(e) => setItem(e.target.value)} placeholder="18205" />
          </Field>
        )}

        <Field label="Gagnant" htmlFor={`${ids}-winner`} error={winner === OTHER ? undefined : errors.winner}>
          <Select id={`${ids}-winner`} value={winner} onChange={(e) => setWinner(e.target.value)}>
            <option value="" disabled>
              Choisir…
            </option>
            {options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
            <option value={OTHER}>Un autre joueur…</option>
          </Select>
        </Field>
        {winner === OTHER && (
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_11rem]">
            <Field label="Nom en jeu" htmlFor={`${ids}-name`} hint="Prénom Nom, comme en jeu." error={errors.winner}>
              <Input id={`${ids}-name`} value={otherName} maxLength={60} onChange={(e) => setOtherName(e.target.value)} />
            </Field>
            <Field label="Classe" htmlFor={`${ids}-class`}>
              <Select id={`${ids}-class`} value={otherClass} onChange={(e) => setOtherClass(e.target.value as ClassKey | '')}>
                <option value="">Inconnue</option>
                {CLASS_LIST.map((c) => (
                  <option key={c.key} value={c.key}>
                    {c.nameFr}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <span className="text-sm font-medium text-ink">Attribution</span>
          <Segmented
            ariaLabel="Attribution"
            options={LOOT_KINDS.map((k) => ({ key: k, label: LOOT_KIND_SHORT[k], title: LOOT_KIND_LABELS[k] }))}
            value={kind}
            onChange={setKind}
          />
          {LOOT_KIND_LABELS[kind] !== LOOT_KIND_SHORT[kind] && <p className="text-xs text-ink-faint">{LOOT_KIND_LABELS[kind]}</p>}
        </div>

        <div className="grid gap-3 sm:grid-cols-[9rem_minmax(0,1fr)]">
          <Field label="Jet" htmlFor={`${ids}-roll`} error={errors.roll}>
            <Input
              id={`${ids}-roll`}
              inputMode="numeric"
              value={roll}
              onChange={(e) => setRoll(e.target.value.replace(/[^\d]/g, ''))}
              placeholder="—"
            />
          </Field>
          {bosses.length > 0 ? (
            <Field
              label="Boss"
              htmlFor={`${ids}-boss`}
              hint={award && !award.bossKey && award.bossName ? `En jeu : ${award.bossName}` : undefined}
            >
              <Select id={`${ids}-boss`} value={bossKey} onChange={(e) => setBossKey(e.target.value)}>
                <option value="">Aucun (trash, coffre…)</option>
                {bosses.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.nameFr}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <p className="self-end pb-2 text-sm text-ink-faint">
              {award?.bossName ? `Boss en jeu : ${award.bossName}` : 'Sortie sans liste de boss.'}
            </p>
          )}
        </div>

        <Field label="Note" htmlFor={`${ids}-note`}>
          <Input id={`${ids}-note`} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="Facultatif" />
        </Field>
        {award && <Checkbox label="Échangé au gagnant" checked={traded} onChange={(e) => setTraded(e.target.checked)} />}
        <ErrorBox error={error} />
      </form>
    </Modal>
  )
}
