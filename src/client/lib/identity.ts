// "Who am I" on this device: the character the visitor plays, remembered in localStorage.
// It only pre-fills forms and labels audit entries; it is not an authentication.

import { useSyncExternalStore } from 'react'

const KEY = 'forever-raids:me'
const listeners = new Set<() => void>()

function read(): number | null {
  try {
    const v = window.localStorage.getItem(KEY)
    const n = v ? Number(v) : NaN
    return Number.isInteger(n) && n > 0 ? n : null
  } catch {
    return null
  }
}

let current = typeof window === 'undefined' ? null : read()

function subscribe(cb: () => void) {
  listeners.add(cb)
  const onStorage = (e: StorageEvent) => {
    if (e.key === KEY) {
      current = read()
      cb()
    }
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(cb)
    window.removeEventListener('storage', onStorage)
  }
}

export function setMe(id: number | null) {
  current = id
  try {
    if (id == null) window.localStorage.removeItem(KEY)
    else window.localStorage.setItem(KEY, String(id))
  } catch {
    // private mode: keep it in memory only
  }
  for (const l of listeners) l()
}

/** Id of the character this visitor said they play, or null. */
export function useMe(): number | null {
  return useSyncExternalStore(subscribe, () => current, () => null)
}
