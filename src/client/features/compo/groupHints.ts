// What a group gets from its own members (party-only effects) and what it visibly lacks.

import { isPresent, matchEffect, partyEffectsOf } from '../../../shared/compo.ts'
import { EFFECTS_BY_KEY, type EffectInfo } from '../../../shared/game/effects.ts'
import type { Signup } from '../../../shared/types.ts'
import { playerKind } from './autoAssign.ts'

export interface PartyEffectItem {
  effects: EffectInfo[]
  /** Several effects of one exclusive slot with fewer casters than effects: one at a time. */
  choice: boolean
}

export interface GroupEffects {
  /** Core and useful effects, those of one exclusive slot kept together. */
  items: PartyEffectItem[]
  /** Niche effects, only counted. */
  niche: EffectInfo[]
}

function gives(s: Signup, effect: EffectInfo): boolean {
  return isPresent(s) && matchEffect(effect, s.character.class, s.spec) === 'certain'
}

export function groupEffects(members: readonly Signup[]): GroupEffects {
  const all = partyEffectsOf(members)
  const items: PartyEffectItem[] = []
  const bySlot = new Map<string, PartyEffectItem>()
  for (const e of all) {
    if (e.importance === 'niche') continue
    if (!e.slot) {
      items.push({ effects: [e], choice: false })
      continue
    }
    let item = bySlot.get(e.slot)
    if (!item) {
      item = { effects: [], choice: false }
      bySlot.set(e.slot, item)
      items.push(item)
    }
    item.effects.push(e)
  }
  for (const item of items) {
    if (item.effects.length < 2) continue
    const casters = members.filter((s) => item.effects.some((e) => gives(s, e))).length
    item.choice = casters < item.effects.length
  }
  return { items, niche: all.filter((e) => e.importance === 'niche') }
}

function raidHas(present: readonly Signup[], key: string): boolean {
  const effect = EFFECTS_BY_KEY[key]
  return !!effect && present.some((s) => gives(s, effect))
}

/**
 * Short warnings for one group, only when the raid has someone who could fix them:
 * mana users without Mana Spring, a tank without Devotion Aura.
 */
export function groupWarnings(members: readonly Signup[], raidPresent: readonly Signup[]): string[] {
  const present = members.filter(isPresent)
  if (present.length === 0) return []
  const keys = new Set(partyEffectsOf(present).map((e) => e.key))
  const out: string[] = []
  const manaUsers = present.filter((s) => {
    const kind = playerKind(s)
    return kind === 'healer' || kind === 'caster'
  }).length
  if (manaUsers >= 2 && !keys.has('mana_spring') && raidHas(raidPresent, 'mana_spring')) out.push('pas de Fontaine de mana')
  const tanks = present.filter((s) => playerKind(s) === 'tank').length
  if (tanks > 0 && !keys.has('devotion_aura') && raidHas(raidPresent, 'devotion_aura'))
    out.push(tanks > 1 ? 'tanks sans Aura de dévotion' : 'tank sans Aura de dévotion')
  return out
}
