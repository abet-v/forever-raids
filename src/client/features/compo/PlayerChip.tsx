// A player on the group board: spec icon, class-coloured name, status, role.

import { useCallback } from 'react'
import { useDraggable } from '@dnd-kit/core'
import clsx from 'clsx'
import { roleOf } from '../../../shared/game/specs.ts'
import type { Signup } from '../../../shared/types.ts'
import { classColor, RoleIcon, SpecIcon } from '../../components/wow.tsx'
import { chipDragId } from './layout.ts'

export const CHIP_CLASS = 'flex h-9 w-full min-w-0 items-center gap-1.5 rounded-md border px-1.5 text-left text-sm'

export function ChipFace({ signup }: { signup: Signup }) {
  return (
    <>
      <SpecIcon spec={signup.spec} size="sm" />
      <span className="min-w-0 flex-1 truncate font-semibold" style={{ color: classColor(signup.character.class) }}>
        {signup.character.name}
      </span>
      <StatusMark status={signup.status} />
      <RoleIcon role={roleOf(signup.spec)} className="size-3.5 shrink-0 opacity-80" />
    </>
  )
}

/** Clock for "en retard", question mark for "peut-être"; nothing for the others. */
export function StatusMark({ status }: { status: Signup['status'] }) {
  if (status === 'late')
    return (
      <span title="En retard" className="inline-flex shrink-0 text-warn">
        <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true" className="size-3.5">
          <circle cx="8" cy="8" r="6.2" />
          <path d="M8 4.6V8l2.3 1.6" />
        </svg>
        <span className="sr-only">en retard</span>
      </span>
    )
  if (status === 'tentative')
    return (
      <span title="Peut-être" className="shrink-0 text-xs font-bold text-info">
        <span aria-hidden="true">?</span>
        <span className="sr-only">peut-être</span>
      </span>
    )
  return null
}

/** Static chip, used by the drag overlay. */
export function ChipPreview({ signup }: { signup: Signup }) {
  return (
    <div className={clsx(CHIP_CLASS, 'cursor-grabbing border-gold bg-surface-3 shadow-xl shadow-black/60')}>
      <ChipFace signup={signup} />
    </div>
  )
}

/**
 * Officer chip: drag it with the mouse or a long press, or press it to select it and then
 * press a slot (the keyboard and small-screen way).
 */
export function DraggableChip({
  signup,
  selected,
  label,
  onPress,
  registerElement,
}: {
  signup: Signup
  selected: boolean
  label: string
  onPress: (signupId: number) => void
  registerElement: (signupId: number, el: HTMLElement | null) => void
}) {
  // Only the listeners and the instructions id: the chip keeps its own role and aria-pressed.
  const { setNodeRef, listeners, attributes, isDragging } = useDraggable({ id: chipDragId(signup.id) })
  const ref = useCallback(
    (el: HTMLButtonElement | null) => {
      setNodeRef(el)
      registerElement(signup.id, el)
    },
    [setNodeRef, registerElement, signup.id],
  )
  return (
    <button
      ref={ref}
      type="button"
      {...listeners}
      onClick={() => onPress(signup.id)}
      aria-pressed={selected}
      aria-label={label}
      aria-describedby={attributes['aria-describedby']}
      className={clsx(
        CHIP_CLASS,
        // No iOS callout (save image...) on the long press that starts a drag.
        'cursor-grab touch-manipulation transition-colors select-none [-webkit-touch-callout:none]',
        selected ? 'border-gold bg-gold/15 ring-2 ring-gold/70' : 'border-line-strong bg-surface-2 hover:border-gold/50 hover:bg-surface-3',
        signup.status === 'tentative' && !selected && 'border-dashed',
        isDragging && 'opacity-40',
      )}
    >
      <ChipFace signup={signup} />
    </button>
  )
}
