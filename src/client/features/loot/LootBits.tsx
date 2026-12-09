// Small pieces of the loot pages: an item with its quality colour and Wowhead tooltip, the
// kind of award, the winner.

import { LOOT_KIND_LABELS, LOOT_KIND_SHORT, type LootAward, type LootKind } from '../../../shared/loot.ts'
import { Badge, clsx } from '../../components/ui.tsx'
import { CharacterName, classColor, qualityColor, WowheadLink, WowIcon, type IconSize } from '../../components/wow.tsx'

export interface LootItemData {
  itemId: number
  itemName: string | null
  itemQuality: number | null
  itemIcon: string | null
  bonusIds?: readonly number[]
}

/** Item icon and name in its quality colour, with the Wowhead tooltip on hover. */
export function LootItem({
  item,
  size = 'md',
  showIcon = true,
  className,
}: {
  item: LootItemData
  size?: IconSize
  showIcon?: boolean
  className?: string
}) {
  const color = qualityColor(item.itemQuality)
  return (
    <WowheadLink
      type="item"
      id={item.itemId}
      bonus={item.bonusIds}
      className={clsx('inline-flex min-w-0 items-center gap-2 rounded-md underline-offset-4 hover:underline', className)}
    >
      {showIcon && <WowIcon name={item.itemIcon} size={size} ring={color} />}
      <span className="truncate font-semibold" style={{ color }}>
        {item.itemName ?? `Objet ${item.itemId}`}
      </span>
    </WowheadLink>
  )
}

const KIND_TONES = { sr: 'gold', ms: 'ok', os: 'info', free: 'neutral', de: 'bench' } as const

export function KindBadge({
  kind,
  short = false,
  count,
  className,
}: {
  kind: LootKind
  short?: boolean
  /** Shown after the label ("SR 3"). */
  count?: number
  className?: string
}) {
  return (
    <Badge tone={KIND_TONES[kind]} title={LOOT_KIND_LABELS[kind]} className={className}>
      {short ? LOOT_KIND_SHORT[kind] : LOOT_KIND_LABELS[kind]}
      {count != null && <span className="tabular font-semibold">{count}</span>}
    </Badge>
  )
}

/** The winner: their character (opens the panel), else the name the game gave, in class colour. */
export function Winner({
  award,
  isStatic = false,
  className,
}: {
  award: Pick<LootAward, 'character' | 'playerName' | 'playerClass'>
  isStatic?: boolean
  className?: string
}) {
  if (award.character)
    return <CharacterName character={award.character} showIcon={false} showSurname isStatic={isStatic} className={className} />
  return (
    <span
      className={clsx('truncate font-semibold', className)}
      style={award.playerClass ? { color: classColor(award.playerClass) } : undefined}
      title="Pas dans le roster : ses objets s’y relieront dès que le perso sera ajouté."
    >
      {award.playerName}
    </span>
  )
}

/** Roll shown next to a need or greed award. */
export function RollText({ roll, className }: { roll: number | null; className?: string }) {
  if (roll == null) return null
  return (
    <span className={clsx('tabular text-xs text-ink-faint', className)} title="Jet de dés">
      jet {roll}
    </span>
  )
}

export function NotTraded({ className }: { className?: string }) {
  return (
    <span className={clsx('text-xs text-warn', className)} title="Le maître du butin l’avait encore dans ses sacs au moment de l’export.">
      pas encore échangé
    </span>
  )
}
