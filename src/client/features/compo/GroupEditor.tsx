// Group editor for officers. Two ways to move players: drag and drop (@dnd-kit: mouse, or a long
// press on touch screens), or press a player then press a slot, which also works with the
// keyboard (Escape cancels). Moves stay in the draft store until "Enregistrer".

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  DndContext,
  DragOverlay,
  MouseSensor,
  TouchSensor,
  pointerWithin,
  rectIntersection,
  useSensor,
  useSensors,
  type Announcements,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import clsx from 'clsx'
import { isPresent } from '../../../shared/compo.ts'
import { deName } from '../../../shared/text.ts'
import type { RaidDetail, Signup } from '../../../shared/types.ts'
import { api, invalidateRaid, qk } from '../../api.ts'
import { EmptyState, useToast } from '../../components/ui.tsx'
import { pluralize } from '../../lib/format.ts'
import { autoAssignGroups } from './autoAssign.ts'
import { getGroupDraft, setGroupDraft, trackGroupsEditor, useGroupDraft, type GroupDraft } from './draftStore.ts'
import { EditorSlot, GroupToolbar, PoolPanel, SelectionBar, StaleNotice } from './EditorParts.tsx'
import { GroupCard } from './GroupCard.tsx'
import {
  buildBoard,
  clearedOverrides,
  diffAssignments,
  effectivePlacements,
  isOnBoard,
  moveTo,
  normalizeOverrides,
  parseChipDragId,
  parseDropId,
  placementSignature,
  sameSlot,
  withPlacements,
  type Assignment,
  type Overrides,
  type Slot,
} from './layout.ts'
import { ChipPreview, DraggableChip } from './PlayerChip.tsx'
import { describePlayer, dropTargetText, moveMessage, slotLabel } from './wording.ts'

const NO_OVERRIDES: Overrides = new Map()

/** Pointer position first (precise on small slots), rectangle overlap as a fallback. */
const collisionDetection: CollisionDetection = (args) => {
  const hits = pointerWithin(args)
  return hits.length > 0 ? hits : rectIntersection(args)
}

export function GroupEditor({ raid }: { raid: RaidDetail }) {
  const toast = useToast()
  const qc = useQueryClient()
  const { signups, size } = raid
  const draft = useGroupDraft(raid.id)
  const overrides = draft?.overrides ?? NO_OVERRIDES

  const placements = useMemo(() => effectivePlacements(signups, size, overrides), [signups, size, overrides])
  const board = useMemo(() => buildBoard(signups, size, placements), [signups, size, placements])
  const changes = useMemo(() => diffAssignments(signups, placements), [signups, placements])
  const serverSignature = useMemo(() => placementSignature(signups), [signups])
  const byId = useMemo(() => new Map(signups.map((s) => [s.id, s])), [signups])
  const present = useMemo(() => signups.filter(isPresent), [signups])
  const dirty = draft != null && changes.length > 0
  const stale = draft != null && draft.baseSignature !== serverSignature

  const [selectedId, setSelectedId] = useState<number | null>(null)
  const [draggingId, setDraggingId] = useState<number | null>(null)
  const [announcement, setAnnouncement] = useState('')
  const chipElements = useRef(new Map<number, HTMLElement>())
  const pendingFocus = useRef<number | null>(null)

  const selectedSignup = selectedId != null ? byId.get(selectedId) : undefined
  const selection = selectedSignup && isOnBoard(selectedSignup) ? selectedSignup : null
  const selectionSlot = selection ? (placements.get(selection.id) ?? null) : null
  const dragging = draggingId != null ? (byId.get(draggingId) ?? null) : null

  // A draft that no longer differs from the server (someone saved the same moves) is dropped.
  useEffect(() => {
    if (draft && changes.length === 0) setGroupDraft(raid.id, null)
  }, [draft, changes.length, raid.id])

  // Reminder when leaving the tab with unsaved moves (the draft itself is kept).
  useEffect(
    () => trackGroupsEditor(raid.id, () => toast.info('Groupes pas encore enregistrés : ton brouillon t’attend dans l’onglet Groupes.')),
    [raid.id, toast],
  )

  // The selected player left the board (now absent, bench...).
  useEffect(() => {
    if (selectedId != null && !selection) setSelectedId(null)
  }, [selectedId, selection])

  useEffect(() => {
    if (selectedId == null) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      pendingFocus.current = selectedId
      setSelectedId(null)
      setAnnouncement('Sélection annulée.')
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [selectedId])

  // After a move, keep the keyboard focus on the player who moved.
  useLayoutEffect(() => {
    const id = pendingFocus.current
    if (id == null) return
    pendingFocus.current = null
    chipElements.current.get(id)?.focus({ preventScroll: true })
  })

  const registerElement = useCallback((id: number, el: HTMLElement | null) => {
    if (el) chipElements.current.set(id, el)
    else chipElements.current.delete(id)
  }, [])

  const commit = (next: Overrides) => {
    const normalized = normalizeOverrides(next, signups)
    setGroupDraft(raid.id, normalized.size > 0 ? { overrides: normalized, baseSignature: draft?.baseSignature ?? serverSignature } : null)
  }

  const move = (id: number, target: Slot | null) => {
    const mover = byId.get(id)
    if (!mover) return
    const from = placements.get(id) ?? null
    setSelectedId(null)
    if (sameSlot(from, target)) return
    const occupant = target ? (board.groups[target.groupNo - 1]?.slots[target.groupPos] ?? null) : null
    commit(moveTo(placements, overrides, id, target))
    pendingFocus.current = id
    setAnnouncement(moveMessage(mover.character.name, target, occupant?.character.name ?? null, from != null))
  }

  const pressChip = (id: number) => {
    const name = byId.get(id)?.character.name ?? ''
    if (selectedId == null || !selection) {
      setSelectedId(id)
      setAnnouncement(`${name} sélectionné : choisis une place.`)
      return
    }
    if (selectedId === id) {
      setSelectedId(null)
      setAnnouncement('Sélection annulée.')
      return
    }
    const slot = placements.get(id)
    if (slot) move(selectedId, slot)
    else {
      setSelectedId(id)
      setAnnouncement(`${name} sélectionné : choisis une place.`)
    }
  }

  const cancelSelection = () => {
    if (selectedId != null) pendingFocus.current = selectedId
    setSelectedId(null)
    setAnnouncement('Sélection annulée.')
  }

  const autoFill = () => {
    const result = autoAssignGroups(withPlacements(signups, placements), size)
    const next = new Map(overrides)
    let placed = 0
    for (const [id, slot] of result) {
      if (sameSlot(placements.get(id), slot)) continue
      next.set(id, slot)
      placed++
    }
    if (placed === 0) {
      toast.info(board.pool.length === 0 ? 'Tout le monde a déjà sa place.' : 'Plus aucune place libre : le raid est complet.')
      return
    }
    setSelectedId(null)
    commit(next)
    const left = board.pool.length - placed
    toast.ok(
      `${pluralize(placed, 'joueur placé', 'joueurs placés')}${left > 0 ? `, ${left} sans place : le raid est complet` : ''}. Vérifie puis enregistre.`,
    )
  }

  const clearAll = () => {
    setSelectedId(null)
    commit(clearedOverrides(placements, overrides))
    toast.info('Groupes vidés. Enregistre pour valider, ou abandonne tes changements.')
  }

  const discard = () => {
    setSelectedId(null)
    setGroupDraft(raid.id, null)
  }

  const save = useMutation({
    mutationFn: ({ assignments }: { assignments: Assignment[]; sent: GroupDraft | null }) => api.setGroups(raid.id, assignments),
    onSuccess: (saved, { sent }) => {
      qc.setQueryData<RaidDetail>(qk.raid(raid.id), (old) => (old ? { ...old, signups: saved } : old))
      // Moves made while the request was running stay in the draft, measured against the saved layout.
      const current = getGroupDraft(raid.id)
      if (current === sent) setGroupDraft(raid.id, null)
      else if (current)
        setGroupDraft(raid.id, { overrides: normalizeOverrides(current.overrides, saved), baseSignature: placementSignature(saved) })
      invalidateRaid(qc, raid.id)
      toast.ok('Groupes enregistrés')
    },
    onError: (err) => {
      toast.error(err)
      invalidateRaid(qc, raid.id)
    },
  })

  // Drag and drop -----------------------------------------------------------
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  )
  const knownName = (id: UniqueIdentifier) => {
    const signupId = parseChipDragId(id)
    return signupId != null ? byId.get(signupId)?.character.name : undefined
  }
  const nameOf = (id: UniqueIdentifier) => knownName(id) ?? 'Le joueur'
  const dropName = (id: UniqueIdentifier) => dropTargetText(parseDropId(id))
  const announcements: Announcements = {
    onDragStart: ({ active }) => `${nameOf(active.id)} pris.`,
    onDragOver: ({ active, over }) => (over ? `${nameOf(active.id)} au-dessus de ${dropName(over.id)}.` : undefined),
    onDragEnd: ({ active, over }) => (over ? `${nameOf(active.id)} posé sur ${dropName(over.id)}.` : `${nameOf(active.id)} relâché.`),
    // Not "Déplacement de Le joueur" when the sign-up is gone.
    onDragCancel: ({ active }) => {
      const name = knownName(active.id)
      return name ? `Déplacement ${deName(name)} annulé.` : 'Déplacement annulé.'
    },
  }
  const onDragStart = (e: DragStartEvent) => {
    setSelectedId(null)
    setDraggingId(parseChipDragId(e.active.id))
  }
  const onDragEnd = (e: DragEndEvent) => {
    setDraggingId(null)
    const id = parseChipDragId(e.active.id)
    const target = parseDropId(e.over?.id)
    if (id != null && target !== undefined) move(id, target)
  }

  if (placements.size === 0 && board.pool.length === 0 && board.maybe.length === 0)
    return (
      <EmptyState title="Personne à placer pour l’instant">
        Les joueurs inscrits comme présents, en retard ou peut-être apparaîtront ici.
      </EmptyState>
    )

  const chipLabel = (s: Signup): string => {
    const slot = placements.get(s.id)
    const where = slot ? slotLabel(slot) : 'à placer'
    if (selection && selection.id !== s.id && slot) return `Échanger ${selection.character.name} avec ${describePlayer(s)}, ${where}`
    return `${describePlayer(s)}, ${where}`
  }
  const renderChip = (s: Signup) => (
    <DraggableChip
      key={s.id}
      signup={s}
      selected={selection?.id === s.id}
      label={chipLabel(s)}
      onPress={pressChip}
      registerElement={registerElement}
    />
  )

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={collisionDetection}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragCancel={() => setDraggingId(null)}
      accessibility={{
        announcements,
        screenReaderInstructions: { draggable: 'Sélectionne un joueur avec Entrée, puis choisis une place. Échap annule.' },
      }}
    >
      <div className="flex flex-col gap-4">
        <GroupToolbar
          canFill={board.pool.length > 0}
          canClear={placements.size > 0}
          dirty={dirty}
          changeCount={changes.length}
          saving={save.isPending}
          onFill={autoFill}
          onClear={clearAll}
          onDiscard={discard}
          onSave={() => save.mutate({ assignments: changes, sent: draft })}
        />
        {stale && <StaleNotice onReset={discard} />}

        <div className="grid items-start gap-4 lg:grid-cols-[15rem_minmax(0,1fr)]">
          <PoolPanel
            board={board}
            presentCount={present.length}
            selection={selectionSlot ? selection : null}
            onUnplace={() => selection && move(selection.id, null)}
            renderChip={renderChip}
          />
          <div className={clsx('grid gap-3 min-[400px]:grid-cols-2', board.groups.length > 2 && 'xl:grid-cols-4')}>
            {board.groups.map((group) => (
              <GroupCard key={group.no} group={group} raidPresent={present} showWarnings>
                {group.slots.map((occupant, pos) => (
                  <EditorSlot
                    key={pos}
                    slot={{ groupNo: group.no, groupPos: pos }}
                    occupant={occupant}
                    selection={selection}
                    onPlace={(slot) => selection && move(selection.id, slot)}
                    renderChip={renderChip}
                  />
                ))}
              </GroupCard>
            ))}
          </div>
        </div>

        {selection && (
          <SelectionBar
            selection={selection}
            onUnplace={selectionSlot ? () => move(selection.id, null) : null}
            onCancel={cancelSelection}
          />
        )}

        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </div>
      <DragOverlay dropAnimation={null}>{dragging ? <ChipPreview signup={dragging} /> : null}</DragOverlay>
    </DndContext>
  )
}
