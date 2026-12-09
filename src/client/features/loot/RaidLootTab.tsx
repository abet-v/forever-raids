// "Butin" tab of a raid: who won what, by boss, and the evening's soft reserves. Officers
// import the add-on's code (/butin export), add what it missed and correct it.

import { useState } from 'react'
import { Link } from 'wouter'
import { useIsOfficer, useRaidLoot } from '../../api.ts'
import type { LootAward, LootImportInfo } from '../../../shared/loot.ts'
import type { RaidDetail } from '../../../shared/types.ts'
import { Badge, Button, Card, ConfirmButton, EmptyState, ErrorBox, Loading, clsx, useToast } from '../../components/ui.tsx'
import { formatDateTime, formatDay, formatTime, pluralize } from '../../lib/format.ts'
import { ADDON_NAME } from '../addon/addon.ts'
import { RefreshError } from '../raid/RaidBits.tsx'
import { AwardModal } from './AwardModal.tsx'
import { ImportLootModal } from './ImportLootModal.tsx'
import { KindBadge, LootItem, NotTraded, RollText, Winner } from './LootBits.tsx'
import { useLootDelete, useLootImportDelete } from './mutations.ts'
import { groupByBoss, reservesByItem, type ReservedItem } from './stats.ts'

export function RaidLootTab({ raid }: { raid: RaidDetail }) {
  const officer = useIsOfficer()
  const loot = useRaidLoot(raid.id)
  const [importOpen, setImportOpen] = useState(false)
  // null: closed; 'new': adding; an award: correcting it.
  const [editing, setEditing] = useState<LootAward | 'new' | null>(null)

  if (!loot.data) return loot.isError ? <ErrorBox error={loot.error} /> : <Loading label="Chargement du butin…" />
  const { awards, reserves, imports } = loot.data
  const groups = groupByBoss(awards, raid.instance)
  const reserved = reservesByItem(reserves)

  return (
    <div className="flex flex-col gap-5">
      {loot.isError && <RefreshError error={loot.error} onRetry={() => void loot.refetch()} />}
      {officer && (
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="max-w-xl text-sm text-ink-muted">
            Importe le code de <code className="text-ink">/butin export</code> après le raid, puis corrige ou complète à la main.
            Le maître du butin a besoin de{' '}
            <Link href="/addon" className="font-medium text-gold underline underline-offset-4 hover:text-gold-strong">
              l’add-on {ADDON_NAME}
            </Link>
            .
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="primary" size="sm" onClick={() => setImportOpen(true)}>
              Importer depuis l’add-on
            </Button>
            <Button size="sm" onClick={() => setEditing('new')}>
              Ajouter un objet
            </Button>
          </div>
        </div>
      )}

      {awards.length === 0 && reserves.length === 0 ? (
        <EmptyState title="Pas encore de butin pour ce raid">
          En fin de soirée, le maître du butin tape <code className="text-ink">/butin export</code> en jeu et un officier colle le
          code ici : chaque objet, son gagnant et les réservations apparaîtront dans cet onglet.
        </EmptyState>
      ) : (
        <>
          {awards.length > 0 && (
            <Card
              title="Objets attribués"
              subtitle={pluralize(awards.length, 'objet', 'objets')}
              bodyClassName="flex flex-col gap-5 p-0 sm:p-0"
            >
              {groups.map((g) => (
                <section key={g.key} aria-label={g.title} className="first:pt-1">
                  <h3 className="flex items-baseline justify-between gap-3 border-b border-line px-4 pt-3 pb-1.5 text-sm font-semibold text-ink sm:px-5">
                    {g.title}
                    <span className="text-xs font-normal text-ink-faint">{pluralize(g.awards.length, 'objet', 'objets')}</span>
                  </h3>
                  <ul className="flex flex-col divide-y divide-line">
                    {g.awards.map((a) => (
                      <AwardRow key={a.id} award={a} officer={officer} onEdit={() => setEditing(a)} />
                    ))}
                  </ul>
                </section>
              ))}
            </Card>
          )}
          {reserved.length > 0 && <ReservesCard items={reserved} />}
        </>
      )}

      {officer && imports.length > 0 && <ImportsCard raidId={raid.id} imports={imports} />}

      {officer && <ImportLootModal raid={raid} open={importOpen} onClose={() => setImportOpen(false)} />}
      {officer && editing && (
        <AwardModal
          key={editing === 'new' ? 'new' : editing.id}
          raid={raid}
          award={editing === 'new' ? null : editing}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}

function AwardRow({ award, officer, onEdit }: { award: LootAward; officer: boolean; onEdit: () => void }) {
  const remove = useLootDelete()
  const toast = useToast()
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-1.5 px-4 py-2.5 sm:px-5">
      <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
        <LootItem item={award} />
        <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 pl-9 text-sm">
          <Winner award={award} />
          <RollText roll={award.roll} />
          {!award.traded && <NotTraded />}
          {award.note && <span className="text-xs text-ink-faint italic">{award.note}</span>}
          {officer && award.edited && (
            <span className="text-xs text-ink-faint" title="Corrigé par un officier : un nouvel import garde la correction.">
              corrigé
            </span>
          )}
          {officer && award.source === 'manual' && <span className="text-xs text-ink-faint">ajouté à la main</span>}
        </span>
      </div>
      <KindBadge kind={award.kind} />
      {officer && (
        <span className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={onEdit}>
            Corriger
          </Button>
          <ConfirmButton
            variant="ghost"
            question="Retirer ?"
            confirmLabel="Oui"
            cancelLabel="Non"
            loading={remove.isPending}
            onConfirm={() =>
              remove.mutate(award.id, {
                onSuccess: () => toast.ok('Objet retiré du butin'),
                onError: (e) => toast.error(e),
              })
            }
          >
            Retirer
          </ConfirmButton>
        </span>
      )}
    </li>
  )
}

function ReservesCard({ items }: { items: ReservedItem[] }) {
  const total = items.reduce((n, i) => n + i.reserves.length, 0)
  const won = items.filter((i) => i.won).length
  return (
    <Card
      title="Réservations (SR)"
      subtitle={`${pluralize(total, 'réservation', 'réservations')} · ${pluralize(won, 'objet obtenu', 'objets obtenus')} sur ${items.length}`}
      bodyClassName="p-0 sm:p-0"
    >
      <ul className="flex flex-col divide-y divide-line">
        {items.map((item) => (
          <li key={item.itemId} className="flex flex-col gap-1.5 px-4 py-2.5 sm:px-5">
            <LootItem item={item} size="sm" />
            <ul className="flex flex-wrap gap-x-4 gap-y-1 pl-7 text-sm">
              {item.reserves.map((r) => (
                <li key={`${r.sessionId}:${r.playerName}`} className="flex items-center gap-1.5">
                  <Winner award={r} />
                  {r.plus > 0 && (
                    <span className="tabular text-xs text-ink-faint" title="Bonus de réservation (+1 par soirée sans l’objet)">
                      +{r.plus}
                    </span>
                  )}
                  {r.won ? (
                    <Badge tone="ok">obtenu</Badge>
                  ) : (
                    <span className={clsx('text-xs', item.won ? 'text-ink-faint' : 'text-ink-muted')}>pas obtenu</span>
                  )}
                  {r.note && <span className="text-xs text-ink-faint italic">{r.note}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
    </Card>
  )
}

function ImportsCard({ raidId, imports }: { raidId: number; imports: LootImportInfo[] }) {
  const remove = useLootImportDelete(raidId)
  const toast = useToast()
  return (
    <Card title="Imports de l’add-on" bodyClassName="p-0 sm:p-0">
      <ul className="flex flex-col divide-y divide-line">
        {imports.map((imp) => (
          <li key={imp.sessionId} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 py-2.5 text-sm sm:px-5">
            <div className="min-w-0">
              <p className="text-ink">
                Soirée du {formatDay(imp.startedAt)}, {formatTime(imp.startedAt)}
                {imp.endedAt && ` – ${formatTime(imp.endedAt)}`}
                {imp.zoneName && ` · ${imp.zoneName}`}
              </p>
              <p className="text-xs text-ink-faint">
                {pluralize(imp.awards, 'objet', 'objets')} · {pluralize(imp.reserves, 'réservation', 'réservations')}
                {imp.exportedBy && ` · exporté par ${imp.exportedBy}`} · importé le {formatDateTime(imp.importedAt)}
                {imp.addon && ` · add-on ${imp.addon}`}
              </p>
            </div>
            <ConfirmButton
              question="Retirer ses objets et réservations ?"
              confirmLabel="Retirer"
              loading={remove.isPending}
              onConfirm={() =>
                remove.mutate(imp.sessionId, {
                  onSuccess: () => toast.ok('Import retiré'),
                  onError: (e) => toast.error(e),
                })
              }
            >
              Retirer l’import
            </ConfirmButton>
          </li>
        ))}
      </ul>
    </Card>
  )
}
