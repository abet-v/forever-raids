// Character sheet laid out like the game's: armour on both sides, weapons at the bottom, a
// summary in the middle. Each item links to Wowhead, whose tooltip shows suffix and enchant.

import type { ReactNode } from 'react'
import { clsx } from '../../components/ui.tsx'
import { qualityColor, WowheadLink, WowIcon } from '../../components/wow.tsx'
import { EMPTY_SLOT_ICONS, enchantLabel, itemName, type PaperDollLayout, type SlotView } from './gear.ts'

function EmptySlot({ view, mirrored }: { view: SlotView; mirrored: boolean }) {
  return (
    <div className={clsx('flex min-w-0 items-center gap-2.5 rounded-lg p-1.5', mirrored && 'md:flex-row-reverse md:text-right')}>
      <WowIcon name={EMPTY_SLOT_ICONS[view.slot]} size="lg" className="opacity-40 grayscale" />
      <span className="min-w-0 truncate text-sm text-ink-faint">
        {view.label}
        <span className="sr-only"> : vide</span>
      </span>
    </div>
  )
}

function FilledSlot({ view, mirrored }: { view: SlotView & { item: NonNullable<SlotView['item']> }; mirrored: boolean }) {
  const { item, label } = view
  const color = qualityColor(item.quality)
  const enchant = enchantLabel(item)
  return (
    <WowheadLink
      type="item"
      id={item.itemId}
      ench={item.enchantId}
      bonus={item.extra}
      className={clsx(
        'flex min-w-0 items-center gap-2.5 rounded-lg border border-transparent p-1.5 transition-colors',
        'hover:border-line-strong hover:bg-surface-3/60 focus-visible:border-gold/60',
        mirrored && 'md:flex-row-reverse md:text-right',
      )}
    >
      <span className="shrink-0 rounded-md" style={{ boxShadow: `0 0 0 1px ${color}40, 0 0 10px ${color}1f` }}>
        <WowIcon name={item.icon} size="lg" ring={color} />
      </span>
      <span className="flex min-w-0 flex-col leading-snug">
        <span className="truncate text-sm font-semibold" style={{ color }}>
          {itemName(item)}
        </span>
        <span className="truncate text-xs text-ink-faint">
          {label}
          {item.itemLevel ? <span className="tabular"> · ilvl {item.itemLevel}</span> : null}
        </span>
        {enchant && <span className="truncate text-xs text-q2">{enchant}</span>}
      </span>
    </WowheadLink>
  )
}

function Slot({ view, mirrored = false }: { view: SlotView; mirrored?: boolean }) {
  return (
    <li className="min-w-0">
      {view.item ? <FilledSlot view={{ ...view, item: view.item }} mirrored={mirrored} /> : <EmptySlot view={view} mirrored={mirrored} />}
    </li>
  )
}

export function PaperDoll({ layout, center, dimmed }: { layout: PaperDollLayout; center: ReactNode; dimmed?: boolean }) {
  return (
    <div className="grid gap-x-4 gap-y-3 md:grid-cols-[minmax(0,1fr)_minmax(11rem,15rem)_minmax(0,1fr)]">
      <div className="md:col-start-2 md:row-start-1">{center}</div>
      <ul aria-label="Équipement, côté gauche" className={clsx('flex flex-col gap-1 md:col-start-1 md:row-start-1', dimmed && 'opacity-70')}>
        {layout.left.map((v) => (
          <Slot key={v.slot} view={v} />
        ))}
      </ul>
      <ul aria-label="Équipement, côté droit" className={clsx('flex flex-col gap-1 md:col-start-3 md:row-start-1', dimmed && 'opacity-70')}>
        {layout.right.map((v) => (
          <Slot key={v.slot} view={v} mirrored />
        ))}
      </ul>
      <ul
        aria-label="Armes"
        className={clsx('grid gap-1 border-t border-line pt-3 sm:grid-cols-3 md:col-span-3', dimmed && 'opacity-70')}
      >
        {layout.bottom.map((v) => (
          <Slot key={v.slot} view={v} />
        ))}
      </ul>
    </div>
  )
}
