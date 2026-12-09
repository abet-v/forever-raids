import { describe, expect, it } from 'vitest'
import { cleanItemName, parseNetherItem } from '../../src/server/gear/wowhead.ts'

describe('Wowhead item names', () => {
  it('strips the brackets Wowhead puts around untranslated names', () => {
    expect(cleanItemName('[Amplifying Cloak]')).toBe('Amplifying Cloak')
    expect(cleanItemName('Couronne d’ossomancien')).toBe('Couronne d’ossomancien')
    expect(cleanItemName('  ')).toBeNull()
    expect(cleanItemName(null)).toBeNull()
    expect(parseNetherItem({ name: '[Arcane Crystal Pendant]', quality: 3, icon: 'INV_Misc_Gem_Topaz_01', tooltip: '<!--ilvl-->52' })).toMatchObject({
      name: 'Arcane Crystal Pendant',
      icon: 'inv_misc_gem_topaz_01',
      itemLevel: 52,
    })
  })
})
