// Archived characters: bring them back or delete them for good.

import { useMemo } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { CharacterListItem } from '../../../shared/types.ts'
import { api, qk, useCharacters } from '../../api.ts'
import { Button, Card, ConfirmButton, EmptyState, ErrorBox, Loading, useToast } from '../../components/ui.tsx'
import { CharacterName, ClassIcon, specLabel } from '../../components/wow.tsx'
import { pluralize } from '../../lib/format.ts'
import { RefreshFailed } from '../character/bits.tsx'
import { applyCharacterUpdate } from '../character/cache.ts'
import { updatedAgo } from '../character/gear.ts'
import { AUDIT_KEY } from './hooks.ts'

function ArchivedRow({ character }: { character: CharacterListItem }) {
  const qc = useQueryClient()
  const toast = useToast()
  const restore = useMutation({
    mutationFn: () => api.updateCharacter(character.id, { archived: false }),
    onSuccess: (updated) => {
      applyCharacterUpdate(qc, updated)
      void qc.invalidateQueries({ queryKey: AUDIT_KEY })
      toast.ok(`${character.name} est de retour dans le roster`)
    },
    onError: (err) => toast.error(err),
  })
  const remove = useMutation({
    mutationFn: () => api.deleteCharacter(character.id),
    onSuccess: () => {
      qc.removeQueries({ queryKey: qk.character(character.id) })
      void qc.invalidateQueries({ queryKey: qk.charactersAll })
      // Its sign-ups go with it.
      void qc.invalidateQueries({ queryKey: ['raid'] })
      void qc.invalidateQueries({ queryKey: AUDIT_KEY })
      toast.ok(`${character.name} est supprimé pour de bon`)
    },
    onError: (err) => toast.error(err),
  })
  const busy = restore.isPending || remove.isPending

  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 py-2.5">
      <ClassIcon cls={character.class} size="md" />
      <div className="min-w-0 flex-1">
        <CharacterName character={character} showIcon={false} showSurname />
        <p className="text-xs text-ink-faint">
          {specLabel(character.spec)} · {pluralize(character.attendance.attended, 'raid fait', 'raids faits')} · modifié{' '}
          {updatedAgo(character.updatedAt)}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={() => restore.mutate()} loading={restore.isPending} disabled={busy}>
          Restaurer
        </Button>
        <ConfirmButton question="Tout effacer, inscriptions comprises ?" confirmLabel="Supprimer" loading={remove.isPending} onConfirm={() => remove.mutate()}>
          Supprimer définitivement
        </ConfirmButton>
      </div>
    </li>
  )
}

export function ArchivedCard() {
  const characters = useCharacters({ archived: true })
  const archived = useMemo(() => (characters.data ?? []).filter((c) => c.archived), [characters.data])
  return (
    <Card
      title="Personnages archivés"
      subtitle="Absents du roster, ils ne peuvent plus s’inscrire mais gardent leur historique. Les supprimer efface aussi leurs inscriptions."
    >
      {characters.data && (
        <RefreshFailed
          error={characters.error}
          onRetry={() => void characters.refetch()}
          retrying={characters.isFetching}
          className="mb-3"
        />
      )}
      {characters.isPending ? (
        <Loading />
      ) : !characters.data ? (
        <div className="flex flex-col items-start gap-3">
          <ErrorBox error={characters.error ?? new Error('Liste indisponible')} />
          <Button size="sm" onClick={() => void characters.refetch()} loading={characters.isFetching}>
            Réessayer
          </Button>
        </div>
      ) : archived.length === 0 ? (
        <EmptyState title="Aucun perso archivé">Archive un perso depuis sa fiche, onglet Infos, quand il quitte la guilde.</EmptyState>
      ) : (
        <ul className="-my-2.5 divide-y divide-line">
          {archived.map((c) => (
            <ArchivedRow key={c.id} character={c} />
          ))}
        </ul>
      )}
    </Card>
  )
}
