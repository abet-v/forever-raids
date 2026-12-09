// Presentational pieces of the group editor: toolbar, notices, the pool and the slots. The two
// drop zones (pool, slot) register with the editor's DndContext.

import { useId, type ReactNode } from 'react'
import { useDroppable } from '@dnd-kit/core'
import clsx from 'clsx'
import type { Signup } from '../../../shared/types.ts'
import { Badge, Button, ConfirmButton } from '../../components/ui.tsx'
import { classColor } from '../../components/wow.tsx'
import { pluralize } from '../../lib/format.ts'
import { POOL_DROP_ID, slotDropId, type Board, type Slot } from './layout.ts'
import { slotLabel } from './wording.ts'

export function GroupToolbar({
  canFill,
  canClear,
  dirty,
  changeCount,
  saving,
  onFill,
  onClear,
  onDiscard,
  onSave,
}: {
  canFill: boolean
  canClear: boolean
  dirty: boolean
  changeCount: number
  saving: boolean
  onFill: () => void
  onClear: () => void
  onDiscard: () => void
  onSave: () => void
}) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={onFill} disabled={!canFill}>
          Remplir automatiquement
        </Button>
        <Button size="sm" variant="ghost" onClick={onClear} disabled={!canClear}>
          Vider les groupes
        </Button>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {dirty ? (
            <Badge tone="warn">{pluralize(changeCount, 'changement non enregistré', 'changements non enregistrés')}</Badge>
          ) : (
            <span className="text-xs text-ink-faint">Tout est enregistré</span>
          )}
          {/* Not while saving: the save would still land after the discard. */}
          {dirty && !saving && (
            <ConfirmButton variant="ghost" question="Abandonner tes changements ?" confirmLabel="Oui" onConfirm={onDiscard}>
              Abandonner
            </ConfirmButton>
          )}
          <Button size="sm" variant="primary" onClick={onSave} disabled={!dirty} loading={saving}>
            Enregistrer
          </Button>
        </div>
      </div>
      <p className="text-xs text-ink-faint">
        Glisse un joueur sur une place, ou sélectionne-le puis choisis sa place (Échap pour annuler). Le remplissage automatique garde les
        places déjà prises.
      </p>
    </div>
  )
}

export function StaleNotice({ onReset }: { onReset: () => void }) {
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-info/40 bg-info/10 px-3 py-2 text-sm text-info">
      <p className="min-w-0 flex-1">
        Les groupes ont changé sur le serveur pendant que tu éditais. Si tu enregistres, ta version l’emporte pour les joueurs que tu as
        déplacés.
      </p>
      <Button size="sm" variant="ghost" onClick={onReset}>
        Reprendre la version du serveur
      </Button>
    </div>
  )
}

/**
 * Reminder pinned near the bottom of the screen while a player is selected, high enough to stay
 * clear of the toasts. On a phone the pool sits above the groups, so a placed player can be sent
 * back from here too.
 */
export function SelectionBar({
  selection,
  onUnplace,
  onCancel,
}: {
  selection: Signup
  /** Set when the selected player sits in a group. */
  onUnplace: (() => void) | null
  onCancel: () => void
}) {
  return (
    <div className="sticky bottom-20 z-20 flex max-w-full flex-wrap items-center justify-end gap-x-3 gap-y-1.5 self-center rounded-lg border border-gold/50 bg-surface-2/95 py-2 pr-2 pl-3 text-sm shadow-xl shadow-black/50 backdrop-blur">
      <p className="min-w-0 flex-1 basis-52">
        Placer{' '}
        <span className="font-semibold" style={{ color: classColor(selection.character.class) }}>
          {selection.character.name}
        </span>
        {'\u00a0'}: choisis une place libre ou un joueur à échanger.
      </p>
      <div className="flex shrink-0 items-center gap-1.5">
        {onUnplace && (
          <Button size="sm" onClick={onUnplace}>
            Remettre à placer
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onCancel}>
          Annuler
        </Button>
      </div>
    </div>
  )
}

export function PoolPanel({
  board,
  presentCount,
  selection,
  onUnplace,
  renderChip,
}: {
  board: Board
  /** Present players in the raid, placed or not. */
  presentCount: number
  /** The selected player, when it sits in a group (it can go back to the pool). */
  selection: Signup | null
  onUnplace: () => void
  renderChip: (s: Signup) => ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: POOL_DROP_ID })
  const titleId = useId()
  return (
    <aside
      ref={setNodeRef}
      aria-labelledby={titleId}
      className={clsx(
        'flex min-w-0 flex-col rounded-card border bg-surface/90 shadow-lg shadow-black/20 transition-colors lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)]',
        isOver ? 'border-gold bg-gold/5' : 'border-line',
      )}
    >
      <header className="flex items-center justify-between gap-2 border-b border-line px-3 py-2">
        <h3 id={titleId} className="font-display text-sm font-semibold tracking-wide text-gold">
          À placer
        </h3>
        <span className="text-xs text-ink-faint tabular">{board.pool.length}</span>
      </header>
      {selection && (
        <div className="px-2 pt-2">
          <Button size="sm" className="w-full" onClick={onUnplace}>
            Remettre {selection.character.name} à placer
          </Button>
        </div>
      )}
      <div className="scrollbar-thin max-h-72 overflow-y-auto p-2 lg:max-h-none lg:min-h-0 lg:flex-1">
        {board.pool.length === 0 ? (
          <p className={clsx('px-1 py-1.5 text-sm', presentCount > 0 ? 'text-ok' : 'text-ink-faint')}>
            {presentCount > 0 ? 'Tous les présents ont leur place.' : 'Aucun joueur annoncé présent pour l’instant.'}
          </p>
        ) : (
          <ChipGrid players={board.pool} renderChip={renderChip} />
        )}
        {board.maybe.length > 0 && (
          <div className="mt-3">
            <h4 className="px-1 text-xs font-semibold tracking-wider text-ink-faint uppercase">Peut-être ({board.maybe.length})</h4>
            <ChipGrid players={board.maybe} renderChip={renderChip} className="mt-1.5" />
            <p className="mt-1.5 px-1 text-xs text-ink-faint">Jamais placés par le remplissage automatique.</p>
          </div>
        )}
      </div>
    </aside>
  )
}

function ChipGrid({ players, renderChip, className }: { players: readonly Signup[]; renderChip: (s: Signup) => ReactNode; className?: string }) {
  return (
    <ul className={clsx('grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-1', className)}>
      {players.map((s) => (
        <li key={s.id} className="min-w-0">
          {renderChip(s)}
        </li>
      ))}
    </ul>
  )
}

/** One slot of a group: the player sitting there, a "Placer ici" button while someone is selected, or "Libre". */
export function EditorSlot({
  slot,
  occupant,
  selection,
  onPlace,
  renderChip,
}: {
  slot: Slot
  occupant: Signup | null
  selection: Signup | null
  onPlace: (slot: Slot) => void
  renderChip: (s: Signup) => ReactNode
}) {
  const { setNodeRef, isOver } = useDroppable({ id: slotDropId(slot) })
  return (
    <li ref={setNodeRef} className={clsx('min-w-0 rounded-md', isOver && 'ring-2 ring-gold')}>
      {occupant ? (
        renderChip(occupant)
      ) : selection ? (
        <button
          type="button"
          onClick={() => onPlace(slot)}
          aria-label={`Placer ${selection.character.name} : ${slotLabel(slot)}`}
          className="flex h-9 w-full items-center justify-center rounded-md border border-dashed border-gold/60 bg-gold/5 text-xs font-medium text-gold transition-colors hover:bg-gold/15"
        >
          Placer ici
        </button>
      ) : (
        <div className={clsx('flex h-9 items-center rounded-md border border-dashed px-2 text-xs text-ink-faint', isOver ? 'border-gold' : 'border-line')}>
          Libre
        </div>
      )}
    </li>
  )
}
