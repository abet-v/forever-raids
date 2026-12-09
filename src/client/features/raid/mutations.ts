// Sign-up mutations of the raid page. Each one refreshes the raid and the character it
// touched (the character panel and the "ton statut" of the raid list read from it).

import type { QueryClient } from '@tanstack/react-query'
import {
  api,
  invalidateCharacter,
  invalidateRaid,
  qk,
  useApiMutation,
  type SignupCreateInput,
  type SignupPatchInput,
} from '../../api.ts'

/**
 * A raid was closed, reopened, cancelled, moved, renamed or deleted: the attendance rates
 * (roster, history) and every character's raid history read from it.
 */
export function invalidateRaidPeople(qc: QueryClient) {
  void qc.invalidateQueries({ queryKey: qk.charactersAll })
  void qc.invalidateQueries({ queryKey: ['character'] })
}

export function useSignupMutation(raidId: number) {
  return useApiMutation((input: SignupCreateInput) => api.signup(raidId, input), {
    invalidate: (res, _args, qc) => {
      invalidateRaid(qc, raidId)
      invalidateCharacter(qc, res.signup.characterId)
    },
  })
}

export function useSignupPatch(raidId: number) {
  return useApiMutation(({ id, patch }: { id: number; patch: SignupPatchInput }) => api.updateSignup(id, patch), {
    invalidate: (res, _args, qc) => {
      invalidateRaid(qc, raidId)
      invalidateCharacter(qc, res.characterId)
    },
  })
}

export function useSignupDelete(raidId: number) {
  return useApiMutation(({ id }: { id: number; characterId: number }) => api.deleteSignup(id), {
    invalidate: (_res, args, qc) => {
      invalidateRaid(qc, raidId)
      invalidateCharacter(qc, args.characterId)
    },
  })
}
