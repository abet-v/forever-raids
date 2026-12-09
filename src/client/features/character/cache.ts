// Cache updates after a character change, so the panel shows the result at once instead of
// waiting for the refetch.

import type { QueryClient } from '@tanstack/react-query'
import type { Character, CharacterDetail } from '../../../shared/types.ts'
import { invalidateCharacter, qk } from '../../api.ts'

/** Merges the character returned by a PATCH into its cached detail, then refetches. */
export function applyCharacterUpdate(qc: QueryClient, updated: Character): void {
  qc.setQueryData<CharacterDetail>(qk.character(updated.id), (old) => (old ? { ...old, ...updated } : old))
  invalidateCharacter(qc, updated.id)
}

/** Stores the detail returned by a gear import or refresh, then refreshes the roster. */
export function applyCharacterDetail(qc: QueryClient, detail: CharacterDetail): void {
  qc.setQueryData(qk.character(detail.id), detail)
  void qc.invalidateQueries({ queryKey: qk.charactersAll })
}
