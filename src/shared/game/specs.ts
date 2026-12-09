import type { ClassKey, Role, SpecKey } from '../types.ts'

export interface SpecInfo {
  key: SpecKey
  class: ClassKey
  nameFr: string
  nameEn: string
  role: Role
  /** Wowhead icon name. */
  icon: string
  /** Stat priority for Forever (from the PreBisForever add-on, 2026-11-20). */
  stats: string
}

// The 28 specs used by the Forever community (PreBisForever add-on). Forever keeps the three
// vanilla talent trees; "Shockadin" is a Retribution + Holy Shock build, and the Feral tree is
// split into cat and bear because they fill different roles. French names follow the frFR
// client trees (Magie de l'ombre and Combat élémentaire shortened to Ombre and Élémentaire).
const LIST: SpecInfo[] = [
  { key: 'arms', class: 'WARRIOR', nameFr: 'Armes', nameEn: 'Arms', role: 'melee', icon: 'ability_warrior_savageblow', stats: 'DPS de l’arme > Toucher (8 %) > Expertise (6,5 %) > Critique > Force > Agilité' },
  { key: 'fury', class: 'WARRIOR', nameFr: 'Fureur', nameEn: 'Fury', role: 'melee', icon: 'ability_warrior_innerrage', stats: 'DPS des armes > Toucher (8 % techniques, 17 % avec Précision furieuse) > Expertise > Critique > Force' },
  { key: 'prot', class: 'WARRIOR', nameFr: 'Protection', nameEn: 'Protection', role: 'tank', icon: 'inv_shield_06', stats: 'Endurance > Armure > Agilité > Évitement > Défense ; menace : Expertise > Toucher > Agilité > Force' },
  { key: 'hpal', class: 'PALADIN', nameFr: 'Sacré', nameEn: 'Holy', role: 'healer', icon: 'spell_holy_holybolt', stats: 'Puissance des soins > Intelligence > Esprit > Mana/5 s > Critique' },
  { key: 'pprot', class: 'PALADIN', nameFr: 'Protection', nameEn: 'Protection', role: 'tank', icon: 'spell_holy_devotionaura', stats: 'Endurance > Défense (440) > Puissance des sorts (menace) > Intelligence > Force' },
  { key: 'ret', class: 'PALADIN', nameFr: 'Vindicte', nameEn: 'Retribution', role: 'melee', icon: 'spell_holy_auraoflight', stats: 'DPS de l’arme (2M lente) > Toucher (8 %) > Expertise (6,5 %) > Force > Puissance des sorts > Critique' },
  { key: 'shock', class: 'PALADIN', nameFr: 'Shockadin', nameEn: 'Shockadin', role: 'melee', icon: 'spell_holy_searinglight', stats: 'DPS de l’arme > Toucher (8 % mêlée) > Puissance des sorts > Critique > Intelligence' },
  { key: 'bm', class: 'HUNTER', nameFr: 'Maîtrise des bêtes', nameEn: 'Beast Mastery', role: 'ranged', icon: 'ability_hunter_beasttaming', stats: 'Toucher (8 %) > Critique > Agilité > Puissance d’attaque' },
  { key: 'mm', class: 'HUNTER', nameFr: 'Précision', nameEn: 'Marksmanship', role: 'ranged', icon: 'ability_marksmanship', stats: 'DPS de l’arme à distance > Toucher (8 %) > Critique > Agilité > Puissance d’attaque' },
  { key: 'sv', class: 'HUNTER', nameFr: 'Survie', nameEn: 'Survival', role: 'melee', icon: 'ability_hunter_swiftstrike', stats: 'DPS de l’arme de mêlée > Toucher (5 % via l’équipement avec Pied sûr) > Critique > Agilité > Puissance d’attaque' },
  { key: 'assa', class: 'ROGUE', nameFr: 'Assassinat', nameEn: 'Assassination', role: 'melee', icon: 'ability_rogue_eviscerate', stats: 'Expertise > Toucher (8 %) > Agilité > Dégâts de l’arme > Critique' },
  { key: 'combat', class: 'ROGUE', nameFr: 'Combat', nameEn: 'Combat', role: 'melee', icon: 'ability_backstab', stats: 'Toucher (8 % techniques) > Expertise > Agilité > DPS de l’arme (main droite lente) > Critique' },
  { key: 'sub', class: 'ROGUE', nameFr: 'Finesse', nameEn: 'Subtlety', role: 'melee', icon: 'ability_stealth', stats: 'Dégâts de l’arme (dague main droite) > Expertise > Toucher > Agilité' },
  { key: 'disc', class: 'PRIEST', nameFr: 'Sacré / Discipline', nameEn: 'Holy / Discipline', role: 'healer', icon: 'spell_holy_powerwordshield', stats: 'Puissance des soins > Mana/5 s > Esprit > Intelligence > Critique' },
  { key: 'shadow', class: 'PRIEST', nameFr: 'Ombre', nameEn: 'Shadow', role: 'ranged', icon: 'spell_shadow_shadowwordpain', stats: 'Toucher (17 %) > Puissance des sorts d’ombre > Critique > Pénétration des sorts > Esprit' },
  { key: 'ele', class: 'SHAMAN', nameFr: 'Élémentaire', nameEn: 'Elemental', role: 'ranged', icon: 'spell_nature_lightning', stats: 'Toucher (17 %) > Puissance des sorts > Critique > Intelligence > Mana/5 s' },
  { key: 'enh', class: 'SHAMAN', nameFr: 'Amélioration', nameEn: 'Enhancement', role: 'melee', icon: 'spell_nature_lightningshield', stats: 'DPS de l’arme (2M lente) > Toucher (8 %) > Expertise > Force > Intelligence > Puissance des sorts' },
  { key: 'rsham', class: 'SHAMAN', nameFr: 'Restauration', nameEn: 'Restoration', role: 'healer', icon: 'spell_nature_magicimmunity', stats: 'Puissance des soins > Critique > Intelligence > Esprit > Mana/5 s' },
  { key: 'arcane', class: 'MAGE', nameFr: 'Arcanes', nameEn: 'Arcane', role: 'ranged', icon: 'spell_holy_magicalsentry', stats: 'Toucher (17 %) > Puissance des sorts > Intelligence > Critique' },
  { key: 'fire', class: 'MAGE', nameFr: 'Feu', nameEn: 'Fire', role: 'ranged', icon: 'spell_fire_firebolt02', stats: 'Toucher (17 %) > Puissance des sorts de feu > Critique > Intelligence' },
  { key: 'frost', class: 'MAGE', nameFr: 'Givre', nameEn: 'Frost', role: 'ranged', icon: 'spell_frost_frostbolt02', stats: 'Toucher (17 %) > Puissance des sorts de givre > Critique > Intelligence > Mana/5 s' },
  { key: 'affli', class: 'WARLOCK', nameFr: 'Affliction', nameEn: 'Affliction', role: 'ranged', icon: 'spell_shadow_deathcoil', stats: 'Toucher (17 %) > Puissance des sorts d’ombre > Critique > Hâte > Intelligence' },
  { key: 'demo', class: 'WARLOCK', nameFr: 'Démonologie', nameEn: 'Demonology', role: 'ranged', icon: 'spell_shadow_metamorphosis', stats: 'Toucher (17 %) > Puissance des sorts d’ombre > Critique > Hâte' },
  { key: 'destro', class: 'WARLOCK', nameFr: 'Destruction', nameEn: 'Destruction', role: 'ranged', icon: 'spell_shadow_rainoffire', stats: 'Toucher (17 %) > Puissance des sorts > Hâte > Critique > Intelligence' },
  { key: 'balance', class: 'DRUID', nameFr: 'Équilibre', nameEn: 'Balance', role: 'ranged', icon: 'spell_nature_starfall', stats: 'Toucher (17 %) > Critique > Puissance des sorts > Intelligence' },
  { key: 'feral', class: 'DRUID', nameFr: 'Farouche (félin)', nameEn: 'Feral (Cat)', role: 'melee', icon: 'ability_druid_catform', stats: 'DPS de l’arme > Expertise (6,5 % de dos) > Toucher (8 %) > Agilité > Force' },
  { key: 'bear', class: 'DRUID', nameFr: 'Farouche (ours)', nameEn: 'Feral (Bear)', role: 'tank', icon: 'ability_racial_bearform', stats: 'Armure > Défense (440) > Endurance > Agilité > Esquive ; menace : Expertise > Toucher' },
  { key: 'rdruid', class: 'DRUID', nameFr: 'Restauration', nameEn: 'Restoration', role: 'healer', icon: 'spell_nature_healingtouch', stats: 'Puissance des soins > Intelligence > Esprit > Mana/5 s' },
]

export const SPECS: Record<SpecKey, SpecInfo> = Object.fromEntries(LIST.map((s) => [s.key, s]))
export const SPEC_LIST: readonly SpecInfo[] = LIST
export const SPEC_KEYS: readonly SpecKey[] = LIST.map((s) => s.key)

export function isSpecKey(v: unknown): v is SpecKey {
  return typeof v === 'string' && Object.hasOwn(SPECS, v)
}

export function specsOfClass(cls: ClassKey): SpecInfo[] {
  return LIST.filter((s) => s.class === cls)
}

/** Default spec offered for a class (first DPS or healer tab a new player would pick). */
export const DEFAULT_SPEC: Record<ClassKey, SpecKey> = {
  WARRIOR: 'fury',
  PALADIN: 'hpal',
  HUNTER: 'mm',
  ROGUE: 'combat',
  PRIEST: 'disc',
  SHAMAN: 'rsham',
  MAGE: 'frost',
  WARLOCK: 'destro',
  DRUID: 'rdruid',
}

export function roleOf(spec: SpecKey): Role {
  return SPECS[spec]?.role ?? 'melee'
}

export function specBelongsTo(spec: SpecKey, cls: ClassKey): boolean {
  return SPECS[spec]?.class === cls
}
