// Roster of a raid: present players in four role columns, then the maybes, the bench and
// the absents. Officers can change a status or a spec, remove someone, or add a character.

import { useId, useMemo, useState } from 'react'
import { useIsOfficer } from '../../api.ts'
import { Badge, Button, Card, ConfirmButton, Select, clsx, useToast } from '../../components/ui.tsx'
import { CharacterName, RoleIcon, statusTone } from '../../components/wow.tsx'
import { pluralize } from '../../lib/format.ts'
import { RAIDS } from '../../../shared/game/raids.ts'
import { specsOfClass } from '../../../shared/game/specs.ts'
import { ROLE_LABELS_PLURAL, STATUS_LABELS } from '../../../shared/labels.ts'
import { deName } from '../../../shared/text.ts'
import { ROLES, SIGNUP_STATUSES, type RaidDetail, type Role, type Signup, type SignupStatus } from '../../../shared/types.ts'
import { AddSignupModal } from './AddSignupModal.tsx'
import { DiscordIcon, MoreIcon, PlusIcon } from './icons.tsx'
import { useSignupDelete, useSignupPatch } from './mutations.ts'
import { StatusDot } from './RaidBits.tsx'
import { buildRoster, closedReason, targetState } from './roster.ts'

export function RosterBoard({ raid }: { raid: RaidDetail }) {
  const officer = useIsOfficer()
  const roster = useMemo(() => buildRoster(raid.signups), [raid.signups])
  const targets = RAIDS[raid.instance]?.roleTargets
  const [adding, setAdding] = useState(false)
  const over = roster.present - raid.size

  return (
    <Card
      title="Roster"
      subtitle={
        <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
          <span className="tabular">
            <span className="font-semibold text-ink">{roster.present}</span> / {raid.size} présents
          </span>
          {over > 0 && <Badge tone="warn">{over} de trop pour un raid à {raid.size}</Badge>}
          <span className="text-ink-faint">
            · {roster.tentative.length} peut-être · {roster.bench.length} en réserve ·{' '}
            {pluralize(roster.absent.length, 'absent', 'absents')}
          </span>
        </span>
      }
      actions={
        officer && (
          <Button size="sm" icon={<PlusIcon />} onClick={() => setAdding(true)}>
            Ajouter quelqu’un
          </Button>
        )
      }
    >
      {raid.signups.length === 0 ? (
        <p className="py-6 text-center text-sm text-ink-muted">
          {closedReason(raid) ? 'Personne n’a répondu à ce raid.' : 'Personne n’a encore répondu. Lance-toi !'}
        </p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-x-5 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
            {ROLES.map((role) => (
              <RoleColumn
                key={role}
                role={role}
                signups={roster.byRole[role]}
                target={role === 'tank' || role === 'healer' ? targets?.[role] : undefined}
                officer={officer}
                raidId={raid.id}
              />
            ))}
          </div>
          <OtherSection status="tentative" title="Peut-être" signups={roster.tentative} officer={officer} raidId={raid.id} showComments />
          <OtherSection status="bench" title="Réserve" signups={roster.bench} officer={officer} raidId={raid.id} showComments />
          <OtherSection
            status="absent"
            title="Absents"
            signups={roster.absent}
            officer={officer}
            raidId={raid.id}
            showComments={officer}
          />
        </>
      )}
      {officer && <AddSignupModal raid={raid} open={adding} onClose={() => setAdding(false)} />}
    </Card>
  )
}

function RoleColumn({
  role,
  signups,
  target,
  officer,
  raidId,
}: {
  role: Role
  signups: Signup[]
  target: readonly [number, number] | undefined
  officer: boolean
  raidId: number
}) {
  const headingId = useId()
  const state = targetState(signups.length, target)
  return (
    <section aria-labelledby={headingId} className="min-w-0">
      <h3 id={headingId} className="mb-1 flex items-center gap-2 border-b border-line pb-1.5 text-sm font-semibold text-ink">
        <span aria-hidden="true" className="inline-flex">
          <RoleIcon role={role} />
        </span>
        {ROLE_LABELS_PLURAL[role]}
        <span className="tabular text-ink-muted">{signups.length}</span>
        {target && (
          <span
            className={clsx('ml-auto text-xs font-normal tabular', state === 'low' ? 'text-warn' : 'text-ink-faint')}
            title="Fourchette conseillée pour ce raid"
          >
            {target[0] === target[1] ? target[0] : `${target[0]}–${target[1]}`} conseillés
          </span>
        )}
      </h3>
      {signups.length === 0 ? (
        <p className="py-1 text-sm text-ink-faint">Personne</p>
      ) : (
        <ul className="divide-y divide-line/50">
          {signups.map((su) => (
            <SignupRow key={su.id} signup={su} officer={officer} raidId={raidId} showComment />
          ))}
        </ul>
      )}
    </section>
  )
}

function OtherSection({
  status,
  title,
  signups,
  officer,
  raidId,
  showComments,
}: {
  status: SignupStatus
  title: string
  signups: Signup[]
  officer: boolean
  raidId: number
  showComments: boolean
}) {
  const headingId = useId()
  if (signups.length === 0) return null
  return (
    <section aria-labelledby={headingId} className="mt-5 border-t border-line pt-3">
      <h3 id={headingId} className="mb-1 flex items-center gap-2 text-sm font-semibold text-ink-muted">
        <StatusDot status={status} />
        {title}
        <span className="tabular">{signups.length}</span>
      </h3>
      <ul className="grid grid-cols-1 gap-x-5 sm:grid-cols-2 xl:grid-cols-3">
        {signups.map((su) => (
          <SignupRow key={su.id} signup={su} officer={officer} raidId={raidId} showComment={showComments} />
        ))}
      </ul>
    </section>
  )
}

function SignupRow({
  signup,
  officer,
  raidId,
  showComment,
}: {
  signup: Signup
  officer: boolean
  raidId: number
  showComment: boolean
}) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const c = signup.character
  return (
    <li className="min-w-0 py-1">
      <div className="flex min-w-0 items-center gap-1.5">
        <CharacterName character={c} spec={signup.spec} className="min-w-0" />
        {signup.status === 'late' && <Badge tone="warn">Retard</Badge>}
        {signup.source === 'discord' && (
          <DiscordIcon className="size-3.5 text-[#8c94f5]" title="Inscrit depuis Discord" />
        )}
        {officer && (
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? panelId : undefined}
            onClick={() => setOpen((o) => !o)}
            className={clsx(
              'ml-auto grid size-7 shrink-0 place-items-center rounded-md text-ink-faint transition-colors hover:bg-surface-3 hover:text-ink',
              open && 'bg-surface-3 text-ink',
            )}
          >
            <MoreIcon />
            <span className="sr-only">Gérer l’inscription {deName(c.name)}</span>
          </button>
        )}
      </div>
      {showComment && signup.comment && (
        <p className="ml-[1.625rem] text-xs break-words text-ink-muted">{signup.comment}</p>
      )}
      {officer && open && <SignupRowActions id={panelId} signup={signup} raidId={raidId} />}
    </li>
  )
}

function SignupRowActions({ id, signup, raidId }: { id: string; signup: Signup; raidId: number }) {
  const toast = useToast()
  const patch = useSignupPatch(raidId)
  const remove = useSignupDelete(raidId)
  const name = signup.character.name
  const specs = specsOfClass(signup.character.class)
  const busy = patch.isPending || remove.isPending

  const setStatus = (status: SignupStatus) => {
    if (status === signup.status) return
    patch.mutate(
      { id: signup.id, patch: { status } },
      { onSuccess: () => toast.ok(`${name} : ${STATUS_LABELS[status]}`), onError: (e) => toast.error(e) },
    )
  }

  return (
    <div id={id} className="mt-1 mb-1.5 flex flex-col gap-2 rounded-lg border border-line bg-surface-2 p-2">
      <div role="group" aria-label={`Statut ${deName(name)}`} className="flex flex-wrap gap-1">
        {SIGNUP_STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={s === signup.status}
            disabled={busy}
            onClick={() => setStatus(s)}
            className={clsx(
              'rounded-md border px-2 py-1 text-xs font-medium transition-colors disabled:opacity-50',
              s === signup.status ? statusTone(s) : 'border-line-strong text-ink-muted hover:border-gold/50 hover:text-ink',
            )}
          >
            {STATUS_LABELS[s]}
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {specs.length > 1 && (
          <Select
            aria-label={`Spé ${deName(name)}`}
            value={signup.spec}
            disabled={busy}
            onChange={(e) =>
              patch.mutate(
                { id: signup.id, patch: { spec: e.target.value } },
                { onSuccess: () => toast.ok(`Spé ${deName(name)} changée`), onError: (err) => toast.error(err) },
              )
            }
            className="h-8 w-auto min-w-0 flex-1 text-sm"
          >
            {specs.map((s) => (
              <option key={s.key} value={s.key}>
                {s.nameFr}
              </option>
            ))}
          </Select>
        )}
        <ConfirmButton
          question="Retirer ?"
          confirmLabel="Oui"
          loading={remove.isPending}
          onConfirm={() =>
            remove.mutate(
              { id: signup.id, characterId: signup.characterId },
              { onSuccess: () => toast.ok(`${name} retiré du raid`), onError: (e) => toast.error(e) },
            )
          }
        >
          Retirer
        </ConfirmButton>
      </div>
    </div>
  )
}
