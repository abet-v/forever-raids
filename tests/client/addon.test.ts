import { describe, expect, it } from 'vitest'
import { ADDON_VERSION, tocVersion } from '../../src/client/features/addon/addon.ts'

describe('add-on version', () => {
  it('reads ## Version from a .toc', () => {
    expect(tocVersion('## Interface: 16001\r\n## Version: 2.1.0\r\n## SavedVariables: X\r\n')).toBe('2.1.0')
    expect(tocVersion('## Title: Forever Raids\n')).toBeNull()
  })

  it('shows the version of the add-on in the repository', () => {
    expect(ADDON_VERSION).toMatch(/^\d+\.\d+\.\d+$/)
  })
})
