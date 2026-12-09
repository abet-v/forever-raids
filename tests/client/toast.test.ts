import { describe, expect, it } from 'vitest'
import { toastDuration } from '../../src/client/components/ui.tsx'

describe('toastDuration', () => {
  it('keeps short toasts brief, errors a little longer', () => {
    expect(toastDuration('ok', 'Raid créé')).toBe(3500)
    expect(toastDuration('bad', 'Erreur interne')).toBe(6000)
  })

  it('gives a long message the time to be read, up to 10 s', () => {
    const discord = 'Raid supprimé, mais l’annonce Discord est restée : supprime-la à la main sur Discord (Missing Permissions).'
    expect(toastDuration('info', discord)).toBeGreaterThanOrEqual(7000)
    expect(toastDuration('info', 'x'.repeat(1000))).toBe(10_000)
    expect(toastDuration('bad', 'x'.repeat(1000))).toBe(10_000)
  })
})
