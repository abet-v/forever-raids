// Data hooks of the settings page.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { Settings } from '../../../shared/types.ts'
import { api, qk } from '../../api.ts'

/**
 * Looks for the guild on the armory again (POST /armory/guild/check). The answer is the
 * settings, with the guild found (or null); the public config carries it too.
 */
export function useCheckArmoryGuild() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: () => api.checkArmoryGuild(),
    onSuccess: (settings) => {
      qc.setQueryData(qk.settings, settings)
      void qc.invalidateQueries({ queryKey: qk.config })
      // Guild membership of the suggestions depends on it.
      void qc.invalidateQueries({ queryKey: qk.armorySearchAll, refetchType: 'none' })
      void qc.invalidateQueries({ queryKey: qk.armoryCharacterAll, refetchType: 'none' })
    },
    // The settings now say the armory failed (when no guild was found before).
    onError: () => void qc.invalidateQueries({ queryKey: qk.settings }),
  })
}

/** Saves a settings patch; the page name and Discord status live in the public config too. */
export function useSaveSettings() {
  const qc = useQueryClient()
  return useMutation({
    mutationFn: (patch: Partial<Settings>) => api.updateSettings(patch),
    onSuccess: (settings, patch) => {
      qc.setQueryData(qk.settings, settings)
      void qc.invalidateQueries({ queryKey: qk.config })
      void qc.invalidateQueries({ queryKey: AUDIT_KEY })
      // A new guild name is looked up on the armory again: guild membership may change.
      if (patch.guildName !== undefined) {
        void qc.invalidateQueries({ queryKey: qk.armorySearchAll, refetchType: 'none' })
        void qc.invalidateQueries({ queryKey: qk.armoryCharacterAll, refetchType: 'none' })
      }
    },
  })
}

export const AUDIT_LIMIT = 200
/** Prefix of every audit query (whole journal and per raid). */
export const AUDIT_KEY = ['audit'] as const

/** The journal changes with every action anywhere, so it refetches each time it is shown. */
export function useAudit(enabled = true) {
  return useQuery({ queryKey: qk.audit(), queryFn: () => api.audit(AUDIT_LIMIT), enabled, staleTime: 0 })
}
