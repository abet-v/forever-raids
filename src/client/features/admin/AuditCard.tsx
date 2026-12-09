// Journal: who changed what, most recent first, with links to the raids and characters.

import { Fragment, useMemo, useState, type ReactNode } from 'react'
import { Link } from 'wouter'
import type { AuditEntry, CharacterListItem, RaidSummary } from '../../../shared/types.ts'
import { useCharacters, useRaids } from '../../api.ts'
import { Button, Card, EmptyState, ErrorBox, Loading } from '../../components/ui.tsx'
import { CharacterName } from '../../components/wow.tsx'
import { formatDateTime, formatRelative } from '../../lib/format.ts'
import { RefreshFailed } from '../character/bits.tsx'
import {
  GONE_TEXT,
  actorIsCharacter,
  actorLabel,
  auditDetail,
  auditFallbackName,
  auditSentence,
  parseActor,
  type AuditTarget,
} from './audit.ts'
import { useAudit } from './hooks.ts'

const PAGE = 30

function Gone({ children }: { children: ReactNode }) {
  return <span className="text-ink-faint italic">{children}</span>
}

function AuditRow({
  entry,
  character,
  raid,
  discordNames,
}: {
  entry: AuditEntry
  character: CharacterListItem | undefined
  raid: RaidSummary | undefined
  discordNames: Map<string, string>
}) {
  const actor = parseActor(entry.actor)
  const who = actorLabel(actor, actor.discordId ? discordNames.get(actor.discordId) : null)
  const self = actorIsCharacter(actor, character)
  const detail = auditDetail(entry)
  const fallback = auditFallbackName(entry)
  // Gone, with the name the entry kept, else a stand-in.
  const gone = (kind: keyof typeof GONE_TEXT): AuditTarget => ({ name: fallback ?? GONE_TEXT[kind], unnamed: fallback == null })
  const characterTarget = entry.characterId == null ? null : character ? { name: character.name, unnamed: false } : gone('character')
  const raidTarget = entry.raidId == null ? null : raid ? { name: raid.title, unnamed: false } : gone('raid')
  const sentence = auditSentence(entry.action, actor.kind, self, characterTarget, raidTarget)

  const characterNode = character ? (
    <CharacterName character={character} showIcon={false} className="align-baseline" />
  ) : (
    <Gone>{characterTarget?.name}</Gone>
  )
  const raidNode = raid ? (
    <Link href={`/raids/${raid.id}`} className="font-medium text-ink underline-offset-4 hover:text-gold-strong hover:underline">
      {raid.title}
    </Link>
  ) : (
    <Gone>{raidTarget?.name}</Gone>
  )

  return (
    <li className="grid grid-cols-[minmax(0,1fr)] gap-x-4 gap-y-0.5 py-2.5 text-sm sm:grid-cols-[7.5rem_minmax(0,1fr)]">
      <time dateTime={entry.at} title={formatDateTime(entry.at)} className="tabular text-xs text-ink-faint sm:pt-0.5">
        {formatRelative(entry.at)}
      </time>
      <p className="min-w-0 leading-relaxed text-ink-muted">
        <span className="font-medium text-ink">{who}</span>{' '}
        {sentence.map((part, i) =>
          'text' in part ? part.text : <Fragment key={i}>{part.target === 'character' ? characterNode : raidNode}</Fragment>,
        )}
        {detail && <span className="text-ink-faint"> · {detail}</span>}
      </p>
    </li>
  )
}

export function AuditCard() {
  const audit = useAudit()
  const raids = useRaids('all')
  const characters = useCharacters({ archived: true })
  const [shown, setShown] = useState(PAGE)

  const characterById = useMemo(() => new Map((characters.data ?? []).map((c) => [c.id, c])), [characters.data])
  const raidById = useMemo(() => new Map((raids.data ?? []).map((r) => [r.id, r])), [raids.data])
  const discordNames = useMemo(() => {
    const map = new Map<string, string>()
    for (const c of characters.data ?? []) if (c.discordUserId && !map.has(c.discordUserId)) map.set(c.discordUserId, c.discordName ?? c.name)
    return map
  }, [characters.data])

  const entries = audit.data ?? []

  return (
    <Card
      title="Journal"
      subtitle="Les dernières actions sur le site et le bot."
      actions={
        <Button size="sm" variant="ghost" onClick={() => void audit.refetch()} loading={audit.isFetching && !audit.isPending}>
          Actualiser
        </Button>
      }
    >
      {audit.data && (
        <RefreshFailed error={audit.error} onRetry={() => void audit.refetch()} retrying={audit.isFetching} className="mb-3" />
      )}
      {audit.isPending ? (
        <Loading label="Chargement du journal…" />
      ) : !audit.data ? (
        <ErrorBox error={audit.error ?? new Error('Journal indisponible')} />
      ) : entries.length === 0 ? (
        <EmptyState title="Rien pour l’instant">Les inscriptions, raids et modifs de persos apparaîtront ici.</EmptyState>
      ) : (
        <>
          <ol className="-my-2.5 divide-y divide-line">
            {entries.slice(0, shown).map((e) => (
              <AuditRow
                key={e.id}
                entry={e}
                character={e.characterId != null ? characterById.get(e.characterId) : undefined}
                raid={e.raidId != null ? raidById.get(e.raidId) : undefined}
                discordNames={discordNames}
              />
            ))}
          </ol>
          {entries.length > shown && (
            <div className="mt-4 flex justify-center border-t border-line pt-4">
              <Button size="sm" onClick={() => setShown((n) => n + PAGE)}>
                Voir plus ({entries.length - shown} autres)
              </Button>
            </div>
          )}
        </>
      )}
      {(raids.error || characters.error) && (
        <p className="mt-3 text-xs text-warn">Certains noms de raids ou de persos n’ont pas pu être chargés.</p>
      )}
    </Card>
  )
}
