// Loot mutations of the raid page. Each one refreshes every loot read (raid tab, character
// pages, /butin); an import also touches the raid (attendance, bosses) and attendance rates.

import {
  api,
  invalidateLoot,
  invalidateRaid,
  useApiMutation,
  type LootAddInput,
  type LootImportInput,
  type LootPatchInput,
} from '../../api.ts'
import { invalidateRaidPeople } from '../raid/mutations.ts'

export function useLootImport(raidId: number) {
  return useApiMutation((input: LootImportInput) => api.importLoot(raidId, input), {
    invalidate: (res, _args, qc) => {
      invalidateLoot(qc)
      invalidateRaid(qc, raidId)
      if (res.movedFrom) invalidateRaid(qc, res.movedFrom.id)
      if (res.attendanceMarked > 0) invalidateRaidPeople(qc)
    },
  })
}

export function useLootImportDelete(raidId: number) {
  return useApiMutation((sessionId: string) => api.deleteLootImport(raidId, sessionId), {
    invalidate: (_res, _args, qc) => invalidateLoot(qc),
  })
}

export function useLootAdd(raidId: number) {
  return useApiMutation((input: LootAddInput) => api.addLoot(raidId, input), {
    invalidate: (_res, _args, qc) => invalidateLoot(qc),
  })
}

export function useLootUpdate() {
  return useApiMutation(({ id, patch }: { id: number; patch: LootPatchInput }) => api.updateLoot(id, patch), {
    invalidate: (_res, _args, qc) => invalidateLoot(qc),
  })
}

export function useLootDelete() {
  return useApiMutation((id: number) => api.deleteLoot(id), {
    invalidate: (_res, _args, qc) => invalidateLoot(qc),
  })
}
