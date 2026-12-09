import { describe, expect, it } from 'vitest'
import { deName, elides } from '../../src/shared/text.ts'

describe('deName', () => {
  it('elides "de" before a vowel or a mute h, with a typographic apostrophe', () => {
    expect(deName('Orwen')).toBe('d’Orwen')
    expect(deName('Esteban')).toBe('d’Esteban')
    expect(deName('Éloïse')).toBe('d’Éloïse')
    expect(deName('Hélène')).toBe('d’Hélène')
    expect(deName('Yvain')).toBe('d’Yvain')
    expect(deName('un perso supprimé')).toBe('d’un perso supprimé')
  })

  it('keeps "de" before a consonant', () => {
    expect(deName('Sarouelman')).toBe('de Sarouelman')
    expect(deName('Brug')).toBe('de Brug')
  })

  it('tells which words take the elision', () => {
    expect(elides('Âme')).toBe(true)
    expect(elides('œil')).toBe(true)
    expect(elides('Jaina')).toBe(false)
    expect(elides('')).toBe(false)
  })
})
