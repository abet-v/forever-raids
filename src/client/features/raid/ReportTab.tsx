// "Bilan" of a raid. Officers tick who came, the bosses killed, add the logs and a report,
// then close the raid (saving again later just updates it). Everyone else reads it.

import { useId, useState, type FormEvent } from 'react'
import { api, invalidateRaid, useApiMutation, useIsOfficer, type CloseRaidInput } from '../../api.ts'
import { Badge, Button, Card, ErrorBox, Field, Input, Textarea, clsx, useToast } from '../../components/ui.tsx'
import { CharacterName, StatusBadge } from '../../components/wow.tsx'
import { pluralize } from '../../lib/format.ts'
import { RAIDS, type BossInfo } from '../../../shared/game/raids.ts'
import type { RaidDetail, Signup } from '../../../shared/types.ts'
import { ExternalIcon } from './icons.tsx'
import { invalidateRaidPeople } from './mutations.ts'
import { defaultAttended, isPresentStatus, logUrlError, reportChanges, type ReportFields } from './roster.ts'
import { raidPhase } from './schedule.ts'

export function ReportTab({ raid }: { raid: RaidDetail }) {
  const officer = useIsOfficer()
  // The form is seeded once: live updates (another officer locking the raid...) must not wipe
  // what is being typed. Sign-ups added meanwhile still show up with their default.
  return officer ? <ReportForm raid={raid} /> : <ReportView raid={raid} />
}

function ReportForm({ raid }: { raid: RaidDetail }) {
  const toast = useToast()
  const uid = useId()
  const bosses = RAIDS[raid.instance]?.bosses ?? []
  // What the form opened with, then what it last saved: only the fields changed since are
  // sent, so saving never puts back a value another officer changed meanwhile.
  const [seed, setSeed] = useState<ReportFields>(() => ({
    logUrl: raid.logUrl,
    report: raid.report,
    bossesKilled: raid.bossesKilled,
  }))
  const [attended, setAttended] = useState<Record<number, boolean>>({})
  const [killed, setKilled] = useState<Set<string>>(() => new Set(raid.bossesKilled))
  const [logUrl, setLogUrl] = useState(raid.logUrl ?? '')
  const [report, setReport] = useState(raid.report ?? '')
  const [showLogError, setShowLogError] = useState(false)
  const close = useApiMutation((input: CloseRaidInput) => api.closeRaid(raid.id, input), {
    invalidate: (_res, _args, qc) => {
      invalidateRaid(qc, raid.id)
      // Attendance rates of everyone change.
      invalidateRaidPeople(qc)
    },
  })

  const done = raid.status === 'done'
  const isChecked = (su: Signup) => attended[su.id] ?? defaultAttended(su)
  const checkedCount = raid.signups.filter(isChecked).length
  const logError = logUrlError(logUrl)
  const phase = raidPhase(raid)

  const setAll = (value: boolean | null) =>
    setAttended(value == null ? {} : Object.fromEntries(raid.signups.map((su) => [su.id, value])))

  const toggleBoss = (key: string, on: boolean) =>
    setKilled((prev) => {
      const next = new Set(prev)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })

  const submit = (e: FormEvent) => {
    e.preventDefault()
    // Enter in the logs field submits too: one request at a time.
    if (close.isPending) return
    if (logError) {
      setShowLogError(true)
      return
    }
    const changes = reportChanges(seed, { logUrl, report, killed }, bosses.map((b) => b.key))
    close.mutate(
      // The attendance list always goes: it is the whole point of closing.
      { attendance: raid.signups.map((su) => ({ signupId: su.id, attended: isChecked(su) })), ...changes },
      {
        onSuccess: () => {
          setSeed((prev) => ({ ...prev, ...changes }))
          toast.ok(done ? 'Bilan enregistré' : 'Raid clôturé. GG à tous !')
        },
      },
    )
  }

  return (
    <form onSubmit={submit} noValidate className="flex flex-col gap-5">
      {phase === 'planned' && (
        <p className="rounded-lg border border-warn/35 bg-warn/10 px-3 py-2 text-sm text-warn">
          Ce raid n’a pas encore commencé : ne le clôture qu’une fois terminé.
        </p>
      )}
      {raid.status === 'cancelled' && (
        <p className="rounded-lg border border-line-strong bg-surface-2 px-3 py-2 text-sm text-ink-muted">
          Ce raid est annulé. Le clôturer le passera en « Terminé » et comptera la présence.
        </p>
      )}

      <Card
        title="Présence"
        subtitle={`${pluralize(checkedCount, 'présent coché', 'présents cochés')} sur ${pluralize(raid.signups.length, 'réponse', 'réponses')}. Par défaut : présents et en retard.`}
        actions={
          raid.signups.length > 0 && (
            <>
              <Button size="sm" variant="ghost" onClick={() => setAll(true)}>
                Tous
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAll(false)}>
                Aucun
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setAll(null)}>
                Par défaut
              </Button>
            </>
          )
        }
      >
        {raid.signups.length === 0 ? (
          <p className="text-sm text-ink-muted">
            Personne n’est inscrit. Ajoute les présents depuis l’onglet Inscriptions (« Ajouter quelqu’un »).
          </p>
        ) : (
          <ul className="grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
            {raid.signups.map((su) => (
              <li key={su.id}>
                <label className="flex min-w-0 cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-gold"
                    checked={isChecked(su)}
                    onChange={(e) => setAttended((prev) => ({ ...prev, [su.id]: e.target.checked }))}
                  />
                  <CharacterName character={su.character} spec={su.spec} isStatic className="min-w-0" />
                  <StatusBadge status={su.status} className="ml-auto" />
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-3 text-xs text-ink-faint">
          Quelqu’un est venu sans s’inscrire ? Ajoute-le depuis l’onglet Inscriptions, il apparaîtra ici.
        </p>
      </Card>

      {bosses.length > 0 && (
        <Card title="Boss tués" subtitle={`${bosses.filter((b) => killed.has(b.key)).length} / ${bosses.length}`}>
          <ul className="grid grid-cols-1 gap-x-4 sm:grid-cols-2 lg:grid-cols-3">
            {bosses.map((b) => (
              <li key={b.key}>
                <label className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1.5 hover:bg-surface-2">
                  <input
                    type="checkbox"
                    className="size-4 shrink-0 accent-gold"
                    checked={killed.has(b.key)}
                    onChange={(e) => toggleBoss(b.key, e.target.checked)}
                  />
                  <span className="min-w-0 text-sm text-ink">{b.nameFr}</span>
                  {b.final && (
                    <Badge tone="gold" className="ml-auto">
                      Boss final
                    </Badge>
                  )}
                </label>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card title="Logs et compte rendu">
        <div className="flex flex-col gap-4">
          <Field
            label="Lien des logs"
            htmlFor={`${uid}-logs`}
            hint="Warcraft Logs ou autre, en https://"
            error={showLogError ? logError : undefined}
          >
            <Input
              id={`${uid}-logs`}
              type="url"
              inputMode="url"
              placeholder="https://"
              value={logUrl}
              maxLength={500}
              onChange={(e) => setLogUrl(e.target.value)}
              onBlur={() => setShowLogError(true)}
              aria-invalid={showLogError && logError ? true : undefined}
            />
          </Field>
          <Field label="Compte rendu" htmlFor={`${uid}-report`} hint="Visible par toute la guilde : wipes, loot marquant, à retenir pour la prochaine.">
            <Textarea
              id={`${uid}-report`}
              rows={5}
              maxLength={5000}
              value={report}
              onChange={(e) => setReport(e.target.value)}
            />
          </Field>
        </div>
      </Card>

      <ErrorBox error={close.error} />
      <div className="flex flex-wrap items-center justify-end gap-3">
        {!done && (
          <p className="text-sm text-ink-muted">Le raid passera en « Terminé » et la présence comptera dans les stats.</p>
        )}
        <Button type="submit" variant="primary" loading={close.isPending}>
          {done ? 'Enregistrer le bilan' : 'Clôturer le raid'}
        </Button>
      </div>
    </form>
  )
}

function ReportView({ raid }: { raid: RaidDetail }) {
  const bosses = RAIDS[raid.instance]?.bosses ?? []
  const killed = new Set(raid.bossesKilled)
  const pointed = raid.signups.some((su) => su.attended != null)
  // Without attendance data, fall back to who planned to come.
  const present = pointed
    ? raid.signups.filter((su) => su.attended === true)
    : raid.signups.filter((su) => isPresentStatus(su.status))
  const killedCount = bosses.filter((b) => killed.has(b.key)).length

  if (raid.status !== 'done')
    return <p className="py-8 text-center text-sm text-ink-muted">Le bilan sera publié après le raid.</p>

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,20rem)]">
      <div className="flex flex-col gap-5">
        <Card
          title="Présents"
          subtitle={
            pointed
              ? pluralize(present.length, 'joueur', 'joueurs')
              : `${pluralize(present.length, 'inscrit', 'inscrits')} (présence non pointée)`
          }
        >
          {present.length === 0 ? (
            <p className="text-sm text-ink-muted">Personne n’a été pointé présent.</p>
          ) : (
            <ul className="grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 xl:grid-cols-3">
              {present.map((su) => (
                <li key={su.id} className="min-w-0">
                  <CharacterName character={su.character} spec={su.spec} className="max-w-full" />
                </li>
              ))}
            </ul>
          )}
        </Card>
        {raid.report && (
          <Card title="Compte rendu">
            <p className="text-sm leading-relaxed break-words whitespace-pre-line text-ink">{raid.report}</p>
          </Card>
        )}
      </div>
      <div className="flex flex-col gap-5">
        {bosses.length > 0 && (
          <Card title="Boss" subtitle={`${killedCount} / ${bosses.length} tués`}>
            <BossList bosses={bosses} killed={killed} />
          </Card>
        )}
        <Card title="Logs">
          {raid.logUrl ? (
            <a
              href={raid.logUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-sm break-all text-gold hover:underline"
            >
              Ouvrir les logs
              <ExternalIcon className="size-3.5" />
            </a>
          ) : (
            <p className="text-sm text-ink-faint">Pas de logs pour ce raid.</p>
          )}
        </Card>
      </div>
    </div>
  )
}

function BossList({ bosses, killed }: { bosses: BossInfo[]; killed: Set<string> }) {
  return (
    <ul className="flex flex-col gap-1 text-sm">
      {bosses.map((b) => {
        const down = killed.has(b.key)
        return (
          <li key={b.key} className={clsx('flex items-center gap-2', down ? 'text-ink' : 'text-ink-faint')}>
            <span
              aria-hidden="true"
              className={clsx('size-2 shrink-0 rotate-45', down ? 'bg-gold' : 'border border-line-strong')}
            />
            <span className="min-w-0">{b.nameFr}</span>
            <span className="sr-only">{down ? ' : tué' : ' : pas tué'}</span>
            {b.final && <span className="ml-auto text-xs text-ink-faint">final</span>}
          </li>
        )
      })}
    </ul>
  )
}
