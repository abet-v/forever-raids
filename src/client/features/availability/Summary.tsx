// The guild's count per slot: a grid of the days (afternoon and evening side by side) tinted by
// the number of players available, the fullest slots, and who comes in the slot picked.

import { Link } from 'wouter'
import { SLOT_KINDS, slotIndex, slotDay, slotKind, type SlotAnswer } from '../../../shared/availability.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import { ROLE_LABELS_PLURAL } from '../../../shared/labels.ts'
import { ROLES, type Character, type Raid, type RoleCounts } from '../../../shared/types.ts'
import { Button, clsx } from '../../components/ui.tsx'
import { CharacterName, RoleIcon, WowIcon } from '../../components/wow.tsx'
import { formatTime, pluralize } from '../../lib/format.ts'
import { PlusIcon } from '../raid/icons.tsx'
import { RoleTally } from '../raid/RaidBits.tsx'
import { AnswerIcon } from './bits.tsx'
import { Snowflake } from './Festive.tsx'
import { SLOT_SHORT, bestSlots, byRole, slotName, type DayInfo, type SlotSummary } from './week.ts'

interface Answer {
  slots: readonly SlotAnswer[]
  comment: string | null
  character: Character
}

/** Roles of the players available, the empty ones left out: small enough for a grid cell. */
function MiniRoles({ counts }: { counts: RoleCounts }) {
  return (
    <span className="flex flex-wrap items-center gap-x-1.5 text-xs leading-4">
      {ROLES.map(
        (role) =>
          counts[role] > 0 && (
            <span key={role} className="inline-flex items-center gap-0.5">
              <RoleIcon role={role} className="size-3" />
              <span className="text-ink-muted tabular">{counts[role]}</span>
            </span>
          ),
      )}
    </span>
  )
}

/** Green tint of a slot: none when nobody is available, strongest for the fullest slot of the grid. */
function tint(yes: number, max: number): string | undefined {
  if (yes === 0 || max === 0) return undefined
  return `rgb(108 199 119 / ${(0.07 + 0.25 * (yes / max)).toFixed(3)})`
}

export function SlotGrid({
  days,
  summary,
  selected,
  onSelect,
  raids,
}: {
  days: readonly DayInfo[]
  summary: readonly SlotSummary[]
  selected: number | null
  onSelect: (index: number) => void
  raids?: Map<number, Raid[]>
}) {
  const max = Math.max(0, ...summary.map((s) => s.yes))
  return (
    <div role="group" aria-label="Joueurs dispo par créneau" className="grid grid-cols-[auto_minmax(0,1fr)_minmax(0,1fr)] gap-x-1.5 gap-y-1.5">
      <span />
      {SLOT_KINDS.map((kind) => (
        <span key={kind} className="pb-0.5 text-center text-xs text-ink-faint">
          {SLOT_SHORT[kind]}
        </span>
      ))}
      {days.map((day, d) => (
        <div key={day.key} className="contents">
          <div className="flex min-w-[3.25rem] flex-col justify-center pr-1 text-sm leading-tight">
            <span className="text-ink-muted capitalize">{day.short}</span>
            {day.number && <span className="font-semibold text-ink tabular">{day.number}</span>}
          </div>
          {SLOT_KINDS.map((kind) => {
            const i = slotIndex(d, kind)
            const s = summary[i]!
            const planned = raids?.get(i) ?? []
            const note = day.notes[kind]
            const active = selected === i
            return (
              <button
                key={kind}
                type="button"
                onClick={() => onSelect(i)}
                aria-pressed={active}
                aria-label={`${slotName(day, kind)} : ${pluralize(s.yes, 'dispo', 'dispos')}, ${s.maybe} peut-être${planned.length ? `, ${pluralize(planned.length, 'raid prévu', 'raids prévus')}` : ''}`}
                style={{ background: tint(s.yes, max) }}
                className={clsx(
                  'relative flex min-h-14 flex-col justify-center gap-1 rounded-lg border px-2 py-1.5 text-left transition-colors',
                  active ? 'border-gold ring-1 ring-gold' : 'border-line hover:border-gold/50',
                  s.yes === 0 && 'bg-surface-2/60',
                )}
              >
                <span className="flex items-baseline gap-1.5">
                  <span className={clsx('text-lg leading-none font-semibold tabular', s.yes === 0 ? 'text-ink-faint' : 'text-ink')}>{s.yes}</span>
                  {s.maybe > 0 && <span className="text-xs text-info tabular">+{s.maybe}</span>}
                </span>
                {s.yes > 0 && <MiniRoles counts={s.roles} />}
                {note && <span className="text-[0.7rem] leading-tight text-gold-strong italic">{note}</span>}
                {(planned.length > 0 || note) && (
                  <span className="absolute top-1 right-1 flex items-center gap-0.5">
                    {note && <Snowflake className="size-3.5 text-gold" />}
                    {planned.map((r) => (
                      <WowIcon key={r.id} name={RAIDS[r.instance]?.icon} size="xs" />
                    ))}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      ))}
    </div>
  )
}

/** "jeu. 24 soir : 14", the fullest slots, each a button that shows the slot. */
export function BestSlots({
  days,
  summary,
  onSelect,
}: {
  days: readonly DayInfo[]
  summary: readonly SlotSummary[]
  onSelect: (index: number) => void
}) {
  const best = bestSlots(summary)
  if (best.length === 0) return null
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-muted">
      <span>Le plus de monde :</span>
      {best.map((s) => {
        const day = days[slotDay(s.index)]!
        return (
          <button
            key={s.index}
            type="button"
            onClick={() => onSelect(s.index)}
            className="rounded-md border border-line-strong bg-surface-2 px-2 py-0.5 text-ink hover:border-gold/50"
          >
            <span className="capitalize">{day.short}</span>
            {day.number && ` ${day.number}`} {SLOT_SHORT[slotKind(s.index)].toLowerCase()} ·{' '}
            <span className="font-semibold tabular">{s.yes}</span>
          </button>
        )
      })}
    </p>
  )
}

/** Who comes in one slot, by role; the raids already planned in it; for officers, a raid to create. */
export function SlotDetail({
  day,
  index,
  summary,
  answers,
  raids = [],
  onCreateRaid,
}: {
  day: DayInfo
  index: number
  summary: SlotSummary
  answers: readonly Answer[]
  raids?: readonly Raid[]
  /** Officers: opens the raid form on this slot. */
  onCreateRaid?: () => void
}) {
  const kind = slotKind(index)
  const yes = answers.filter((a) => a.slots[index] === 'yes')
  const maybe = answers.filter((a) => a.slots[index] === 'maybe')
  const no = answers.length - yes.length - maybe.length
  const note = day.notes[kind]
  return (
    <section aria-label={slotName(day, kind)} className="flex flex-col gap-3 rounded-lg border border-line bg-surface-2/60 p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[0.95rem] font-semibold text-gold">{slotName(day, kind)}</h3>
          <p className="text-xs text-ink-muted">
            {pluralize(summary.yes, 'dispo', 'dispos')} · {summary.maybe} peut-être · {pluralize(no, 'pas dispo', 'pas dispos')}
          </p>
        </div>
        {onCreateRaid && (
          <Button size="sm" icon={<PlusIcon />} onClick={onCreateRaid}>
            Créer un raid
          </Button>
        )}
      </div>
      {note && (
        <p className="flex items-center gap-2 text-sm text-gold-strong italic">
          <Snowflake className="size-4 text-gold" /> {note}
        </p>
      )}
      {raids.length > 0 && (
        <ul className="flex flex-col gap-1 text-sm">
          {raids.map((r) => (
            <li key={r.id} className="flex items-center gap-2">
              <WowIcon name={RAIDS[r.instance]?.icon} size="xs" />
              <Link href={`/raids/${r.id}`} className="truncate text-gold hover:underline">
                {r.title}
              </Link>
              <span className="text-ink-faint tabular">{formatTime(r.startsAt)}</span>
            </li>
          ))}
        </ul>
      )}
      {yes.length > 0 && <RoleTally counts={summary.roles} />}
      {yes.length === 0 && maybe.length === 0 ? (
        <p className="text-sm text-ink-faint">Personne pour l’instant.</p>
      ) : (
        <div className="flex flex-col gap-2">
          {byRole(yes).map((g) => (
            <div key={g.role} className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="inline-flex w-full items-center gap-1.5 text-xs text-ink-faint sm:w-24">
                <RoleIcon role={g.role} className="size-3.5" /> {ROLE_LABELS_PLURAL[g.role]}
              </span>
              {g.items.map((a) => (
                <CharacterName key={a.character.id} character={a.character} className="text-[0.95rem]" />
              ))}
            </div>
          ))}
          {maybe.length > 0 && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line/60 pt-2">
              <span className="inline-flex w-full items-center gap-1.5 text-xs text-info sm:w-24">
                <AnswerIcon answer="maybe" className="size-3.5" /> Peut-être
              </span>
              {maybe.map((a) => (
                <CharacterName key={a.character.id} character={a.character} className="text-[0.95rem]" />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  )
}
