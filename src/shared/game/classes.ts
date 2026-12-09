import type { ClassKey } from '../types.ts'

export interface ClassInfo {
  key: ClassKey
  nameFr: string
  nameEn: string
  /** Official class colour (hex). */
  color: string
  /** Wowhead icon name. */
  icon: string
  /** Order used when sorting lists. */
  order: number
}

export const CLASSES: Record<ClassKey, ClassInfo> = {
  WARRIOR: { key: 'WARRIOR', nameFr: 'Guerrier', nameEn: 'Warrior', color: '#C69B6D', icon: 'classicon_warrior', order: 0 },
  PALADIN: { key: 'PALADIN', nameFr: 'Paladin', nameEn: 'Paladin', color: '#F48CBA', icon: 'classicon_paladin', order: 1 },
  HUNTER: { key: 'HUNTER', nameFr: 'Chasseur', nameEn: 'Hunter', color: '#AAD372', icon: 'classicon_hunter', order: 2 },
  ROGUE: { key: 'ROGUE', nameFr: 'Voleur', nameEn: 'Rogue', color: '#FFF468', icon: 'classicon_rogue', order: 3 },
  PRIEST: { key: 'PRIEST', nameFr: 'Prêtre', nameEn: 'Priest', color: '#FFFFFF', icon: 'classicon_priest', order: 4 },
  // Lighter than the game's #0070DD, which is too dark to read on the site's dark surfaces.
  SHAMAN: { key: 'SHAMAN', nameFr: 'Chaman', nameEn: 'Shaman', color: '#2A8FF0', icon: 'classicon_shaman', order: 5 },
  MAGE: { key: 'MAGE', nameFr: 'Mage', nameEn: 'Mage', color: '#3FC7EB', icon: 'classicon_mage', order: 6 },
  WARLOCK: { key: 'WARLOCK', nameFr: 'Démoniste', nameEn: 'Warlock', color: '#8788EE', icon: 'classicon_warlock', order: 7 },
  DRUID: { key: 'DRUID', nameFr: 'Druide', nameEn: 'Druid', color: '#FF7C0A', icon: 'classicon_druid', order: 8 },
}

export const CLASS_LIST: ClassInfo[] = Object.values(CLASSES).sort((a, b) => a.order - b.order)

export function isClassKey(v: unknown): v is ClassKey {
  return typeof v === 'string' && Object.hasOwn(CLASSES, v)
}
