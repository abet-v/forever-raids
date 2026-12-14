// "Strat" tab of a raid: the boss order, what not to forget on each boss, and who does what.
// The notes belong to the instance (rewriting them changes every raid of it); the assignment
// lines belong to this raid. Everyone reads; officers edit each block in place.

import { Fragment, useEffect, useState } from 'react'
import { api, qk, useApiMutation, useIsOfficer, useRaidStrat } from '../../api.ts'
import { Badge, Button, Card, ErrorBox, Loading, clsx, useToast } from '../../components/ui.tsx'
import { CharacterName } from '../../components/wow.tsx'
import { formatRelative, formatShortDate, pluralize } from '../../lib/format.ts'
import { useMe } from '../../lib/identity.ts'
import { RAIDS, type BossInfo, type RaidInfo } from '../../../shared/game/raids.ts'
import { bossStrat, STRATS } from '../../../shared/game/strats.ts'
import {
  GENERAL_SECTION,
  noteLines,
  type BossAssignments,
  type RaidStrat,
  type RaidStratRef,
  type StratCharacter,
  type StratNote,
} from '../../../shared/strat.ts'
import type { RaidDetail } from '../../../shared/types.ts'
import { LockIcon } from '../raid/icons.tsx'
import { AssignmentEditor, NoteEditor } from './editors.tsx'
import { PRESENCE_LABELS, playerSummary, presenceOf, wingStart, type PlayerAssignments, type Presence } from './strat.ts'

export function StratTab({ raid }: { raid: RaidDetail }) {
  const query = useRaidStrat(raid.id)
  if (query.data) return <StratView raid={raid} strat={query.data} />
  return query.isError ? <ErrorBox error={query.error} /> : <Loading label="Chargement de la strat…" />
}

function StratView({ raid, strat }: { raid: RaidDetail; strat: RaidStrat }) {
  const officer = useIsOfficer()
  const me = useMe()
  const info = RAIDS[raid.instance]
  const bosses = info?.bosses ?? []
  const notes = new Map(strat.notes.map((n) => [n.section, n]))
  const lines = new Map(strat.assignments.map((a) => [a.bossKey, a]))
  const killed = new Set(raid.bossesKilled)
  const general = notes.get(GENERAL_SECTION)
  const source = STRATS[raid.instance]?.source ?? null
  const nothingSaved = !strat.assignments.some((a) => a.saved)

  // A shared link to a boss (/raids/1/strat#boss-khalith): its card exists once the data is here.
  useEffect(() => {
    const id = window.location.hash.slice(1)
    if (id.startsWith('boss-')) document.getElementById(id)?.scrollIntoView()
  }, [])

  return (
    <div className="flex flex-col gap-5">
      {officer && strat.previous && nothingSaved && <CopyFromPrevious raidId={raid.id} previous={strat.previous} />}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
        {general && (
          <Card title="Avant d’y aller">
            <NoteBlock instance={raid.instance} note={general} source={source} officer={officer} />
          </Card>
        )}
        <BossOrder info={info} killed={killed} />
      </div>

      <WhoDoesWhat summary={playerSummary(strat, raid.signups, me)} me={me} officer={officer} />

      {bosses.map((boss, i) => {
        const wing = wingStart(bosses, i)
        return (
          <Fragment key={boss.key}>
            {info?.gate?.beforeBoss === boss.key && <Divider label={info.gate.label} locked />}
            {wing && <Divider label={wing} />}
            <BossCard
              raid={raid}
              strat={strat}
              boss={boss}
              no={i + 1}
              note={notes.get(boss.key)}
              assignments={lines.get(boss.key)}
              killed={killed.has(boss.key)}
              officer={officer}
            />
          </Fragment>
        )
      })}
    </div>
  )
}

/** Anchor of a boss card, for the links of the order and of "Qui fait quoi". */
const bossAnchor = (key: string) => `boss-${key}`

function BossOrder({ info, killed }: { info: RaidInfo | undefined; killed: Set<string> }) {
  const bosses = info?.bosses ?? []
  return (
    <Card title="Ordre des boss" subtitle={`${pluralize(bosses.length, 'boss', 'boss')}, dans l’ordre où on les fait`}>
      <ol className="flex flex-col gap-1 text-sm">
        {bosses.map((b, i) => {
          const wing = wingStart(bosses, i)
          return (
            <Fragment key={b.key}>
              {info?.gate?.beforeBoss === b.key && (
                <li className="my-1 flex items-center gap-2 border-y border-line py-1.5 text-xs text-ink-muted">
                  <LockIcon className="size-3.5 shrink-0 text-gold" />
                  {info.gate.short}
                </li>
              )}
              {wing && <li className="mt-2 text-xs font-semibold tracking-wider text-ink-faint uppercase">{wing}</li>}
              <li>
                <a
                  href={`#${bossAnchor(b.key)}`}
                  className="flex items-center gap-2 rounded py-0.5 text-ink transition-colors hover:text-gold"
                >
                  <span className="w-5 shrink-0 text-right text-ink-faint tabular">{i + 1}.</span>
                  <span className="min-w-0 truncate">{b.nameFr}</span>
                  {killed.has(b.key) && (
                    <Badge tone="ok" className="ml-auto">
                      tué
                    </Badge>
                  )}
                </a>
              </li>
            </Fragment>
          )
        })}
      </ol>
    </Card>
  )
}

/** A line between boss cards: a way that stays shut (locked), or the start of a wing. */
function Divider({ label, locked = false }: { label: string; locked?: boolean }) {
  return (
    <div className="flex items-center gap-3 text-sm text-ink-muted">
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
      <span className="inline-flex max-w-prose items-center gap-2 text-center">
        {locked && <LockIcon className="size-4 shrink-0 text-gold" />}
        {label}
      </span>
      <span aria-hidden="true" className="h-px flex-1 bg-line" />
    </div>
  )
}

function WhoDoesWhat({ summary, me, officer }: { summary: PlayerAssignments[]; me: number | null; officer: boolean }) {
  return (
    <Card
      title="Qui fait quoi"
      subtitle={summary.length > 0 ? pluralize(summary.length, 'joueur assigné', 'joueurs assignés') : undefined}
    >
      {summary.length === 0 ? (
        <p className="text-sm text-ink-muted">
          Personne n’est encore assigné.{' '}
          {officer ? 'Remplis les lignes de chaque boss plus bas.' : 'Les officiers rempliront les lignes de chaque boss.'}
        </p>
      ) : (
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {summary.map((p) => {
            const mine = p.character.id === me
            return (
              <li
                key={p.character.id}
                className={clsx('min-w-0 rounded-lg border p-3', mine ? 'border-gold/50 bg-gold/5' : 'border-line bg-surface-2/40')}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <CharacterName character={p.character} className="max-w-full" />
                  {mine && <Badge tone="gold">toi</Badge>}
                  <PresenceBadge presence={p.presence} />
                </div>
                <ul className="mt-2 flex flex-col gap-1 text-sm">
                  {p.tasks.map((t, i) => (
                    <li key={`${t.bossKey}-${i}`} className="break-words">
                      <a href={`#${bossAnchor(t.bossKey)}`} className="text-ink-faint transition-colors hover:text-gold">
                        {t.bossNo}. {t.bossName} :
                      </a>{' '}
                      <span className="text-ink">{t.label}</span>
                    </li>
                  ))}
                </ul>
              </li>
            )
          })}
        </ul>
      )}
    </Card>
  )
}

function PresenceBadge({ presence }: { presence: Presence }) {
  if (presence === 'present') return null
  return (
    <Badge tone={presence === 'tentative' || presence === 'bench' ? 'warn' : 'bad'} title="Pas confirmé pour ce raid">
      {PRESENCE_LABELS[presence]}
    </Badge>
  )
}

function BossCard({
  raid,
  strat,
  boss,
  no,
  note,
  assignments,
  killed,
  officer,
}: {
  raid: RaidDetail
  strat: RaidStrat
  boss: BossInfo
  no: number
  note: StratNote | undefined
  assignments: BossAssignments | undefined
  killed: boolean
  officer: boolean
}) {
  const tanks = bossStrat(raid.instance, boss.key)?.tanks
  const subtitle = [boss.nameEn !== boss.nameFr ? boss.nameEn : null, tanks ? pluralize(tanks, 'tank', 'tanks') : null]
    .filter(Boolean)
    .join(' · ')
  return (
    // The sticky site header covers the top of the page: about 9 rem on phones, 4 rem above.
    <div id={bossAnchor(boss.key)} className="scroll-mt-40 sm:scroll-mt-24">
      <Card
        title={`${no}. ${boss.nameFr}`}
        subtitle={subtitle || undefined}
        actions={
          <>
            {boss.final && <Badge tone="neutral">boss final</Badge>}
            {killed && <Badge tone="ok">tué</Badge>}
          </>
        }
        bodyClassName="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]"
      >
        <div className="min-w-0">
          <BlockTitle>À ne pas oublier</BlockTitle>
          {note ? (
            <NoteBlock instance={raid.instance} note={note} source={null} officer={officer} />
          ) : (
            <p className="text-sm text-ink-faint">Pas encore de strat pour ce boss.</p>
          )}
        </div>
        <div className="min-w-0">
          <BlockTitle>Assignations</BlockTitle>
          {assignments && <AssignmentBlock raid={raid} strat={strat} assignments={assignments} officer={officer} />}
        </div>
      </Card>
    </div>
  )
}

function BlockTitle({ children }: { children: string }) {
  return <h3 className="mb-2 text-xs font-semibold tracking-wider text-ink-faint uppercase">{children}</h3>
}

function NoteBlock({
  instance,
  note,
  source,
  officer,
}: {
  instance: string
  note: StratNote
  source: string | null
  officer: boolean
}) {
  const [editing, setEditing] = useState(false)
  if (editing) return <NoteEditor instance={instance} note={note} onDone={() => setEditing(false)} />
  const lines = noteLines(note.text)
  return (
    <div className="flex flex-col gap-3">
      {lines.length === 0 ? (
        <p className="text-sm text-ink-faint">Pas encore de strat pour ce boss.</p>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm leading-relaxed text-ink">
          {lines.map((line, i) => (
            <li key={i} className={clsx('flex gap-2', line.depth === 1 && 'ml-5 text-ink-muted')}>
              <span
                aria-hidden="true"
                className={clsx('mt-[0.6rem] size-1 shrink-0 rounded-full', line.depth === 1 ? 'bg-ink-faint' : 'bg-gold/70')}
              />
              <span className="min-w-0 break-words">{line.text}</span>
            </li>
          ))}
        </ul>
      )}
      <Footer
        info={
          note.custom
            ? `Modifié par les officiers ${note.updatedAt ? formatRelative(note.updatedAt) : ''}`.trim()
            : lines.length > 0 && source
              ? `D’après : ${source}`
              : null
        }
        action={officer ? { label: 'Modifier', onClick: () => setEditing(true) } : null}
      />
    </div>
  )
}

function AssignmentBlock({
  raid,
  strat,
  assignments,
  officer,
}: {
  raid: RaidDetail
  strat: RaidStrat
  assignments: BossAssignments
  officer: boolean
}) {
  const [editing, setEditing] = useState(false)
  const characters = new Map<number, StratCharacter>(strat.characters.map((c) => [c.id, c]))
  if (editing)
    return (
      <AssignmentEditor raid={raid} assignments={assignments} characters={characters} onDone={() => setEditing(false)} />
    )
  const filled = assignments.rows.some((r) => r.characterIds.length > 0)
  return (
    <div className="flex flex-col gap-3">
      {assignments.rows.length === 0 ? (
        <p className="text-sm text-ink-faint">Aucune assignation pour ce boss.</p>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {assignments.rows.map((row, i) => (
            <li key={i} className="min-w-0">
              <p className="text-sm break-words text-ink-muted">{row.label}</p>
              <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1">
                {row.characterIds.length === 0 ? (
                  <span className="text-sm text-ink-faint italic">à attribuer</span>
                ) : (
                  row.characterIds.map((id) => {
                    const c = characters.get(id)
                    return c ? (
                      <span key={id} className="inline-flex min-w-0 items-center gap-1.5">
                        <CharacterName character={c} />
                        <PresenceBadge presence={presenceOf(id, raid.signups)} />
                      </span>
                    ) : null
                  })
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Footer
        info={assignments.saved && assignments.updatedAt ? `Modifié ${formatRelative(assignments.updatedAt)}` : null}
        action={officer ? { label: filled ? 'Modifier' : 'Attribuer', onClick: () => setEditing(true) } : null}
      />
    </div>
  )
}

function Footer({ info, action }: { info: string | null; action: { label: string; onClick: () => void } | null }) {
  if (!info && !action) return null
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-faint">
      {info && <span>{info}</span>}
      {action && (
        <Button variant="secondary" size="sm" onClick={action.onClick} className="ml-auto">
          {action.label}
        </Button>
      )}
    </div>
  )
}

function CopyFromPrevious({ raidId, previous }: { raidId: number; previous: RaidStratRef }) {
  const toast = useToast()
  const copy = useApiMutation((_: void) => api.copyAssignments(raidId, previous.raidId), {
    invalidate: (res, _args, qc) => qc.setQueryData(qk.raidStrat(raidId), res),
  })
  return (
    <div className="flex flex-col gap-3 rounded-card border border-gold/30 bg-gold/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-sm text-ink-muted">
        Pas encore d’assignations pour ce raid. Celles de « {previous.title} » ({formatShortDate(previous.startsAt)})
        peuvent servir de base : seuls les joueurs inscrits ici sont gardés.
      </p>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <Button
          variant="primary"
          size="sm"
          loading={copy.isPending}
          onClick={() => copy.mutate(undefined, { onSuccess: () => toast.ok('Assignations reprises du raid précédent') })}
        >
          Reprendre ces assignations
        </Button>
        <ErrorBox error={copy.error} />
      </div>
    </div>
  )
}
