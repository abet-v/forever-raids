// Officer editors of the strategy tab: the notes of a section (shared by every raid of the
// instance) and the assignment lines of a boss (this raid only).

import { useState, type FormEvent } from 'react'
import { api, qk, useApiMutation } from '../../api.ts'
import { Button, ErrorBox, Input, Select, Textarea, useToast } from '../../components/ui.tsx'
import { CharacterName } from '../../components/wow.tsx'
import { ROLE_LABELS_PLURAL, STATUS_LABELS } from '../../../shared/labels.ts'
import { STRAT_LIMITS, type AssignmentRow, type BossAssignments, type StratCharacter, type StratNote } from '../../../shared/strat.ts'
import { PRESENT_STATUSES, type RaidDetail } from '../../../shared/types.ts'
import { PlusIcon } from '../raid/icons.tsx'
import { pickerGroups, roleHint, sameRows } from './strat.ts'

export function NoteEditor({ instance, note, onDone }: { instance: string; note: StratNote; onDone: () => void }) {
  const toast = useToast()
  const [text, setText] = useState(note.text)
  const save = useApiMutation((value: string | null) => api.setStratNote(instance, note.section, value), {
    // Every raid of the instance shows these notes.
    invalidate: (_res, _args, qc) => void qc.invalidateQueries({ queryKey: qk.stratAll }),
  })
  const send = (value: string | null) => {
    if (save.isPending) return
    save.mutate(value, {
      onSuccess: (res) => {
        toast.ok(res.custom ? 'Notes enregistrées pour tous les raids de l’instance' : 'Notes d’origine rétablies')
        onDone()
      },
    })
  }
  const submit = (e: FormEvent) => {
    e.preventDefault()
    send(text)
  }
  // Tall enough for the text, wrapped lines included (about 80 characters a row), within reason.
  const rows = Math.min(22, Math.max(6, text.split('\n').reduce((n, line) => n + Math.max(1, Math.ceil(line.length / 80)), 1)))
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={rows}
        maxLength={STRAT_LIMITS.notes}
        aria-label="Notes"
        className="text-sm leading-relaxed"
        autoFocus
      />
      <p className="text-xs text-ink-faint">
        Une ligne par point, deux espaces devant le tiret pour un sous-point. Ces notes valent pour tous les raids de cette
        instance.
      </p>
      <ErrorBox error={save.error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {note.custom && note.defaultText && (
          <Button variant="ghost" size="sm" onClick={() => send(null)} disabled={save.isPending}>
            Revenir au texte d’origine
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={save.isPending}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
}

interface DraftRow extends AssignmentRow {
  /** Stable key while lines are added and removed. */
  uid: number
}

let nextUid = 1
const draft = (row: AssignmentRow): DraftRow => ({ uid: nextUid++, label: row.label, characterIds: [...row.characterIds] })

export function AssignmentEditor({
  raid,
  assignments,
  characters,
  onDone,
}: {
  raid: RaidDetail
  assignments: BossAssignments
  /** Characters named in the saved lines (some may not be signed up any more). */
  characters: Map<number, StratCharacter>
  onDone: () => void
}) {
  const toast = useToast()
  const [rows, setRows] = useState<DraftRow[]>(() => assignments.rows.map(draft))
  const save = useApiMutation((value: AssignmentRow[] | null) => api.setAssignments(raid.id, assignments.bossKey, value), {
    invalidate: (res, _args, qc) => qc.setQueryData(qk.raidStrat(raid.id), res),
  })
  // Everyone the lines can name: the raid's sign-ups, and whoever the saved lines already name.
  const people = new Map<number, StratCharacter>(characters)
  for (const su of raid.signups) people.set(su.characterId, su.character)

  const update = (uid: number, change: (row: DraftRow) => DraftRow) =>
    setRows((prev) => prev.map((r) => (r.uid === uid ? change(r) : r)))

  const send = (value: AssignmentRow[] | null, message: string) => {
    if (save.isPending) return
    save.mutate(value, {
      onSuccess: () => {
        toast.ok(message)
        onDone()
      },
    })
  }

  // Dropping this raid's lines brings back those of an earlier raid, else the default ones.
  const reset = assignments.from
    ? {
        label: 'Lignes du raid précédent',
        done: 'Lignes du raid précédent rétablies',
        title: `Celles de « ${assignments.from.title} »`,
      }
    : { label: 'Lignes par défaut', done: 'Lignes par défaut rétablies', title: undefined }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const value = rows.map(({ label, characterIds }) => ({ label, characterIds }))
    if (assignments.saved && sameRows(value, assignments.rows)) {
      onDone()
      return
    }
    send(value, 'Assignations enregistrées')
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {rows.length === 0 && <p className="text-sm text-ink-faint">Aucune ligne : ajoute une tâche et les joueurs qui la font.</p>}
      {rows.map((row, i) => {
        const full = row.characterIds.length >= STRAT_LIMITS.playersPerRow
        const groups = pickerGroups(raid.signups, row.characterIds, roleHint(raid.instance, assignments.bossKey, row.label))
        return (
          <fieldset key={row.uid} className="flex min-w-0 flex-col gap-2 rounded-lg border border-line bg-surface-2/50 p-3">
            <legend className="sr-only">Ligne {i + 1}</legend>
            <div className="flex items-center gap-2">
              <Input
                value={row.label}
                onChange={(e) => update(row.uid, (r) => ({ ...r, label: e.target.value }))}
                placeholder="Tâche, par ex. Ralentit Khalith"
                maxLength={STRAT_LIMITS.label}
                aria-label={`Tâche de la ligne ${i + 1}`}
                className="h-9 text-sm"
              />
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRows((prev) => prev.filter((r) => r.uid !== row.uid))}
                aria-label={`Retirer la ligne ${i + 1}`}
                title="Retirer la ligne"
              >
                ✕
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {row.characterIds.map((id) => {
                const c = people.get(id)
                return (
                  <span
                    key={id}
                    className="inline-flex min-w-0 items-center gap-1 rounded-md border border-line-strong bg-surface-3 py-0.5 pr-1 pl-2 text-sm"
                  >
                    {c ? <CharacterName character={c} isStatic showIcon={false} /> : <span className="text-ink-faint">#{id}</span>}
                    <button
                      type="button"
                      onClick={() => update(row.uid, (r) => ({ ...r, characterIds: r.characterIds.filter((x) => x !== id) }))}
                      aria-label={`Retirer ${c?.name ?? 'ce joueur'}`}
                      className="rounded px-1 text-ink-faint transition-colors hover:text-bad"
                    >
                      ✕
                    </button>
                  </span>
                )
              })}
              <Select
                value=""
                onChange={(e) => {
                  const id = Number(e.target.value)
                  if (id > 0) update(row.uid, (r) => ({ ...r, characterIds: [...r.characterIds, id] }))
                }}
                disabled={full || groups.length === 0}
                aria-label={`Ajouter un joueur à la ligne ${i + 1}`}
                className="h-9 w-auto min-w-44 text-sm"
              >
                <option value="">{full ? 'Ligne complète' : groups.length === 0 ? 'Personne de libre' : 'Ajouter un joueur…'}</option>
                {groups.map((g) => (
                  <optgroup key={g.role} label={ROLE_LABELS_PLURAL[g.role]}>
                    {g.signups.map((su) => (
                      <option key={su.characterId} value={su.characterId}>
                        {su.character.name}
                        {PRESENT_STATUSES.includes(su.status) ? '' : ` (${STATUS_LABELS[su.status].toLowerCase()})`}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </div>
          </fieldset>
        )
      })}
      <div>
        <Button
          size="sm"
          icon={<PlusIcon />}
          onClick={() => setRows((prev) => [...prev, draft({ label: '', characterIds: [] })])}
          disabled={rows.length >= STRAT_LIMITS.rows}
        >
          Ajouter une ligne
        </Button>
      </div>
      <ErrorBox error={save.error} />
      <div className="flex flex-wrap items-center justify-end gap-2">
        {assignments.saved && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => send(null, reset.done)}
            disabled={save.isPending}
            title={reset.title}
          >
            {reset.label}
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={onDone}>
          Annuler
        </Button>
        <Button type="submit" variant="primary" size="sm" loading={save.isPending}>
          Enregistrer
        </Button>
      </div>
    </form>
  )
}
