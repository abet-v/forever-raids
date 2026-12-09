// The raid announcement: one Components V2 container, rebuilt from the database on every change.
// Pure: no Discord calls, so the layout, the 4000-character budget and the 40-component limit
// are covered by tests.

import {
  ButtonStyle,
  ComponentType,
  SeparatorSpacingSize,
  type APIActionRowComponent,
  type APIButtonComponent,
  type APIComponentInContainer,
  type APIContainerComponent,
  type APIMessageTopLevelComponent,
  type APISeparatorComponent,
  type APITextDisplayComponent,
} from 'discord.js'
import { CLASSES } from '../../shared/game/classes.ts'
import { RAIDS } from '../../shared/game/raids.ts'
import { roleOf } from '../../shared/game/specs.ts'
import { ROLE_EMOJI, ROLE_LABELS_PLURAL, STATUS_ACTIONS, STATUS_EMOJI, STATUS_LABELS } from '../../shared/labels.ts'
import {
  PRESENT_STATUSES,
  ROLES,
  SIGNUP_STATUSES,
  type ClassKey,
  type Raid,
  type RaidDetail,
  type Role,
  type Signup,
  type SignupStatus,
} from '../../shared/types.ts'
import { UPCOMING_GRACE_MS } from '../repo.ts'
import { classEmojiMarkup, type ClassEmojis } from './emojis.ts'
import { className, discordTime, inlineText, instanceName, isLinkableUrl, quoteText, raidUrl } from './format.ts'
import { encodeCustomId } from './ids.ts'

/** Discord caps the text of all TextDisplays of a message at 4000 characters. */
export const TEXT_BUDGET = 4000
/** Components V2 messages hold at most 40 components, nested ones included. */
export const COMPONENT_LIMIT = 40

// ---------------------------------------------------------------------------
// state

export type ClosedReason = 'cancelled' | 'done' | 'locked' | 'past'

export const CLOSED_MESSAGES: Record<ClosedReason, string> = {
  cancelled: 'Ce raid est annulé.',
  done: 'Ce raid est terminé.',
  locked: 'Les inscriptions de ce raid sont fermées.',
  past: 'Ce raid est passé, les inscriptions sont closes.',
}

/** Why members can no longer change their sign-up, or null while sign-ups are open. */
export function closedReason(raid: Pick<Raid, 'status' | 'signupsLocked' | 'startsAt'>, now: Date): ClosedReason | null {
  if (raid.status === 'cancelled') return 'cancelled'
  if (raid.status === 'done') return 'done'
  if (raid.signupsLocked) return 'locked'
  if (now.getTime() - Date.parse(raid.startsAt) > UPCOMING_GRACE_MS) return 'past'
  return null
}

/** Accent bar of the container: gold while open, muted once closed. */
export const ACCENT_COLORS: Record<ClosedReason | 'open', number> = {
  open: 0xdcae50,
  locked: 0x776b55,
  past: 0x776b55,
  done: 0x6cc777,
  cancelled: 0xe0645a,
}

// ---------------------------------------------------------------------------
// roster

export interface RosterGroups {
  /** Confirmed and late players, by the role of the spec they play in this raid. */
  byRole: Record<Role, Signup[]>
  tentative: Signup[]
  bench: Signup[]
  absent: Signup[]
  /** Confirmed + late. */
  present: number
}

function classOrder(cls: ClassKey): number {
  return CLASSES[cls]?.order ?? 99
}

function compareNames(a: Signup, b: Signup): number {
  return (
    a.character.name.localeCompare(b.character.name, 'fr') ||
    (a.character.surname ?? '').localeCompare(b.character.surname ?? '', 'fr') ||
    a.id - b.id
  )
}

export function groupRoster(signups: readonly Signup[]): RosterGroups {
  const byRole: Record<Role, Signup[]> = { tank: [], healer: [], melee: [], ranged: [] }
  const tentative: Signup[] = []
  const bench: Signup[] = []
  const absent: Signup[] = []
  for (const s of signups) {
    if (PRESENT_STATUSES.includes(s.status)) byRole[roleOf(s.spec)].push(s)
    else if (s.status === 'tentative') tentative.push(s)
    else if (s.status === 'bench') bench.push(s)
    else absent.push(s)
  }
  for (const role of ROLES)
    byRole[role].sort((a, b) => classOrder(a.character.class) - classOrder(b.character.class) || compareNames(a, b))
  tentative.sort(compareNames)
  bench.sort(compareNames)
  absent.sort(compareNames)
  const present = ROLES.reduce((n, role) => n + byRole[role].length, 0)
  return { byRole, tentative, bench, absent, present }
}

/** Display name per sign-up id: the first name, plus the surname when two players share it. */
export function rosterNames(signups: readonly Signup[]): Map<number, string> {
  const key = (s: Signup) => s.character.name.toLocaleLowerCase('fr-FR')
  const counts = new Map<string, number>()
  for (const s of signups) counts.set(key(s), (counts.get(key(s)) ?? 0) + 1)
  return new Map(
    signups.map((s) => {
      const full = (counts.get(key(s)) ?? 0) > 1 && s.character.surname
      return [s.id, inlineText(full ? `${s.character.name} ${s.character.surname}` : s.character.name, 50)] as const
    }),
  )
}

// ---------------------------------------------------------------------------
// text, with degradation steps to stay within the budget

export interface Layout {
  description: boolean
  /** Characters kept of a late player's comment; 0 hides it. */
  commentMax: number
  /** Names of tentative, bench and absent players; false shows counts only. */
  otherNames: boolean
  classIcons: boolean
  /** All the players of a role on one comma-separated line. */
  compactRoles: boolean
  maxPerRole: number
}

const FULL: Layout = {
  description: true,
  commentMax: 60,
  otherNames: true,
  classIcons: true,
  compactRoles: false,
  maxPerRole: Number.POSITIVE_INFINITY,
}

const BARE: Layout = { ...FULL, description: false, commentMax: 0, otherNames: false, classIcons: false }

/**
 * Tried in order until the text fits: drop the description, shorten then drop late comments,
 * count the tentative/bench/absent players instead of naming them, drop the class icons, put
 * each role on one line, and finally cut long role lists.
 */
export const LAYOUTS: readonly Layout[] = [
  FULL,
  { ...FULL, description: false, commentMax: 30 },
  { ...FULL, description: false, commentMax: 30, otherNames: false },
  { ...FULL, description: false, commentMax: 0, otherNames: false },
  BARE,
  { ...BARE, compactRoles: true },
  ...[30, 20, 12, 6, 0].map((maxPerRole) => ({ ...BARE, compactRoles: true, maxPerRole })),
]

export interface RenderContext {
  publicUrl: string
  emojis: ClassEmojis
  now: Date
  /** Role mentioned at the top of the announcement (pinged only when the message is posted). */
  roleId: string | null
}

interface Texts {
  header: string
  roles: string[]
  others: string | null
  state: string | null
}

function headerText(raid: RaidDetail, groups: RosterGroups, closed: ClosedReason | null, ctx: RenderContext, layout: Layout): string {
  const title = inlineText(raid.title, 120)
  const lines: string[] = []
  if (ctx.roleId && /^\d{1,25}$/.test(ctx.roleId)) lines.push(`<@&${ctx.roleId}>`)
  lines.push(closed === 'cancelled' ? `## ~~${title}~~` : `## ${title}`)
  lines.push(`${instanceName(raid.instance)} · ${raid.size} joueurs`)
  lines.push(`${discordTime(raid.startsAt, 'F')} · ${discordTime(raid.startsAt, 'R')}`)
  if (raid.leader) lines.push(`Raid lead : ${inlineText(raid.leader, 60)}`)
  lines.push(`**${groups.present}/${raid.size}** présents`)
  if (layout.description && raid.description) {
    const quote = quoteText(raid.description, 300, 4)
    if (quote) lines.push(quote)
  }
  return lines.join('\n')
}

function nameOf(s: Signup, names: Map<number, string>): string {
  return names.get(s.id) ?? inlineText(s.character.name, 50)
}

function playerLine(s: Signup, names: Map<number, string>, ctx: RenderContext, layout: Layout): string {
  const name = nameOf(s, names)
  let line = name
  if (layout.classIcons) {
    const icon = classEmojiMarkup(ctx.emojis, s.character.class)
    line = icon ? `${icon} ${name}` : `${name} (${className(s.character.class)})`
  }
  if (s.status === 'late') {
    line += ` ${STATUS_EMOJI.late}`
    if (layout.commentMax > 0 && s.comment?.trim()) line += ` *${inlineText(s.comment, layout.commentMax)}*`
  }
  return line
}

function roleBlock(role: Role, list: readonly Signup[], names: Map<number, string>, ctx: RenderContext, layout: Layout): string {
  const heading = `**${ROLE_EMOJI[role]} ${ROLE_LABELS_PLURAL[role]} (${list.length})**`
  if (list.length === 0) return `${heading}\n-# personne`
  const shown = list.slice(0, layout.maxPerRole)
  const rest = list.length - shown.length
  const more = rest > 0 ? `… et ${rest} autre${rest > 1 ? 's' : ''}` : null
  if (layout.compactRoles) {
    const items = shown.map((s) => `${nameOf(s, names)}${s.status === 'late' ? ` ${STATUS_EMOJI.late}` : ''}`)
    if (more) items.push(more)
    return `${heading}\n${items.join(', ')}`
  }
  const lines = shown.map((s) => playerLine(s, names, ctx, layout))
  if (more) lines.push(`-# ${more}`)
  return [heading, ...lines].join('\n')
}

const OTHER_LABELS: Record<Exclude<SignupStatus, 'confirmed' | 'late'>, string> = {
  tentative: STATUS_LABELS.tentative,
  bench: STATUS_LABELS.bench,
  absent: 'Absents',
}

function othersBlock(groups: RosterGroups, names: Map<number, string>, layout: Layout): string | null {
  const parts = (['tentative', 'bench', 'absent'] as const)
    .map((status) => ({ label: OTHER_LABELS[status], list: groups[status] }))
    .filter((p) => p.list.length > 0)
  if (parts.length === 0) return null
  if (layout.otherNames)
    return parts
      .map((p) => `**${p.label} (${p.list.length})** : ${p.list.map((s) => nameOf(s, names)).join(', ')}`)
      .join('\n')
  return `${parts.map((p) => `**${p.label}** ${p.list.length}`).join(' · ')}\n-# Le détail est sur le site.`
}

function stateText(raid: Raid, closed: ClosedReason | null): string | null {
  switch (closed) {
    case null:
      return null
    case 'cancelled':
      return '**Raid annulé.**'
    case 'locked':
      return '**Inscriptions fermées.** Pour un changement, vois avec un officier.'
    case 'past':
      return '**Inscriptions closes.**'
    case 'done': {
      const total = RAIDS[raid.instance]?.bosses.length ?? 0
      const bosses = total > 0 ? ` ${raid.bossesKilled.length}/${total} boss tombés.` : ''
      const logs = raid.logUrl ? ` [Voir les logs](${raid.logUrl.replace(/\(/g, '%28').replace(/\)/g, '%29')})` : ''
      return `**Raid terminé.**${bosses}${logs}`
    }
  }
}

function buildTexts(raid: RaidDetail, groups: RosterGroups, names: Map<number, string>, closed: ClosedReason | null, ctx: RenderContext, layout: Layout): Texts {
  return {
    header: headerText(raid, groups, closed, ctx, layout),
    roles: ROLES.map((role) => roleBlock(role, groups.byRole[role], names, ctx, layout)),
    others: othersBlock(groups, names, layout),
    state: stateText(raid, closed),
  }
}

function lengthOf(t: Texts): number {
  return t.header.length + t.roles.reduce((n, r) => n + r.length, 0) + (t.others?.length ?? 0) + (t.state?.length ?? 0)
}

// ---------------------------------------------------------------------------
// components

const STATUS_STYLES: Record<SignupStatus, ButtonStyle.Success | ButtonStyle.Secondary | ButtonStyle.Danger> = {
  confirmed: ButtonStyle.Success,
  late: ButtonStyle.Secondary,
  tentative: ButtonStyle.Secondary,
  bench: ButtonStyle.Secondary,
  absent: ButtonStyle.Danger,
}

export function statusButtonsRow(raidId: number, disabled: boolean): APIActionRowComponent<APIButtonComponent> {
  return {
    type: ComponentType.ActionRow,
    components: SIGNUP_STATUSES.map((status) => ({
      type: ComponentType.Button,
      style: STATUS_STYLES[status],
      label: STATUS_ACTIONS[status],
      custom_id: encodeCustomId({ kind: 'status', raidId, status }),
      disabled,
    })),
  }
}

export function secondaryButtonsRow(raidId: number, disabled: boolean, publicUrl: string): APIActionRowComponent<APIButtonComponent> {
  const buttons: APIButtonComponent[] = [
    {
      type: ComponentType.Button,
      style: ButtonStyle.Secondary,
      label: 'Perso / spé',
      custom_id: encodeCustomId({ kind: 'manage', raidId }),
      disabled,
    },
  ]
  const url = raidUrl(publicUrl, raidId)
  if (isLinkableUrl(url)) buttons.push({ type: ComponentType.Button, style: ButtonStyle.Link, label: 'Voir sur le site', url })
  return { type: ComponentType.ActionRow, components: buttons }
}

const textDisplay = (content: string): APITextDisplayComponent => ({ type: ComponentType.TextDisplay, content })
const divider = (): APISeparatorComponent => ({ type: ComponentType.Separator, divider: true, spacing: SeparatorSpacingSize.Small })

export interface Announcement {
  components: APIMessageTopLevelComponent[]
  /** Characters of all the TextDisplays, the quantity Discord caps at TEXT_BUDGET. */
  textLength: number
  componentCount: number
  /** Degradation step used, 0 being the full layout. */
  level: number
  closed: ClosedReason | null
}

export function buildAnnouncement(raid: RaidDetail, ctx: RenderContext): Announcement {
  const closed = closedReason(raid, ctx.now)
  const groups = groupRoster(raid.signups)
  const names = rosterNames(raid.signups)
  let level = 0
  let texts = buildTexts(raid, groups, names, closed, ctx, FULL)
  for (let i = 1; i < LAYOUTS.length && lengthOf(texts) > TEXT_BUDGET; i++) {
    level = i
    texts = buildTexts(raid, groups, names, closed, ctx, LAYOUTS[i]!)
  }
  const children: APIComponentInContainer[] = [textDisplay(texts.header), divider(), ...texts.roles.map(textDisplay)]
  if (texts.others) children.push(divider(), textDisplay(texts.others))
  if (texts.state) children.push(textDisplay(texts.state))
  children.push(statusButtonsRow(raid.id, closed != null), secondaryButtonsRow(raid.id, closed != null, ctx.publicUrl))
  const container: APIContainerComponent = {
    type: ComponentType.Container,
    accent_color: ACCENT_COLORS[closed ?? 'open'],
    components: children,
  }
  const components: APIMessageTopLevelComponent[] = [container]
  return { components, textLength: textLength(components), componentCount: countComponents(components), level, closed }
}

// ---------------------------------------------------------------------------
// measurements (also used by the tests)

function walk(node: unknown, visit: (component: Record<string, unknown>) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) walk(child, visit)
    return
  }
  if (!node || typeof node !== 'object') return
  const component = node as Record<string, unknown>
  if (typeof component.type !== 'number') return
  visit(component)
  walk(component.components, visit)
  walk(component.accessory, visit)
  walk(component.component, visit)
}

/** Number of components, nested ones included, as Discord counts them. */
export function countComponents(components: readonly unknown[]): number {
  let n = 0
  walk(components, () => n++)
  return n
}

/** Characters of all TextDisplay components. */
export function textLength(components: readonly unknown[]): number {
  let n = 0
  walk(components, (c) => {
    if (c.type === ComponentType.TextDisplay && typeof c.content === 'string') n += c.content.length
  })
  return n
}
