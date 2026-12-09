import {
  ButtonStyle,
  ComponentType,
  type APIButtonComponentWithCustomId,
  type APIButtonComponentWithURL,
  type APIContainerComponent,
} from 'discord.js'
import { describe, expect, it } from 'vitest'
import { openDb } from '../../src/server/db.ts'
import { CLASS_EMOJI_NAMES, type ClassEmojis } from '../../src/server/discord/emojis.ts'
import { decodeCustomId } from '../../src/server/discord/ids.ts'
import {
  ACCENT_COLORS,
  COMPONENT_LIMIT,
  LAYOUTS,
  TEXT_BUDGET,
  buildAnnouncement,
  closedReason,
  countComponents,
  groupRoster,
  rosterNames,
  textLength,
  type Announcement,
  type RenderContext,
} from '../../src/server/discord/render.ts'
import { Repo } from '../../src/server/repo.ts'
import { CLASS_KEYS, type ClassKey, type SignupStatus } from '../../src/shared/types.ts'

const HOUR = 60 * 60 * 1000

const EMOJIS: ClassEmojis = Object.fromEntries(
  CLASS_KEYS.map((cls, i) => [cls, { id: String(1312345678901234567n + BigInt(i)), name: CLASS_EMOJI_NAMES[cls] }]),
)

/** Class and spec pairs covering every role. */
const COMBOS: [ClassKey, string][] = [
  ['WARRIOR', 'prot'],
  ['DRUID', 'bear'],
  ['PALADIN', 'hpal'],
  ['PRIEST', 'disc'],
  ['SHAMAN', 'rsham'],
  ['DRUID', 'rdruid'],
  ['ROGUE', 'combat'],
  ['WARRIOR', 'fury'],
  ['HUNTER', 'sv'],
  ['PALADIN', 'ret'],
  ['MAGE', 'frost'],
  ['WARLOCK', 'destro'],
  ['HUNTER', 'mm'],
  ['PRIEST', 'shadow'],
  ['SHAMAN', 'ele'],
  ['DRUID', 'balance'],
]

const SYLLABLES = ['ka', 'lo', 'mi', 'ra', 'th', 'el', 'dor', 'an', 'is', 'ur', 'ven', 'zo', 'qu', 'fi', 'ne', 'sa']

/** Unique letters-only names: the distinguishing part comes first, so padding keeps them unique. */
function nameFor(i: number, length: number): string {
  let s = ''
  for (let n = i + 17; n > 0; n = Math.floor(n / 16)) s += SYLLABLES[n % 16]
  return (s + 'endorallionvaresquelmithrandir').slice(0, Math.max(length, s.length))
}

interface RosterOptions {
  present: number
  others?: number
  nameLength?: number
  surname?: string | null
  /** Every n-th present player is late. */
  lateEvery?: number
  comment?: string
}

function setup(raidPatch: { description?: string; leader?: string; title?: string; startsAt?: string } = {}) {
  const repo = new Repo(openDb(':memory:'), { defaultGuildName: 'Test' })
  const raid = repo.createRaid({
    title: raidPatch.title ?? 'Onyxia du mercredi',
    instance: 'ony',
    startsAt: raidPatch.startsAt ?? new Date(Date.now() + 48 * HOUR).toISOString(),
    leader: raidPatch.leader ?? 'Arthas',
    description: raidPatch.description ?? null,
  })
  return { repo, raid }
}

function fillRoster(repo: Repo, raidId: number, o: RosterOptions): void {
  const others: SignupStatus[] = ['tentative', 'bench', 'absent']
  for (let i = 0; i < o.present + (o.others ?? 0); i++) {
    const [cls, spec] = COMBOS[i % COMBOS.length]!
    const c = repo.createCharacter({ name: nameFor(i, o.nameLength ?? 8), surname: o.surname ?? null, class: cls, spec })
    const late = i < o.present && o.lateEvery != null && i % o.lateEvery === 0
    const status: SignupStatus = i < o.present ? (late ? 'late' : 'confirmed') : others[i % 3]!
    repo.upsertSignup({ raidId, characterId: c.id, status, comment: late ? (o.comment ?? 'vers 21h30') : null, source: 'web' })
  }
}

function ctx(patch: Partial<RenderContext> = {}): RenderContext {
  return { publicUrl: 'https://raids.example.fr', emojis: EMOJIS, now: new Date(), roleId: null, ...patch }
}

function container(a: Announcement): APIContainerComponent {
  const c = a.components[0]
  if (c?.type !== ComponentType.Container) throw new Error('expected a container')
  return c
}

function texts(a: Announcement): string[] {
  return container(a).components.flatMap((c) => (c.type === ComponentType.TextDisplay ? [c.content] : []))
}

type LabeledButton = APIButtonComponentWithCustomId | APIButtonComponentWithURL

function buttons(a: Announcement): LabeledButton[] {
  return container(a).components.flatMap((c) =>
    c.type === ComponentType.ActionRow
      ? c.components.filter((b): b is LabeledButton => b.type === ComponentType.Button && 'label' in b)
      : [],
  )
}

describe('discord announcement: roster grouping', () => {
  it('groups present players by the role of the spec played in this raid', () => {
    const { repo, raid } = setup()
    const add = (name: string, cls: ClassKey, spec: string, status: SignupStatus, raidSpec?: string) => {
      const c = repo.createCharacter({ name, class: cls, spec })
      repo.upsertSignup({ raidId: raid.id, characterId: c.id, status, spec: raidSpec, source: 'web' })
    }
    add('Malfurion', 'DRUID', 'rdruid', 'confirmed', 'bear')
    add('Thrall', 'SHAMAN', 'ele', 'late', 'enh')
    add('Rexxar', 'HUNTER', 'sv', 'confirmed')
    add('Anduin', 'PRIEST', 'shadow', 'confirmed')
    add('Jaina', 'MAGE', 'frost', 'tentative')
    add('Uther', 'PALADIN', 'hpal', 'bench')
    add('Varian', 'WARRIOR', 'prot', 'absent')
    add('Garrosh', 'WARRIOR', 'fury', 'confirmed')
    const g = groupRoster(repo.listSignups(raid.id))
    expect(g.byRole.tank.map((s) => s.character.name)).toEqual(['Malfurion'])
    expect(g.byRole.healer).toEqual([])
    // Class order first (Warrior, Hunter, Shaman...), then name; Survival is melee.
    expect(g.byRole.melee.map((s) => s.character.name)).toEqual(['Garrosh', 'Rexxar', 'Thrall'])
    expect(g.byRole.ranged.map((s) => s.character.name)).toEqual(['Anduin'])
    expect(g.tentative.map((s) => s.character.name)).toEqual(['Jaina'])
    expect(g.bench.map((s) => s.character.name)).toEqual(['Uther'])
    expect(g.absent.map((s) => s.character.name)).toEqual(['Varian'])
    expect(g.present).toBe(5)
  })

  it('adds the surname only when two players share a first name', () => {
    const { repo, raid } = setup()
    for (const [name, surname, cls, spec] of [
      ['Arthas', 'Menethil', 'PALADIN', 'hpal'],
      ['Arthas', 'Lamelune', 'WARRIOR', 'fury'],
      ['Jaina', 'Portvaillant', 'MAGE', 'frost'],
    ] as const) {
      const c = repo.createCharacter({ name, surname, class: cls, spec })
      repo.upsertSignup({ raidId: raid.id, characterId: c.id, status: 'confirmed', source: 'web' })
    }
    const names = [...rosterNames(repo.listSignups(raid.id)).values()].sort()
    expect(names).toEqual(['Arthas Lamelune', 'Arthas Menethil', 'Jaina'])
  })
})

describe('discord announcement: layout', () => {
  it('renders the header, the four role blocks, the other statuses and the buttons', () => {
    const { repo, raid } = setup({ description: 'Amulette obligatoire.\nPotions de résistance au feu.' })
    // Two tanks (the warrior is late), four healers, one melee, nobody at range.
    fillRoster(repo, raid.id, { present: 7, others: 3, lateEvery: 4 })
    const a = buildAnnouncement(repo.getRaidDetail(raid.id)!, ctx({ roleId: '123456789012345678' }))
    const [header, ...rest] = texts(a)
    const unix = Math.floor(Date.parse(raid.startsAt) / 1000)
    expect(header).toBe(
      [
        '<@&123456789012345678>',
        '## Onyxia du mercredi',
        'Repaire d’Onyxia · 40 joueurs',
        `<t:${unix}:F> · <t:${unix}:R>`,
        'Raid lead : Arthas',
        '**7/40** présents',
        '> Amulette obligatoire.',
        '> Potions de résistance au feu.',
      ].join('\n'),
    )
    expect(rest[0]).toMatch(/^\*\*🛡️ Tanks \(2\)\*\*\n<:cwa:\d+> \S+ ⏰ \*vers 21h30\*\n<:cdr:\d+> \S+$/)
    expect(rest[1]).toMatch(/^\*\*💚 Soigneurs \(4\)\*\*\n<:cpa:\d+> \S+\n<:cpr:\d+> \S+\n<:csh:\d+> \S+ ⏰ \*vers 21h30\*\n<:cdr:\d+> \S+$/)
    expect(rest[2]).toMatch(/^\*\*⚔️ Mêlée \(1\)\*\*\n<:cro:\d+> \S+$/)
    expect(rest[3]).toBe('**🏹 Distance (0)**\n-# personne')
    expect(rest[4]).toMatch(/^\*\*Peut-être \(1\)\*\* : \S+\n\*\*Réserve \(1\)\*\* : \S+\n\*\*Absents \(1\)\*\* : \S+$/)
    expect(a.level).toBe(0)
    expect(a.closed).toBeNull()
    expect(container(a).accent_color).toBe(ACCENT_COLORS.open)

    const all = buttons(a)
    expect(all.map((b) => b.label)).toEqual(['Je viens', 'En retard', 'Peut-être', 'Réserve', 'Absent', 'Perso / spé', 'Voir sur le site'])
    expect(all.map((b) => b.style)).toEqual([
      ButtonStyle.Success,
      ButtonStyle.Secondary,
      ButtonStyle.Secondary,
      ButtonStyle.Secondary,
      ButtonStyle.Danger,
      ButtonStyle.Secondary,
      ButtonStyle.Link,
    ])
    const ids = all.flatMap((b) => ('custom_id' in b ? [decodeCustomId(b.custom_id)] : []))
    expect(ids).toEqual([
      { kind: 'status', raidId: raid.id, status: 'confirmed' },
      { kind: 'status', raidId: raid.id, status: 'late' },
      { kind: 'status', raidId: raid.id, status: 'tentative' },
      { kind: 'status', raidId: raid.id, status: 'bench' },
      { kind: 'status', raidId: raid.id, status: 'absent' },
      { kind: 'manage', raidId: raid.id },
    ])
    const link = all.at(-1)
    expect(link && 'url' in link ? link.url : null).toBe(`https://raids.example.fr/raids/${raid.id}`)
  })

  it('falls back to the class name when emojis are missing, and hides the link for local URLs', () => {
    const { repo, raid } = setup()
    const c = repo.createCharacter({ name: 'Varian', class: 'WARRIOR', spec: 'prot' })
    repo.upsertSignup({ raidId: raid.id, characterId: c.id, status: 'confirmed', source: 'web' })
    const a = buildAnnouncement(repo.getRaidDetail(raid.id)!, ctx({ emojis: {}, publicUrl: 'http://localhost:8080' }))
    expect(texts(a)[1]).toBe('**🛡️ Tanks (1)**\nVarian (Guerrier)')
    expect(buttons(a).map((b) => b.label)).not.toContain('Voir sur le site')
  })

  it('escapes member text so it cannot break the markdown or ping anyone', () => {
    const { repo, raid } = setup({ title: '**Ony** @everyone <@123>', leader: '# Boss' })
    const c = repo.createCharacter({ name: 'Varian', class: 'WARRIOR', spec: 'prot' })
    repo.upsertSignup({ raidId: raid.id, characterId: c.id, status: 'late', comment: '_bientôt_ <@&42>', source: 'web' })
    const [header, tanks] = texts(buildAnnouncement(repo.getRaidDetail(raid.id)!, ctx()))
    expect(header).toContain('## \\*\\*Ony\\*\\* @​everyone \\<@123>')
    expect(header).toContain('Raid lead : \\# Boss')
    expect(tanks).toContain('⏰ *\\_bientôt\\_ \\<@&42>*')
  })
})

describe('discord announcement: closed raids', () => {
  it('tells when sign-ups are closed', () => {
    const now = new Date('2026-12-09T20:00:00Z')
    const base = { status: 'planned' as const, signupsLocked: false, startsAt: '2026-12-10T20:00:00Z' }
    expect(closedReason(base, now)).toBeNull()
    expect(closedReason({ ...base, status: 'cancelled' }, now)).toBe('cancelled')
    expect(closedReason({ ...base, status: 'done' }, now)).toBe('done')
    expect(closedReason({ ...base, signupsLocked: true }, now)).toBe('locked')
    // A running raid stays open for 12 hours after its start.
    expect(closedReason({ ...base, startsAt: '2026-12-09T09:00:00Z' }, now)).toBeNull()
    expect(closedReason({ ...base, startsAt: '2026-12-09T07:59:00Z' }, now)).toBe('past')
  })

  it('disables the status and spec buttons but keeps the link', () => {
    const cases: { patch: Parameters<Repo['updateRaid']>[1] | null; startsAt?: string; state: RegExp; closed: string | null }[] = [
      { patch: null, state: /^$/, closed: null },
      { patch: { status: 'cancelled' }, state: /^\*\*Raid annulé\.\*\*$/, closed: 'cancelled' },
      { patch: { status: 'done', bossesKilled: ['onyxia'] }, state: /^\*\*Raid terminé\.\*\* 1\/1 boss tombés\.$/, closed: 'done' },
      { patch: { signupsLocked: true }, state: /^\*\*Inscriptions fermées\.\*\*/, closed: 'locked' },
      { patch: null, startsAt: new Date(Date.now() - 13 * HOUR).toISOString(), state: /^\*\*Inscriptions closes\.\*\*$/, closed: 'past' },
    ]
    for (const c of cases) {
      const { repo, raid } = setup(c.startsAt ? { startsAt: c.startsAt } : {})
      if (c.patch) repo.updateRaid(raid.id, c.patch)
      const a = buildAnnouncement(repo.getRaidDetail(raid.id)!, ctx())
      expect(a.closed).toBe(c.closed)
      const disabled = c.closed != null
      for (const b of buttons(a)) {
        if (b.style === ButtonStyle.Link) expect(b.disabled ?? false).toBe(false)
        else expect(b.disabled, `${c.closed} ${b.label}`).toBe(disabled)
      }
      const stateLine = texts(a).find((t) => /^\*\*(Raid|Inscriptions)/.test(t)) ?? ''
      expect(stateLine).toMatch(c.state)
      expect(container(a).accent_color).toBe(ACCENT_COLORS[a.closed ?? 'open'])
      if (c.closed === 'cancelled') expect(texts(a)[0]).toContain('## ~~Onyxia du mercredi~~')
    }
  })
})

describe('discord announcement: budget', () => {
  it('keeps a full 40-player roster under 4000 characters and 40 components', () => {
    const { repo, raid } = setup({ description: 'Amulette de Feu-draconique obligatoire.' })
    fillRoster(repo, raid.id, { present: 40, others: 20, lateEvery: 5, nameLength: 12 })
    const a = buildAnnouncement(repo.getRaidDetail(raid.id)!, ctx({ roleId: '123456789012345678' }))
    expect(a.level).toBe(0)
    expect(a.textLength).toBeLessThanOrEqual(TEXT_BUDGET)
    expect(a.textLength).toBe(texts(a).reduce((n, t) => n + t.length, 0))
    expect(a.componentCount).toBeLessThanOrEqual(COMPONENT_LIMIT)
    expect(texts(a)[0]).toContain('**40/40** présents')
    // Every present player has one line with their class icon.
    expect(texts(a).join('\n').match(/^<:c[a-z]{2}:\d+> /gm)).toHaveLength(40)
  })

  it('degrades step by step and never exceeds the budget', () => {
    let maxLevel = 0
    let previous = -1
    for (const present of [10, 40, 60, 80, 100, 140, 200]) {
      const { repo, raid } = setup({ title: 'T'.repeat(120), leader: 'L'.repeat(60), description: 'D'.repeat(2000) })
      fillRoster(repo, raid.id, {
        present,
        others: 45,
        lateEvery: 2,
        nameLength: 24,
        surname: 'Surnamesurnamesurnamesu',
        comment: 'C'.repeat(200),
      })
      const a = buildAnnouncement(repo.getRaidDetail(raid.id)!, ctx({ roleId: '123456789012345678' }))
      const layout = LAYOUTS[a.level]!
      const all = texts(a).join('\n')
      expect(a.textLength, `${present} players`).toBeLessThanOrEqual(TEXT_BUDGET)
      expect(textLength(a.components)).toBe(a.textLength)
      expect(countComponents(a.components)).toBeLessThanOrEqual(COMPONENT_LIMIT)
      expect(a.level).toBeGreaterThanOrEqual(previous)
      previous = a.level
      maxLevel = Math.max(maxLevel, a.level)
      // What each step drops is really gone.
      if (!layout.description) expect(all).not.toMatch(/^> /m)
      if (layout.commentMax === 0) expect(all).not.toContain('*CCC')
      else expect(all).not.toContain('C'.repeat(layout.commentMax + 1))
      if (!layout.otherNames) expect(all).toContain('**Peut-être** 15 · **Réserve** 15 · **Absents** 15')
      if (!layout.classIcons) expect(all).not.toContain('<:c')
      if (layout.compactRoles) for (const block of texts(a).slice(1, 5)) expect(block.split('\n').length).toBeLessThanOrEqual(2)
      if (Number.isFinite(layout.maxPerRole)) expect(all).toMatch(/… et \d+ autres/)
      // The header and the counts survive every step.
      expect(all).toContain(`**${present}/40** présents`)
    }
    expect(maxLevel).toBeGreaterThanOrEqual(6)
  })
})
