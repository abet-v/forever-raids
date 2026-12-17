// Récap tab of a raid: the recap an officer published after the analysis of the logs
// (src/shared/recap.ts, docs/recap-api.md), set in the raid's report: bosses killed, who came,
// logs, the officers' words. It replaced the "Bilan" tab: officers close the raid and edit its
// report from here.

import { useMemo, useState } from 'react'
import { api, useApiMutation, useCharacters, useIsOfficer, useRaidRecap, invalidateRaid, qk } from '../../api.ts'
import { Button, Card, ConfirmButton, ErrorBox, Kbd, clsx, useToast } from '../../components/ui.tsx'
import { CharacterName } from '../../components/wow.tsx'
import { formatRelative, pluralize } from '../../lib/format.ts'
import { RAIDS, type BossInfo } from '../../../shared/game/raids.ts'
import { recapHeadingIds, recapSectionIds, type RaidRecap, type RecapSection } from '../../../shared/recap.ts'
import type { RaidDetail } from '../../../shared/types.ts'
import { ExternalIcon } from '../raid/icons.tsx'
import { BossList, ReportForm } from '../raid/ReportTab.tsx'
import { isPresentStatus } from '../raid/roster.ts'
import { Figures, PartHeading, RecapBlockView } from './blocks.tsx'
import { TitleLevel } from './charts.tsx'
import { blockEdges, blockSpans, playerIndex, type PlayerLookup } from './format.ts'
import { RichText, renderInline } from './RichText.tsx'

export function RecapTab({ raid }: { raid: RaidDetail }) {
  const officer = useIsOfficer()
  const done = raid.status === 'done'
  // Until the raid is closed, the officers' job here is to close it.
  const [editing, setEditing] = useState(officer && !done)
  if (officer && editing)
    return (
      <div className="flex flex-col gap-4">
        {raid.recapAt && (
          <p className="text-sm text-ink-muted">
            Un récap est publié pour ce raid.{' '}
            <button type="button" className="rounded text-gold hover:underline" onClick={() => setEditing(false)}>
              Le voir
            </button>
          </p>
        )}
        <ReportForm raid={raid} onSaved={done ? () => setEditing(false) : undefined} onCancel={done ? () => setEditing(false) : undefined} />
      </div>
    )
  return <RecapView raid={raid} officer={officer} onEdit={() => setEditing(true)} />
}

function RecapView({ raid, officer, onEdit }: { raid: RaidDetail; officer: boolean; onEdit: () => void }) {
  const recap = useRaidRecap(raid.id)
  const roster = useCharacters()
  const info = RAIDS[raid.instance]
  const bosses = info?.bosses ?? []
  const killed = useMemo(() => new Set(raid.bossesKilled), [raid.bossesKilled])
  const players = useMemo(
    () => playerIndex(raid.signups.map((s) => s.character), roster.data ?? []),
    [raid.signups, roster.data],
  )
  const pointed = raid.signups.some((su) => su.attended != null)
  const present = pointed ? raid.signups.filter((su) => su.attended === true) : raid.signups.filter((su) => isPresentStatus(su.status))
  const doc = recap.data ?? null
  const ids = doc ? recapSectionIds(doc.sections) : []

  const main = recap.isPending ? (
    <LeadSkeleton />
  ) : recap.isError && !doc ? (
    <div className="flex flex-col items-start gap-3">
      <ErrorBox error={recap.error} />
      <Button size="sm" onClick={() => void recap.refetch()}>
        Réessayer
      </Button>
    </div>
  ) : doc ? (
    <>
      <Lead recap={doc} logUrl={raid.logUrl} bosses={bosses} killed={killed} gate={info?.gate?.beforeBoss} players={players} />
      {doc.sections.map((section, i) => (
        <SectionView key={ids[i]} id={ids[i]!} section={section} bosses={bosses} killed={killed} players={players} />
      ))}
    </>
  ) : (
    <NoRecap raid={raid} bosses={bosses} killed={killed} gate={info?.gate?.beforeBoss} officer={officer} />
  )

  // The rail keeps what helps while reading: the contents, the bosses, the officers' tools.
  // It stays in view on a wide screen, so who came goes at the end of the page instead.
  const rail = [
    doc && doc.sections.length > 1 ? (
      <Contents key="contents" sections={doc.sections} ids={ids} killed={killed} takeaways={(doc.takeaways?.length ?? 0) > 0} />
    ) : null,
    doc && bosses.length > 0 ? (
      <Card key="bosses" title="Boss" subtitle={`${bosses.filter((b) => killed.has(b.key)).length} / ${bosses.length} tués`}>
        <BossList bosses={bosses} killed={killed} />
      </Card>
    ) : null,
    officer ? <OfficerCard key="officer" raid={raid} recap={doc} onEdit={onEdit} /> : null,
  ].filter((node) => node != null)

  return (
    <div className={clsx('grid grid-cols-1 gap-5', rail.length > 0 && 'lg:grid-cols-[minmax(0,1fr)_17rem]')}>
      <div className="flex min-w-0 flex-col gap-5">
        {main}
        <Evening raid={raid} present={present} pointed={pointed} logUrl={doc ? null : raid.logUrl} />
      </div>
      {rail.length > 0 && (
        <aside className="scrollbar-thin flex min-w-0 flex-col gap-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:self-start lg:overflow-y-auto">
          {rail}
        </aside>
      )}
    </div>
  )
}

/** The officers' words, who came, and the logs when no recap links them. */
function Evening({
  raid,
  present,
  pointed,
  logUrl,
}: {
  raid: RaidDetail
  present: RaidDetail['signups']
  pointed: boolean
  logUrl: string | null
}) {
  const who = pointed ? pluralize(present.length, 'présent', 'présents') : 'Présence non pointée : les inscrits'
  const logs = logUrl ? (
    <a href={logUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded text-sm text-gold hover:underline">
      Logs
      <ExternalIcon className="size-3.5" />
    </a>
  ) : undefined
  const list =
    present.length === 0 ? (
      <p className="text-sm text-ink-muted">Personne n’a été pointé présent.</p>
    ) : (
      <ul className="grid grid-cols-2 gap-x-4 gap-y-1.5 sm:grid-cols-3 xl:grid-cols-4">
        {present.map((su) => (
          <li key={su.id} className="min-w-0">
            <CharacterName character={su.character} spec={su.spec} className="max-w-full" />
          </li>
        ))}
      </ul>
    )
  if (!raid.report)
    return (
      <Card title="Présents" subtitle={pointed ? pluralize(present.length, 'joueur', 'joueurs') : who} actions={logs}>
        {list}
      </Card>
    )
  return (
    <Card title="Compte rendu" subtitle="Le mot des officiers" actions={logs}>
      <p className="max-w-[62ch] text-sm leading-relaxed text-pretty break-words whitespace-pre-line text-ink">{raid.report}</p>
      <div className="mt-5 border-t border-line pt-4">
        <h3 className="mb-2.5 text-xs font-medium text-ink-muted">{who}</h3>
        {list}
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Lead: headline, summary, figures, bosses, what to change

const TAKEAWAYS_ID = 'recap-prochaine-fois'

function Lead({
  recap,
  logUrl,
  bosses,
  killed,
  gate,
  players,
}: {
  recap: RaidRecap
  logUrl: string | null
  bosses: BossInfo[]
  killed: Set<string>
  gate: string | undefined
  players: PlayerLookup
}) {
  const edited = recap.updatedAt !== recap.createdAt
  const link = 'inline-flex items-center gap-1 rounded text-gold hover:underline'
  return (
    <section aria-labelledby="recap-title" className="rounded-card border border-line bg-surface/90 shadow-lg shadow-black/20">
      <div className="flex flex-col gap-4 p-4 sm:gap-5 sm:p-6">
        {/* What the first screen holds, on a phone too: headline, summary, figures. */}
        <div className="flex flex-col gap-4 sm:gap-5">
          <div className="flex flex-col gap-2">
            <h2 id="recap-title" className="font-display text-xl font-semibold tracking-wide text-balance text-gold-strong sm:text-2xl">
              {recap.title}
            </h2>
            {/* Byline: when, and where the numbers come from. */}
            <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-faint">
              <span>
                {edited ? 'Mis à jour' : 'Publié'} {formatRelative(recap.updatedAt)}
              </span>
              {recap.source && (
                <a href={recap.source.url} target="_blank" rel="noreferrer" className={link}>
                  {recap.source.label ?? 'Source'}
                  <ExternalIcon className="size-3" />
                </a>
              )}
              {logUrl && logUrl !== recap.source?.url && (
                <a href={logUrl} target="_blank" rel="noreferrer" className={link}>
                  Logs du raid
                  <ExternalIcon className="size-3" />
                </a>
              )}
            </p>
            {recap.summary && <RichText text={recap.summary} players={players} className="mt-1 text-[0.95rem] text-ink" />}
          </div>
          {recap.stats && recap.stats.length > 0 && <Figures items={recap.stats} />}
        </div>
        {bosses.length > 0 && <BossStrip bosses={bosses} killed={killed} gate={gate} />}
        {recap.takeaways && recap.takeaways.length > 0 && (
          // What to change next time, in the lead: nobody has to dig for it.
          <div id={TAKEAWAYS_ID} className="scroll-mt-24 border-t border-line pt-4">
            <h3 className="mb-2 font-display text-sm font-semibold tracking-wide text-gold">Pour la prochaine fois</h3>
            <ul className="flex max-w-[62ch] flex-col gap-1.5 text-[0.95rem] leading-relaxed text-ink">
              {recap.takeaways.map((t, i) => (
                <li key={i} className="flex gap-2.5">
                  <span aria-hidden="true" className="mt-[0.6rem] size-1.5 shrink-0 rotate-45 bg-gold/80" />
                  <span className="min-w-0 text-pretty">{renderInline(t, players)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  )
}

/** One diamond per boss, filled when killed; a gap where the way splits (gate, wing). */
function BossStrip({ bosses, killed, gate }: { bosses: BossInfo[]; killed: Set<string>; gate: string | undefined }) {
  const count = bosses.filter((b) => killed.has(b.key)).length
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
      <ol className="flex flex-wrap items-center gap-1.5" aria-label={`Boss tués : ${count} sur ${bosses.length}`}>
        {bosses.map((b, i) => {
          const down = killed.has(b.key)
          const split = i > 0 && (b.key === gate || b.wing !== bosses[i - 1]!.wing)
          return (
            <li key={b.key} title={`${b.nameFr} : ${down ? 'tué' : 'pas tué'}`} className={clsx('flex', split && 'ml-2')}>
              <span
                aria-hidden="true"
                className={clsx('size-3 rotate-45 rounded-[2px]', down ? 'bg-gold' : 'border border-line-strong bg-surface-2')}
              />
              <span className="sr-only">
                {b.nameFr} : {down ? 'tué' : 'pas tué'}
              </span>
            </li>
          )
        })}
      </ol>
      <span className="text-sm text-ink-muted">
        <span className="font-semibold text-ink tabular">
          {count}/{bosses.length}
        </span>{' '}
        boss
      </span>
    </div>
  )
}

function LeadSkeleton() {
  return (
    <div className="rounded-card border border-line bg-surface/90 p-4 sm:p-6" role="status" aria-label="Chargement du récap">
      <div className="flex animate-pulse flex-col gap-4">
        <div className="h-6 w-2/3 rounded bg-surface-3" />
        <div className="h-4 w-full rounded bg-surface-2" />
        <div className="h-4 w-5/6 rounded bg-surface-2" />
        <div className="mt-2 flex gap-8">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-10 w-20 rounded bg-surface-2" />
          ))}
        </div>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Sections

function SectionView({
  id,
  section,
  bosses,
  killed,
  players,
}: {
  id: string
  section: RecapSection
  bosses: BossInfo[]
  killed: Set<string>
  players: PlayerLookup
}) {
  const boss = section.boss ? bosses.find((b) => b.key === section.boss) : undefined
  const spans = blockSpans(section.blocks)
  const edges = blockEdges(section.blocks)
  const partIds = recapHeadingIds(id, section.blocks)
  const firstPart = section.blocks.findIndex((b) => b.type === 'heading')
  return (
    <section
      id={id}
      aria-labelledby={`${id}-h`}
      className="scroll-mt-24 rounded-card border border-line bg-surface/90 shadow-lg shadow-black/20"
    >
      <header className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 border-b border-line px-4 py-3 sm:px-5">
        <div className="min-w-0">
          <h2 id={`${id}-h`} className="font-display text-base font-semibold tracking-wide text-balance text-gold">
            {section.title}
          </h2>
          {section.subtitle && <p className="mt-0.5 text-sm text-pretty text-ink-muted">{section.subtitle}</p>}
        </div>
        {boss && <BossOutcome down={killed.has(boss.key)} />}
      </header>
      <div className="grid grid-cols-1 gap-x-8 gap-y-7 p-4 sm:p-5 lg:grid-cols-2">
        {section.blocks.map((block, i) => (
          <div key={i} className={clsx('min-w-0', spans[i] === 'full' && 'lg:col-span-2')}>
            {/* Under a part's heading (h3), the figures' titles are h4. */}
            <TitleLevel.Provider value={firstPart >= 0 && i > firstPart ? 4 : 3}>
              {block.type === 'heading' ? (
                <PartHeading block={block} id={partIds[i] ?? undefined} first={edges[i]!.first} />
              ) : (
                <RecapBlockView block={block} players={players} edges={edges[i]} />
              )}
            </TitleLevel.Provider>
          </div>
        ))}
      </div>
    </section>
  )
}

function BossOutcome({ down }: { down: boolean }) {
  return down ? (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-gold/40 bg-gold/15 px-2 py-0.5 text-xs font-medium text-gold-strong">
      <span aria-hidden="true" className="size-2 rotate-45 rounded-[1px] bg-gold" />
      Tué
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-md border border-line-strong bg-surface-3 px-2 py-0.5 text-xs font-medium text-ink-muted">
      <span aria-hidden="true" className="size-2 rotate-45 rounded-[1px] border border-line-strong" />
      Pas tué
    </span>
  )
}

// ---------------------------------------------------------------------------
// Rail

function Contents({
  sections,
  ids,
  killed,
  takeaways,
}: {
  sections: RecapSection[]
  ids: string[]
  killed: Set<string>
  takeaways: boolean
}) {
  const item = 'flex items-start gap-2 rounded-md px-2 py-1 leading-snug transition-colors hover:bg-surface-2 hover:text-ink'
  const mark = 'mt-[0.45rem] size-1.5 shrink-0 rotate-45'
  return (
    <nav aria-label="Sommaire du récap" className="hidden rounded-card border border-line bg-surface/90 px-4 py-3 lg:block">
      <p className="mb-2 font-display text-sm font-semibold tracking-wide text-gold">Sommaire</p>
      <ol className="flex flex-col gap-0.5 text-sm">
        {takeaways && (
          <li>
            <a href={`#${TAKEAWAYS_ID}`} className={clsx(item, 'text-ink')}>
              <span aria-hidden="true" className={clsx(mark, 'bg-gold')} />
              <span className="min-w-0 break-words">Pour la prochaine fois</span>
            </a>
          </li>
        )}
        {sections.map((s, i) => {
          const partIds = recapHeadingIds(ids[i]!, s.blocks)
          const parts = s.blocks.flatMap((b, k) => (b.type === 'heading' ? [{ id: partIds[k]!, text: b.text }] : []))
          return (
            <li key={ids[i]}>
              <a href={`#${ids[i]}`} className={clsx(item, 'text-ink-muted')}>
                <span
                  aria-hidden="true"
                  className={clsx(mark, s.boss ? (killed.has(s.boss) ? 'bg-gold' : 'border border-line-strong') : 'bg-ink-faint/60')}
                />
                <span className="min-w-0 break-words">{s.title}</span>
              </a>
              {parts.length > 0 && (
                <ol className="mb-1 ml-[0.95rem] flex flex-col border-l border-line pl-1.5">
                  {parts.map((p) => (
                    <li key={p.id}>
                      <a
                        href={`#${p.id}`}
                        className="block rounded-md px-2 py-0.5 text-xs leading-snug break-words text-ink-faint transition-colors hover:bg-surface-2 hover:text-ink"
                      >
                        {p.text}
                      </a>
                    </li>
                  ))}
                </ol>
              )}
            </li>
          )
        })}
      </ol>
    </nav>
  )
}

function OfficerCard({ raid, recap, onEdit }: { raid: RaidDetail; recap: RaidRecap | null; onEdit: () => void }) {
  const toast = useToast()
  const remove = useApiMutation(() => api.deleteRecap(raid.id), {
    invalidate: (_res, _args, qc) => {
      void qc.invalidateQueries({ queryKey: qk.raidRecap(raid.id) })
      invalidateRaid(qc, raid.id)
    },
  })
  return (
    <Card title="Officier">
      <div className="flex flex-col items-start gap-3">
        <Button size="sm" onClick={onEdit}>
          Modifier le bilan
        </Button>
        {recap && (
          <ConfirmButton
            question="Supprimer le récap ?"
            confirmLabel="Supprimer"
            loading={remove.isPending}
            onConfirm={() => remove.mutate(undefined, { onSuccess: () => toast.ok('Récap supprimé'), onError: (e) => toast.error(e) })}
          >
            Supprimer le récap
          </ConfirmButton>
        )}
        <p className="text-xs leading-relaxed text-ink-faint">
          {recap ? 'Pour le remplacer, publie-le à nouveau :' : 'Un récap se publie par l’API :'}{' '}
          <Kbd>npm run recap -- push {raid.id} recap.json</Kbd>
        </p>
      </div>
    </Card>
  )
}

// ---------------------------------------------------------------------------
// Without a recap: the report as it stands

function NoRecap({
  raid,
  bosses,
  killed,
  gate,
  officer,
}: {
  raid: RaidDetail
  bosses: BossInfo[]
  killed: Set<string>
  gate: string | undefined
  officer: boolean
}) {
  const count = bosses.filter((b) => killed.has(b.key)).length
  return (
    <>
      {bosses.length > 0 && (
        <Card title="Boss tués" subtitle={`${count} sur ${bosses.length}`}>
          <div className="flex flex-col gap-4">
            <BossStrip bosses={bosses} killed={killed} gate={gate} />
            <BossList bosses={bosses} killed={killed} columns />
          </div>
        </Card>
      )}
      {officer && raid.status === 'done' && (
        <p className="text-sm text-ink-muted">
          Pas encore de récap détaillé. Une fois les logs analysés, publie-le avec{' '}
          <Kbd>npm run recap -- push {raid.id} recap.json</Kbd> (voir <span className="text-ink">docs/recap-api.md</span>).
        </p>
      )}
      {!officer && bosses.length === 0 && !raid.report && (
        <p className="py-6 text-center text-sm text-ink-muted">Rien de plus à raconter sur cette sortie.</p>
      )}
    </>
  )
}

