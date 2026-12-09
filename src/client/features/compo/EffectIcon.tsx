// Spell icon of a buff, debuff or utility, with the Wowhead tooltip on hover.

import clsx from 'clsx'
import type { EffectInfo } from '../../../shared/game/effects.ts'
import { WowheadLink, WowIcon, type IconSize } from '../../components/wow.tsx'

export function EffectIcon({ effect, size = 'sm', className }: { effect: EffectInfo; size?: IconSize; className?: string }) {
  return (
    <WowheadLink type="spell" id={effect.spellId} className={clsx('inline-flex shrink-0 rounded-md', className)}>
      <WowIcon name={effect.icon} size={size} />
      <span className="sr-only">{effect.nameFr} sur Wowhead</span>
    </WowheadLink>
  )
}

/** Small warning triangle for inline alerts. */
export function WarnGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" fill="currentColor" aria-hidden="true" className={clsx('size-3.5 shrink-0', className)}>
      <path d="M10 2.5 18.5 17h-17L10 2.5Zm-.9 5.2v4.6h1.8V7.7H9.1Zm0 6v1.8h1.8v-1.8H9.1Z" />
    </svg>
  )
}
