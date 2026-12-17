// Game-flavoured building blocks: icons, class-coloured names, role and status badges.

import { useEffect, type ReactNode } from 'react'
import clsx from 'clsx'
import { useCharacters } from '../api.ts'
import { scheduleWowheadRefresh, wowheadData } from '../lib/wowhead.ts'
import { wowheadUrl } from '../../shared/armory.ts'
import { CLASSES } from '../../shared/game/classes.ts'
import { SPECS } from '../../shared/game/specs.ts'
import { ROLE_LABELS, STATUS_LABELS } from '../../shared/labels.ts'
import type { Character, ClassKey, Role, SignupStatus, SpecKey } from '../../shared/types.ts'
import { useCharacterDrawer } from '../features/character/drawer.tsx'

export type IconSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl'
const ICON_PX: Record<IconSize, number> = { xs: 16, sm: 20, md: 28, lg: 40, xl: 56 }

/** Wowhead CDN icon. `name` is the icon file name, e.g. "spell_holy_magicalsentry". */
export function iconUrl(name: string, size: IconSize = 'md'): string {
  const folder = ICON_PX[size] <= 18 ? 'small' : ICON_PX[size] <= 36 ? 'medium' : 'large'
  return `https://wow.zamimg.com/images/wow/icons/${folder}/${name.toLowerCase()}.jpg`
}

export function WowIcon({
  name,
  size = 'md',
  className,
  title,
  ring,
}: {
  name: string | null | undefined
  size?: IconSize
  className?: string
  title?: string
  /** Border colour, e.g. an item quality colour. */
  ring?: string
}) {
  const px = ICON_PX[size]
  return (
    <img
      src={iconUrl(name || 'inv_misc_questionmark', size)}
      alt={title ?? ''}
      title={title}
      width={px}
      height={px}
      loading="lazy"
      decoding="async"
      draggable={false}
      style={ring ? { borderColor: ring } : undefined}
      className={clsx('inline-block shrink-0 rounded-md border border-black/60 bg-surface-3 object-cover', className)}
      onError={(e) => {
        const img = e.currentTarget
        if (!img.dataset.fallback) {
          img.dataset.fallback = '1'
          img.src = iconUrl('inv_misc_questionmark', size)
        }
      }}
    />
  )
}

export function classColor(cls: ClassKey): string {
  return CLASSES[cls]?.color ?? '#ffffff'
}

export function ClassIcon({ cls, size = 'sm', className }: { cls: ClassKey; size?: IconSize; className?: string }) {
  const info = CLASSES[cls]
  return <WowIcon name={info?.icon} size={size} title={info?.nameFr} className={className} />
}

export function SpecIcon({ spec, size = 'sm', className }: { spec: SpecKey; size?: IconSize; className?: string }) {
  const info = SPECS[spec]
  return (
    <WowIcon
      name={info?.icon}
      size={size}
      title={info ? `${info.nameFr} (${CLASSES[info.class].nameFr})` : spec}
      className={className}
    />
  )
}

export function specLabel(spec: SpecKey): string {
  const info = SPECS[spec]
  return info ? `${info.nameFr}` : spec
}

const ambiguousCache = new WeakMap<readonly Pick<Character, 'name'>[], Set<string>>()

/**
 * First names several roster characters share: Forever names are a first name and a surname,
 * and "Le Pape", "Le Cassoulet" would otherwise all show as "Le".
 */
export function ambiguousFirstNames(list: readonly Pick<Character, 'name'>[]): Set<string> {
  let set = ambiguousCache.get(list)
  if (set) return set
  const seen = new Set<string>()
  set = new Set()
  for (const c of list) {
    const key = c.name.toLocaleLowerCase('fr')
    if (seen.has(key)) set.add(key)
    else seen.add(key)
  }
  ambiguousCache.set(list, set)
  return set
}

/** A character's name as the site shows it: the first name, with the surname when it is shared. */
export function characterLabel(
  character: Pick<Character, 'name' | 'surname'>,
  roster: readonly Pick<Character, 'name'>[] | undefined,
): string {
  const full = !!character.surname && !!roster && ambiguousFirstNames(roster).has(character.name.toLocaleLowerCase('fr'))
  return full ? `${character.name} ${character.surname}` : character.name
}

/**
 * Character name in its class colour, with the surname when another character of the roster
 * has the same first name. Clicking opens the character panel (gear, history) unless `static`
 * is set.
 */
export function CharacterName({
  character,
  spec,
  showIcon = true,
  showSurname = false,
  isStatic = false,
  className,
  suffix,
}: {
  character: Pick<Character, 'id' | 'name' | 'surname' | 'class' | 'spec'>
  /** Spec to show (defaults to the character's main spec). */
  spec?: SpecKey
  showIcon?: boolean
  showSurname?: boolean
  isStatic?: boolean
  className?: string
  suffix?: ReactNode
}) {
  const drawer = useCharacterDrawer()
  const roster = useCharacters().data
  // With showSurname the surname follows in its own colour.
  const label = showSurname ? character.name : characterLabel(character, roster)
  const content = (
    <>
      {showIcon && <SpecIcon spec={spec ?? character.spec} size="sm" />}
      <span className="truncate font-semibold" style={{ color: classColor(character.class) }}>
        {label}
      </span>
      {showSurname && character.surname && <span className="truncate text-ink-faint">{character.surname}</span>}
      {suffix}
    </>
  )
  if (isStatic) return <span className={clsx('inline-flex min-w-0 items-center gap-1.5', className)}>{content}</span>
  return (
    <button
      type="button"
      onClick={() => drawer.open(character.id)}
      title={`Voir ${label} (stuff, historique)`}
      className={clsx(
        'inline-flex min-w-0 items-center gap-1.5 rounded-md text-left underline-offset-4 hover:underline focus-visible:underline',
        className,
      )}
    >
      {content}
    </button>
  )
}

const ROLE_PATHS: Record<Role, ReactNode> = {
  tank: <path d="M12 2.5 20 6v5.5c0 5-3.4 8.6-8 10-4.6-1.4-8-5-8-10V6l8-3.5Z" />,
  healer: <path d="M9.5 3h5v6.5H21v5h-6.5V21h-5v-6.5H3v-5h6.5V3Z" />,
  melee: <path d="M14.5 3H21v6.5l-9.3 9.3 1.6 1.6-1.4 1.4-2.3-2.3-3.1 3.1-2.1-2.1 3.1-3.1-2.3-2.3 1.4-1.4 1.6 1.6L14.5 3Z" />,
  ranged: (
    <path d="M4 20 18.5 5.5M18.5 5.5V10m0-4.5H14M6 4c6 1 13 8 14 14M4 20l2.5-.5M4 20l.5-2.5" fill="none" strokeWidth="2" stroke="currentColor" strokeLinecap="round" />
  ),
}

const ROLE_COLORS: Record<Role, string> = {
  tank: 'text-[#8fb3ff]',
  healer: 'text-ok',
  melee: 'text-bad',
  ranged: 'text-warn',
}

export function RoleIcon({ role, className, title }: { role: Role; className?: string; title?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      role="img"
      aria-label={title ?? ROLE_LABELS[role]}
      className={clsx('inline-block size-4 shrink-0', ROLE_COLORS[role], className)}
    >
      <title>{title ?? ROLE_LABELS[role]}</title>
      {ROLE_PATHS[role]}
    </svg>
  )
}

const STATUS_TONES: Record<SignupStatus, string> = {
  confirmed: 'bg-ok/15 text-ok border-ok/35',
  late: 'bg-warn/15 text-warn border-warn/35',
  tentative: 'bg-info/15 text-info border-info/35',
  bench: 'bg-bench/15 text-bench border-bench/35',
  absent: 'bg-bad/15 text-bad border-bad/35',
}

export function statusTone(status: SignupStatus): string {
  return STATUS_TONES[status]
}

export function StatusBadge({ status, className }: { status: SignupStatus; className?: string }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center rounded-md border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap',
        STATUS_TONES[status],
        className,
      )}
    >
      {STATUS_LABELS[status]}
    </span>
  )
}

/** Item quality colours (0 poor … 5 legendary, 6 artifact, 7 heirloom). */
export const QUALITY_COLORS = ['#9d9d9d', '#ffffff', '#1eff00', '#0070dd', '#a335ee', '#ff8000', '#e6cc80', '#00ccff'] as const

export function qualityColor(q: number | null | undefined): string {
  return q != null && q >= 0 && q < QUALITY_COLORS.length ? QUALITY_COLORS[q]! : '#ffffff'
}

/**
 * Link to a Wowhead Forever item or spell with a hover tooltip (French). Children are rendered
 * as-is: the tooltip script never renames or recolours them.
 */
export function WowheadLink({
  type,
  id,
  ench,
  bonus,
  children,
  className,
}: {
  type: 'item' | 'spell'
  id: number
  ench?: number | null
  bonus?: readonly number[]
  children: ReactNode
  className?: string
}) {
  const bonusKey = bonus?.join(':') ?? ''
  useEffect(() => {
    scheduleWowheadRefresh()
  }, [type, id, ench, bonusKey])
  return (
    <a
      href={wowheadUrl(type, id)}
      data-wowhead={wowheadData(type, id, { ench, bonus })}
      data-wh-rename-link="false"
      data-wh-icon-size="small"
      target="_blank"
      rel="noreferrer"
      className={className}
    >
      {children}
    </a>
  )
}
