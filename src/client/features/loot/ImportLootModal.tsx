// Officers paste the code of /butin export, check what it would do, then import it.

import { useState, type FormEvent } from 'react'
import { api } from '../../api.ts'
import type { LootImportResult, LootPreview } from '../../../shared/loot.ts'
import type { RaidDetail } from '../../../shared/types.ts'
import { Badge, Button, Checkbox, ErrorBox, Field, Modal, Textarea, clsx, useToast } from '../../components/ui.tsx'
import { formatDay, formatTime, pluralize } from '../../lib/format.ts'
import { KindBadge, LootItem, NotTraded, RollText, Winner } from './LootBits.tsx'
import { useLootImport } from './mutations.ts'

/** Toast after an import: "12 objets importés · 18 présences notées · 3 boss ajoutés". */
export function importedText(res: Pick<LootImportResult, 'awards' | 'attendanceMarked' | 'bossesMarked' | 'movedFrom'>): string {
  const parts = [pluralize(res.awards, 'objet importé', 'objets importés')]
  if (res.attendanceMarked > 0) parts.push(pluralize(res.attendanceMarked, 'présence notée', 'présences notées'))
  if (res.bossesMarked > 0) parts.push(pluralize(res.bossesMarked, 'boss ajouté', 'boss ajoutés'))
  if (res.movedFrom) parts.push(`retiré de « ${res.movedFrom.title} »`)
  return parts.join(' · ')
}

export function ImportLootModal({ raid, open, onClose }: { raid: RaidDetail; open: boolean; onClose: () => void }) {
  const [code, setCode] = useState('')
  const [preview, setPreview] = useState<LootPreview | null>(null)
  const [checking, setChecking] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const [markAttendance, setMarkAttendance] = useState(true)
  const [markBosses, setMarkBosses] = useState(true)
  const importer = useLootImport(raid.id)
  const toast = useToast()

  const close = () => {
    setCode('')
    setPreview(null)
    setError(null)
    setMarkAttendance(true)
    setMarkBosses(true)
    importer.reset()
    onClose()
  }

  const check = async (e?: FormEvent) => {
    e?.preventDefault()
    if (!code.trim()) return
    setChecking(true)
    setError(null)
    try {
      setPreview(await api.previewLoot(raid.id, code))
    } catch (err) {
      setError(err)
    } finally {
      setChecking(false)
    }
  }

  const confirm = () =>
    importer.mutate(
      { code, markAttendance, markBosses },
      {
        onSuccess: (res) => {
          toast.ok(importedText(res))
          close()
        },
        onError: setError,
      },
    )

  const footer = preview ? (
    <>
      <Button
        variant="ghost"
        onClick={() => {
          setPreview(null)
          setError(null)
        }}
      >
        Changer de code
      </Button>
      <Button variant="primary" onClick={confirm} loading={importer.isPending}>
        {preview.replaces ? 'Remplacer l’import' : 'Importer'}
      </Button>
    </>
  ) : (
    <>
      <Button variant="ghost" onClick={close}>
        Annuler
      </Button>
      <Button variant="primary" type="submit" form="loot-code-form" loading={checking} disabled={!code.trim()}>
        Vérifier le code
      </Button>
    </>
  )

  return (
    <Modal open={open} onClose={close} title="Importer le butin" size="lg" footer={footer}>
      {preview ? (
        <div className="flex flex-col gap-4">
          <PreviewSummary preview={preview} />
          <ErrorBox error={error} />
          <fieldset className="flex flex-col gap-2 rounded-lg border border-line bg-surface-2/60 p-3">
            <legend className="px-1 text-sm font-medium text-ink">Reprendre aussi</legend>
            <Checkbox
              label={<AttendanceLabel preview={preview} />}
              checked={markAttendance}
              onChange={(e) => setMarkAttendance(e.target.checked)}
            />
            <Checkbox label={<BossesLabel preview={preview} />} checked={markBosses} onChange={(e) => setMarkBosses(e.target.checked)} />
          </fieldset>
          <PreviewAwards preview={preview} />
        </div>
      ) : (
        <form id="loot-code-form" onSubmit={check} className="flex flex-col gap-3">
          <p className="text-sm text-ink-muted">
            En fin de soirée, le maître du butin tape <code className="text-ink">/butin export</code> en jeu, copie le code de
            la fenêtre (Ctrl+A puis Ctrl+C) et le colle ici. Rien n’est enregistré avant ta confirmation.
          </p>
          <Field label="Code de l’add-on" htmlFor="loot-code">
            <Textarea
              id="loot-code"
              autoFocus
              rows={6}
              spellCheck={false}
              autoComplete="off"
              placeholder="!FRL1!…"
              value={code}
              onChange={(e) => {
                setCode(e.target.value)
                setError(null)
              }}
              className="font-mono text-xs break-all"
            />
          </Field>
          <ErrorBox error={error} />
        </form>
      )}
    </Modal>
  )
}

function PreviewSummary({ preview }: { preview: LootPreview }) {
  const { session } = preview
  return (
    <div className="flex flex-col gap-2">
      <p className="text-sm text-ink">
        Soirée du <span className="font-semibold">{formatDay(session.startedAt)}</span>, {formatTime(session.startedAt)}
        {session.endedAt && ` – ${formatTime(session.endedAt)}`}
        {session.zoneName && ` · ${session.zoneName}`}
        {session.exportedBy && ` · exportée par ${session.exportedBy}`}
      </p>
      <p className="text-sm text-ink-muted">
        {pluralize(preview.awards.length, 'objet attribué', 'objets attribués')} ·{' '}
        {pluralize(preview.reserves.total, 'réservation', 'réservations')} · {pluralize(session.players, 'joueur vu', 'joueurs vus')} en jeu
      </p>
      {preview.replaces && (
        <p className="rounded-lg border border-info/35 bg-info/10 px-3 py-2 text-sm text-info">
          Cette soirée est déjà importée ({pluralize(preview.replaces.awards, 'objet', 'objets')}) : l’importer de nouveau met ses
          objets à jour. Les corrections et retraits des officiers restent.
        </p>
      )}
      {preview.warnings.map((w) => (
        <p key={w.code} role="status" className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn">
          {w.message}
        </p>
      ))}
    </div>
  )
}

function AttendanceLabel({ preview }: { preview: LootPreview }) {
  const { seen, toMark, notSignedUp } = preview.attendance
  return (
    <span className="flex flex-col">
      <span>Noter présents les inscrits vus en jeu</span>
      <span className="text-xs text-ink-faint">
        {seen === 0
          ? 'Aucun inscrit vu en jeu.'
          : toMark === 0
            ? `${pluralize(seen, 'inscrit vu', 'inscrits vus')}, présence déjà notée : rien ne change.`
            : `${pluralize(toMark, 'présence à noter', 'présences à noter')} sur ${pluralize(seen, 'inscrit vu', 'inscrits vus')} (une présence déjà notée ne change pas).`}
        {notSignedUp.length > 0 && ` Vus sans inscription : ${notSignedUp.join(', ')}.`}
      </span>
    </span>
  )
}

function BossesLabel({ preview }: { preview: LootPreview }) {
  const added = preview.bosses.filter((b) => !b.alreadyMarked)
  return (
    <span className="flex flex-col">
      <span>Ajouter les boss tués au bilan</span>
      <span className="text-xs text-ink-faint">
        {preview.bosses.length === 0
          ? 'Aucun boss de ce raid reconnu.'
          : added.length === 0
            ? `${preview.bosses.map((b) => b.name).join(', ')} : déjà notés.`
            : added.map((b) => b.name).join(', ')}
        {preview.otherBosses.length > 0 && ` Non reconnus : ${preview.otherBosses.join(', ')}.`}
      </span>
    </span>
  )
}

function PreviewAwards({ preview }: { preview: LootPreview }) {
  if (preview.awards.length === 0) return null
  return (
    <section aria-label="Objets du code">
      <h3 className="mb-1 text-sm font-semibold text-ink">Objets</h3>
      <ul className="flex flex-col divide-y divide-line rounded-lg border border-line">
        {preview.awards.map((a) => (
          <li
            key={a.uid}
            className={clsx('flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-sm', a.staysRemoved && 'opacity-50')}
          >
            <LootItem
              item={{ itemId: a.itemId, itemName: a.itemName, itemQuality: a.itemQuality, itemIcon: null, bonusIds: a.bonusIds }}
              showIcon={false}
              className="max-w-full"
            />
            <span className="text-ink-faint" aria-hidden="true">
              →
            </span>
            <Winner award={a} isStatic />
            {!a.character && <Badge tone="warn">pas dans le roster</Badge>}
            <KindBadge kind={a.kind} short />
            <RollText roll={a.roll} />
            {a.bossName && <span className="text-xs text-ink-faint">{a.bossName}</span>}
            {!a.traded && !a.staysRemoved && <NotTraded />}
            {a.keepsCorrection && <Badge tone="info">correction gardée</Badge>}
            {a.staysRemoved && <Badge>retiré par un officier</Badge>}
          </li>
        ))}
      </ul>
      {preview.reserves.unmatched.length > 0 && (
        <p className="mt-2 text-xs text-ink-faint">
          Réservations de joueurs hors roster : {preview.reserves.unmatched.join(', ')}.
        </p>
      )}
    </section>
  )
}
