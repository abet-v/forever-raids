// Unsaved group layouts, one per raid, kept in memory for the life of the page: switching tabs
// (to check the Compo, say) loses nothing. While a draft exists, closing or reloading the page
// asks for confirmation, and leaving the Groupes tab shows a reminder.

import { useSyncExternalStore } from 'react'
import type { Overrides } from './layout.ts'

export interface GroupDraft {
  /** Normalized: never empty, never equal to the server. */
  overrides: Overrides
  /** Server layout when the officer started editing (placementSignature). */
  baseSignature: string
}

const drafts = new Map<number, GroupDraft>()
const listeners = new Set<() => void>()
const mountedTabs = new Map<number, number>()
let unloadGuarded = false

function onBeforeUnload(e: BeforeUnloadEvent) {
  e.preventDefault()
  // Older browsers only show the prompt when returnValue is set.
  e.returnValue = ''
}

function syncUnloadGuard() {
  if (typeof window === 'undefined') return
  const want = drafts.size > 0
  if (want === unloadGuarded) return
  unloadGuarded = want
  if (want) window.addEventListener('beforeunload', onBeforeUnload)
  else window.removeEventListener('beforeunload', onBeforeUnload)
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb)
  return () => listeners.delete(cb)
}

export function getGroupDraft(raidId: number): GroupDraft | null {
  return drafts.get(raidId) ?? null
}

/** Stores a draft, or drops it when null or empty. */
export function setGroupDraft(raidId: number, draft: GroupDraft | null): void {
  if (draft && draft.overrides.size > 0) drafts.set(raidId, draft)
  else if (!drafts.delete(raidId)) return
  syncUnloadGuard()
  for (const l of listeners) l()
}

export function useGroupDraft(raidId: number): GroupDraft | null {
  return useSyncExternalStore(
    subscribe,
    () => drafts.get(raidId) ?? null,
    () => null,
  )
}

/**
 * Call when the Groupes editor mounts; call the result when it unmounts. `onLeave` runs if the
 * editor is really gone (not a StrictMode remount) while a draft is pending.
 */
export function trackGroupsEditor(raidId: number, onLeave: () => void): () => void {
  mountedTabs.set(raidId, (mountedTabs.get(raidId) ?? 0) + 1)
  return () => {
    mountedTabs.set(raidId, Math.max(0, (mountedTabs.get(raidId) ?? 1) - 1))
    window.setTimeout(() => {
      if ((mountedTabs.get(raidId) ?? 0) === 0 && drafts.has(raidId)) onLeave()
    }, 0)
  }
}
