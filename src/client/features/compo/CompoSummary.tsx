// Top of the Compo tab: role counters against the instance guideline, attendance, the
// "peut-être", and the class spread.

import clsx from 'clsx'
import type { CompoAnalysis } from '../../../shared/compo.ts'
import { CLASS_LIST } from '../../../shared/game/classes.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import { roleOf } from '../../../shared/game/specs.ts'
import { ROLE_LABELS_PLURAL } from '../../../shared/labels.ts'
import { ROLES, type RaidDetail, type Role, type Signup } from '../../../shared/types.ts'
import { Card } from '../../components/ui.tsx'
import { ClassIcon, RoleIcon } from '../../components/wow.tsx'
import { pluralize } from '../../lib/format.ts'
import { rangeText, roleGap, roleTone, type Tone } from './wording.ts'

const TONE_TEXT: Record<Tone, string> = { ok: 'text-ok', warn: 'text-warn', bad: 'text-bad' }
const TONE_BORDER: Record<Tone, string> = { ok: 'border-ok/35', warn: 'border-warn/45', bad: 'border-bad/50' }

function countRoles(signups: readonly Signup[]): Record<Role, number> {
  const out = Object.fromEntries(ROLES.map((r) => [r, 0])) as Record<Role, number>
  for (const s of signups) out[roleOf(s.spec)] += 1
  return out
}

export function CompoSummary({ raid, analysis }: { raid: RaidDetail; analysis: CompoAnalysis }) {
  const targets = RAIDS[raid.instance]?.roleTargets
  const standbyRoles = countRoles(analysis.standby)
  return (
    <Card title="Composition" subtitle="Joueurs annoncés présents ou en retard.">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {ROLES.map((role) => (
          <RoleTile
            key={role}
            role={role}
            count={analysis.roleCounts[role]}
            standby={standbyRoles[role]}
            target={role === 'tank' ? targets?.tank : role === 'healer' ? targets?.healer : undefined}
          />
        ))}
      </div>
      <div className="mt-4 flex flex-wrap items-start gap-x-10 gap-y-4">
        <Attendance present={analysis.present} size={raid.size} />
        <Standby standby={analysis.standby} />
      </div>
      <ClassSpread counts={analysis.classCounts} />
    </Card>
  )
}

function RoleTile({ role, count, standby, target }: { role: Role; count: number; standby: number; target?: [number, number] }) {
  const tone = roleTone(count, target)
  return (
    <div className={clsx('rounded-lg border bg-surface-2 px-3 py-2.5', tone ? TONE_BORDER[tone] : 'border-line')}>
      <p className="flex items-center gap-1.5 text-sm text-ink-muted">
        <span aria-hidden="true" className="inline-flex">
          <RoleIcon role={role} className="size-3.5" />
        </span>
        {ROLE_LABELS_PLURAL[role]}
      </p>
      <p className="mt-1 flex items-baseline gap-2">
        <span className={clsx('font-display text-2xl leading-none font-semibold tabular', tone ? TONE_TEXT[tone] : 'text-ink')}>{count}</span>
        {standby > 0 && (
          <span className="text-xs text-info tabular">
            +{standby}
            <span className="sr-only"> si les peut-être viennent</span>
          </span>
        )}
      </p>
      <p className="mt-1 text-xs leading-snug text-ink-faint">
        {target ? (
          <>
            {`repère indicatif\u00a0: ${rangeText(target).replaceAll(' ', '\u00a0')}`}
            <span className={clsx('block', tone ? TONE_TEXT[tone] : undefined)}>{roleGap(count, target)}</span>
          </>
        ) : (
          'pas de repère'
        )}
      </p>
    </div>
  )
}

function Attendance({ present, size }: { present: readonly Signup[]; size: number }) {
  const count = present.length
  const late = present.filter((s) => s.status === 'late').length
  const over = count - size
  const details = [
    late > 0 ? `dont ${late} en retard` : null,
    over > 0 ? `${over} de trop` : over === 0 ? 'raid complet' : pluralize(-over, 'place libre', 'places libres'),
  ].filter(Boolean)
  return (
    <div className="min-w-0">
      <p className="flex items-baseline gap-1.5">
        <span className={clsx('font-display text-2xl leading-none font-semibold tabular', over > 0 ? 'text-bad' : 'text-ink')}>{count}</span>
        <span className="text-ink-muted">/ {size} présents</span>
      </p>
      <div className="mt-2 h-1.5 w-52 max-w-full overflow-hidden rounded-full bg-surface-3" aria-hidden="true">
        <div
          className={clsx('h-full rounded-full', over > 0 ? 'bg-bad' : over === 0 ? 'bg-ok' : 'bg-gold')}
          style={{ width: `${Math.min(100, size > 0 ? (count / size) * 100 : 0)}%` }}
        />
      </div>
      <p className="mt-1.5 text-xs text-ink-faint">{details.join(' · ')}</p>
    </div>
  )
}

function Standby({ standby }: { standby: readonly Signup[] }) {
  if (standby.length === 0) return <p className="text-sm text-ink-faint">Aucun peut-être ni remplaçant pour l’instant.</p>
  const tentative = standby.filter((s) => s.status === 'tentative').length
  const bench = standby.length - tentative
  const details = [tentative > 0 ? `${tentative} peut-être` : null, bench > 0 ? `${bench} en réserve` : null].filter(Boolean)
  return (
    <div className="min-w-0">
      <p className="flex items-baseline gap-1.5">
        <span className="font-display text-2xl leading-none font-semibold text-info tabular">+{standby.length}</span>
        <span className="text-ink-muted">si les peut-être viennent</span>
      </p>
      <p className="mt-1.5 text-xs text-ink-faint">{details.join(' · ')}</p>
    </div>
  )
}

function ClassSpread({ counts }: { counts: CompoAnalysis['classCounts'] }) {
  return (
    <ul className="mt-4 flex flex-wrap gap-1.5 border-t border-line pt-4" aria-label="Classes présentes">
      {CLASS_LIST.map((c) => {
        const n = counts[c.key]
        return (
          <li
            key={c.key}
            className={clsx(
              'flex items-center gap-1.5 rounded-lg border border-line bg-surface-2 py-1 pr-2.5 pl-1',
              n === 0 && 'opacity-40 grayscale',
            )}
          >
            <ClassIcon cls={c.key} size="md" />
            <span className="text-sm font-semibold tabular" style={n > 0 ? { color: c.color } : undefined}>
              {n}
            </span>
          </li>
        )
      })}
    </ul>
  )
}
