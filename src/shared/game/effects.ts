// Raid buffs, debuffs and utilities of WoW Forever, as of 2026-11-29 (research: Blizzard
// development notes to Nov 25, Forever client build 1.60.1.71139, Wowhead Forever tooltips,
// adversarially re-checked). The composition screen (src/shared/compo.ts) reads only this file.
//
// What changed from Classic and matters here:
// - Many buffs are raid-wide: Battle Shout, Trueshot Aura, Leader of the Pack, Moonkin Aura,
//   Strength of Earth, Grace of Air, Windfury, Flametongue and resistance totems, paladin
//   resistance auras, and the Prayer / Brilliance / Gift versions of the class buffs.
// - Still party-only: Mana Spring, Healing Stream, Mana Tide, Stoneskin, Tremor, cleansing
//   totems, Devotion / Concentration / Retribution auras, Blood Pact, Vampiric Embrace.
// - Removed: Blessings of Salvation, Light and Sanctuary, Tranquil Air Totem, Curse of Shadow.
// - Personal debuffs now only help their caster (Shadow Weaving, Improved Scorch, Winter's
//   Chill, Improved Shadow Bolt, Stormstrike), so they are not listed.
// - Pets no longer receive player buffs. No buff/debuff cap has been announced.

import type { ClassKey, SpecKey } from '../types.ts'

export type EffectKind = 'buff' | 'debuff' | 'utility'

/**
 * raid: whole raid. party: the caster's group only (totems, party auras...).
 * class_wide: one class at a time across the raid (Greater Blessings).
 * single_target: one ally (Power Infusion...). self: the caster only.
 * enemy: applied on the boss (debuffs) or an enemy (crowd control).
 */
export type EffectScope = 'raid' | 'party' | 'class_wide' | 'single_target' | 'self' | 'enemy'

export type Importance = 'core' | 'useful' | 'niche'

/**
 * Per-caster exclusive slot: one caster keeps only one effect of a slot up at a time
 * (a warlock casts one curse per target, a shaman drops one air totem...).
 */
export type ExclusiveSlot =
  | 'curse'
  | 'blessing'
  | 'aura'
  | 'judgement'
  | 'totem_air'
  | 'totem_earth'
  | 'totem_water'
  | 'totem_fire'
  | 'sting'

export interface EffectProvider {
  class: ClassKey
  /** Specs that normally provide it; 'all' when every spec of the class has it. */
  specs: readonly SpecKey[] | 'all'
  /** Other specs that may have it with a hybrid talent build (shown as "possible"). */
  maybeSpecs?: readonly SpecKey[]
  /** Talent needed, if any. */
  talent?: string
  note?: string
}

export interface EffectInfo {
  key: string
  kind: EffectKind
  nameFr: string
  nameEn: string
  /** Wowhead icon name. */
  icon: string
  /** Spell id (max rank) for Wowhead tooltips. */
  spellId: number
  /** French section title used to group the list, e.g. "Statistiques", "Armure de la cible". */
  category: string
  scope: EffectScope
  importance: Importance
  /** One line, in French, with Forever values. */
  effect: string
  providers: readonly EffectProvider[]
  /** Effects sharing a group do not stack: the strongest wins. */
  group?: string
  slot?: ExclusiveSlot
  note?: string
}

/** Labels of the non-stacking groups, shown next to grouped effects. */
export const GROUP_LABELS: Record<string, string> = {
  crit3: '3 % de critique (un seul compte)',
  weapon_totem: 'totem d’arme (un seul compte)',
  armor_major: 'grosse réduction d’armure (la plus forte reste)',
  ap_reduction: 'réduction de puissance d’attaque (une seule compte)',
  attack_speed: 'ralentissement d’attaque (un seul compte)',
  hit_reduction: 'réduction du toucher (cumul non confirmé)',
  cast_speed: 'ralentissement des incantations (un seul compte)',
}

const ALL = 'all' as const

export const EFFECTS: readonly EffectInfo[] = [
  // ---------------------------------------------------------------- buffs: statistiques
  {
    key: 'arcane_intellect', kind: 'buff', nameFr: 'Intelligence des Arcanes', nameEn: 'Arcane Intellect / Arcane Brilliance',
    icon: 'spell_holy_arcaneintellect', spellId: 23028, category: 'Statistiques', scope: 'raid', importance: 'core',
    effect: '+31 Intelligence pour tout le raid (Illumination des Arcanes), 1 h.',
    providers: [{ class: 'MAGE', specs: ALL }],
  },
  {
    key: 'fortitude', kind: 'buff', nameFr: 'Robustesse', nameEn: 'Power Word: Fortitude / Prayer of Fortitude',
    icon: 'spell_holy_prayeroffortitude', spellId: 21564, category: 'Statistiques', scope: 'raid', importance: 'core',
    effect: '+70 Endurance pour tout le raid (Prière de robustesse), 1 h.',
    providers: [{ class: 'PRIEST', specs: ALL }],
  },
  {
    key: 'divine_spirit', kind: 'buff', nameFr: 'Esprit divin', nameEn: 'Divine Spirit / Prayer of Spirit',
    icon: 'spell_holy_prayerofspirit', spellId: 27681, category: 'Statistiques', scope: 'raid', importance: 'core',
    effect: '+40 Esprit pour tout le raid (Prière d’Esprit), 1 h. Appris par tous les prêtres dans Forever.',
    providers: [{ class: 'PRIEST', specs: ALL }],
  },
  {
    key: 'mark_of_the_wild', kind: 'buff', nameFr: 'Marque du fauve', nameEn: 'Mark of the Wild / Gift of the Wild',
    icon: 'spell_nature_regeneration', spellId: 21850, category: 'Statistiques', scope: 'raid', importance: 'core',
    effect: '+385 armure, +16 à toutes les caractéristiques et +27 à toutes les résistances pour le raid (Don du fauve), 1 h.',
    providers: [{ class: 'DRUID', specs: ALL }],
  },
  {
    key: 'blessing_of_kings', kind: 'buff', nameFr: 'Bénédiction des rois', nameEn: 'Blessing of Kings',
    icon: 'spell_magic_greaterblessingofkings', spellId: 25898, category: 'Statistiques', scope: 'class_wide', importance: 'core',
    slot: 'blessing',
    effect: '+10 % à toutes les caractéristiques, 1 h. La version supérieure couvre toute une classe.',
    providers: [{ class: 'PALADIN', specs: ALL }],
    note: 'Une bénédiction par paladin et par joueur : il faut 3 paladins pour rois, puissance et sagesse.',
  },
  {
    key: 'strength_of_earth', kind: 'buff', nameFr: 'Totem de Force de la Terre', nameEn: 'Strength of Earth Totem',
    icon: 'spell_nature_earthbindtotem', spellId: 10442, category: 'Statistiques', scope: 'raid', importance: 'core',
    slot: 'totem_earth',
    effect: '+42 Force pour le raid à 30 m, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
  },
  {
    key: 'grace_of_air', kind: 'buff', nameFr: 'Totem de Grâce aérienne', nameEn: 'Grace of Air Totem',
    icon: 'spell_nature_invisibilitytotem', spellId: 10627, category: 'Statistiques', scope: 'raid', importance: 'core',
    slot: 'totem_air',
    effect: '+77 Agilité pour le raid à 30 m, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
    note: 'Totem d’air comme Furie-des-vents : il faut 2 chamans pour avoir les deux.',
  },
  {
    key: 'blood_pact', kind: 'buff', nameFr: 'Pacte de sang', nameEn: 'Blood Pact',
    icon: 'spell_shadow_bloodboil', spellId: 11767, category: 'Statistiques', scope: 'party', importance: 'useful',
    effect: '+54 Endurance pour le groupe du démoniste, tant que son diablotin est invoqué.',
    providers: [{ class: 'WARLOCK', specs: ALL, note: 'avec le diablotin' }],
  },

  // ---------------------------------------------------------------- buffs: attaque et critique
  {
    key: 'battle_shout', kind: 'buff', nameFr: 'Cri de guerre', nameEn: 'Battle Shout',
    icon: 'ability_warrior_battleshout', spellId: 11551, category: 'Attaque et critique', scope: 'raid', importance: 'core',
    effect: '+116 puissance d’attaque en mêlée pour le raid à 20 m, 3 min.',
    providers: [{ class: 'WARRIOR', specs: ALL }],
  },
  {
    key: 'blessing_of_might', kind: 'buff', nameFr: 'Bénédiction de puissance', nameEn: 'Blessing of Might',
    icon: 'spell_holy_greaterblessingofkings', spellId: 25916, category: 'Attaque et critique', scope: 'class_wide', importance: 'core',
    slot: 'blessing',
    effect: '+133 puissance d’attaque en mêlée (version supérieure, par classe), 1 h.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'windfury_totem', kind: 'buff', nameFr: 'Totem Furie-des-vents', nameEn: 'Windfury Totem',
    icon: 'spell_nature_windfury', spellId: 10614, category: 'Attaque et critique', scope: 'raid', importance: 'core',
    slot: 'totem_air', group: 'weapon_totem',
    effect: 'Coups de main droite du raid à 30 m : 20 % de chances d’attaque supplémentaire avec +246 PA, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
    note: 'Exclusif avec Langue de feu. Se cumule avec l’arme Furie-des-vents et les poisons.',
  },
  {
    key: 'flametongue_totem', kind: 'buff', nameFr: 'Totem Langue de feu', nameEn: 'Flametongue Totem',
    icon: 'spell_nature_guardianward', spellId: 16387, category: 'Attaque et critique', scope: 'raid', importance: 'useful',
    slot: 'totem_fire', group: 'weapon_totem',
    effect: 'Coups de main droite du raid à 30 m : 17 à 55 points de dégâts de Feu en plus, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
    note: 'Exclusif avec Furie-des-vents.',
  },
  {
    key: 'leader_of_the_pack', kind: 'buff', nameFr: 'Chef de la meute', nameEn: 'Leader of the Pack',
    icon: 'spell_nature_unyeildingstamina', spellId: 24932, category: 'Attaque et critique', scope: 'raid', importance: 'core',
    group: 'crit3',
    effect: '+3 % de critique (tous types) pour le raid à 45 m, en forme de félin ou d’ours.',
    providers: [{ class: 'DRUID', specs: ['feral', 'bear'], talent: 'Chef de la meute' }],
    note: 'Ne se cumule pas avec l’Aura de sélénien.',
  },
  {
    key: 'moonkin_aura', kind: 'buff', nameFr: 'Aura de sélénien', nameEn: 'Moonkin Aura',
    icon: 'spell_nature_moonglow', spellId: 24907, category: 'Attaque et critique', scope: 'raid', importance: 'core',
    group: 'crit3',
    effect: '+3 % de critique (tous types) pour le raid à 45 m, en forme de sélénien.',
    providers: [{ class: 'DRUID', specs: ['balance'], talent: 'Forme de sélénien' }],
    note: 'Ne se cumule pas avec Chef de la meute.',
  },
  {
    key: 'trueshot_aura', kind: 'buff', nameFr: 'Aura de précision', nameEn: 'Trueshot Aura',
    icon: 'ability_trueshot', spellId: 20906, category: 'Attaque et critique', scope: 'raid', importance: 'useful',
    effect: '+100 puissance d’attaque à distance pour le raid à 45 m.',
    providers: [{ class: 'HUNTER', specs: ['mm'], maybeSpecs: ['bm', 'sv'], talent: 'Aura de précision' }],
  },
  {
    key: 'furious_howl', kind: 'buff', nameFr: 'Hurlement furieux', nameEn: 'Furious Howl',
    icon: 'ability_hunter_pet_wolf', spellId: 24597, category: 'Attaque et critique', scope: 'raid', importance: 'useful',
    effect: '+84 puissance d’attaque en mêlée pour le raid à 15 m du loup, 1 min (recharge 30 s).',
    providers: [{ class: 'HUNTER', specs: ['bm', 'sv'], maybeSpecs: ['mm'], note: 'avec un loup' }],
    note: 'Seulement si le chasseur joue un loup.',
  },

  // ---------------------------------------------------------------- buffs: mana et soins
  {
    key: 'blessing_of_wisdom', kind: 'buff', nameFr: 'Bénédiction de sagesse', nameEn: 'Blessing of Wisdom',
    icon: 'spell_holy_greaterblessingofwisdom', spellId: 25918, category: 'Mana et soins', scope: 'class_wide', importance: 'core',
    slot: 'blessing',
    effect: '+40 mana toutes les 5 s (version supérieure, par classe), 1 h.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'mana_spring', kind: 'buff', nameFr: 'Totem Fontaine de mana', nameEn: 'Mana Spring Totem',
    icon: 'spell_nature_manaregentotem', spellId: 10497, category: 'Mana et soins', scope: 'party', importance: 'core',
    slot: 'totem_water',
    effect: '+25 mana toutes les 5 s pour le groupe à 30 m, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
    note: 'Groupe uniquement : placer un chaman avec les soigneurs.',
  },
  {
    key: 'mana_tide', kind: 'buff', nameFr: 'Totem de Vague de mana', nameEn: 'Mana Tide Totem',
    icon: 'spell_frost_summonwaterelemental', spellId: 1325256, category: 'Mana et soins', scope: 'party', importance: 'useful',
    effect: 'Rend environ 1 160 mana au groupe à 30 m en 12 s, recharge 5 min.',
    providers: [{ class: 'SHAMAN', specs: ['rsham'], talent: 'Totem de Vague de mana' }],
  },
  {
    key: 'healing_stream', kind: 'buff', nameFr: 'Totem guérisseur', nameEn: 'Healing Stream Totem',
    icon: 'inv_spear_04', spellId: 10463, category: 'Mana et soins', scope: 'party', importance: 'niche',
    slot: 'totem_water',
    effect: 'Soigne le groupe à 30 m de 11 PV toutes les 2 s (jusqu’à +50 % avec le talent), 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
  },
  {
    key: 'dark_inspiration', kind: 'buff', nameFr: 'Sombre inspiration', nameEn: 'Dark Inspiration',
    icon: 'spell_warlock_demonsoul', spellId: 1326168, category: 'Mana et soins', scope: 'party', importance: 'niche',
    effect: '+15 % d’Esprit pour le groupe du prêtre pendant 10 s après Attaque mentale ou Fouet mental.',
    providers: [{ class: 'PRIEST', specs: ['shadow'], talent: 'Sombre inspiration' }],
  },
  {
    key: 'vampiric_embrace', kind: 'buff', nameFr: 'Étreinte vampirique', nameEn: 'Vampiric Embrace',
    icon: 'spell_shadow_unsummonbuilding', spellId: 15286, category: 'Mana et soins', scope: 'party', importance: 'niche',
    effect: 'Le groupe du prêtre est soigné de 10 % de ses dégâts d’Ombre, 30 s (recharge 30 s).',
    providers: [{ class: 'PRIEST', specs: ['shadow'], talent: 'Étreinte vampirique' }],
  },

  // ---------------------------------------------------------------- buffs: défense
  {
    key: 'devotion_aura', kind: 'buff', nameFr: 'Aura de dévotion', nameEn: 'Devotion Aura',
    icon: 'spell_holy_devotionaura', spellId: 10293, category: 'Défense', scope: 'party', importance: 'useful',
    slot: 'aura',
    effect: '+735 armure pour le groupe à 30 m.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'concentration_aura', kind: 'buff', nameFr: 'Aura de concentration', nameEn: 'Concentration Aura',
    icon: 'spell_holy_mindsooth', spellId: 19746, category: 'Défense', scope: 'party', importance: 'useful',
    slot: 'aura',
    effect: '35 % de chances d’ignorer le recul des sorts quand on subit des dégâts, pour le groupe à 30 m.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'retribution_aura', kind: 'buff', nameFr: 'Aura de vindicte', nameEn: 'Retribution Aura',
    icon: 'spell_holy_auraoflight', spellId: 10301, category: 'Défense', scope: 'party', importance: 'niche',
    slot: 'aura',
    effect: 'Inflige 20 points de dégâts du Sacré (+6 % de la puissance des sorts) à qui frappe un membre du groupe.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'stoneskin_totem', kind: 'buff', nameFr: 'Totem de Peau de pierre', nameEn: 'Stoneskin Totem',
    icon: 'spell_nature_stoneskintotem', spellId: 10408, category: 'Défense', scope: 'party', importance: 'niche',
    slot: 'totem_earth',
    effect: 'Le groupe à 30 m subit 30 points de dégâts physiques de moins par coup, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
  },
  {
    key: 'inspiration', kind: 'buff', nameFr: 'Inspiration', nameEn: 'Inspiration',
    icon: 'inv_shield_06', spellId: 14893, category: 'Défense', scope: 'single_target', importance: 'useful',
    effect: '+25 % d’armure pendant 15 s sur la cible d’un soin critique du prêtre.',
    providers: [{ class: 'PRIEST', specs: ['disc'], talent: 'Inspiration' }],
  },
  {
    key: 'ancestral_fortitude', kind: 'buff', nameFr: 'Robustesse des anciens', nameEn: 'Ancestral Fortitude',
    icon: 'spell_nature_undyingstrength', spellId: 16177, category: 'Défense', scope: 'single_target', importance: 'useful',
    effect: '+25 % d’armure des objets pendant 15 s sur la cible d’un soin critique du chaman.',
    providers: [{ class: 'SHAMAN', specs: ['rsham'], talent: 'Guérison ancestrale' }],
  },
  {
    key: 'thorns', kind: 'buff', nameFr: 'Épines', nameEn: 'Thorns',
    icon: 'spell_nature_thorns', spellId: 9910, category: 'Défense', scope: 'single_target', importance: 'niche',
    effect: 'Les attaquants de la cible subissent 18 points de dégâts de Nature par coup, 10 min.',
    providers: [{ class: 'DRUID', specs: ALL }],
  },

  // ---------------------------------------------------------------- buffs: résistances
  {
    key: 'fire_resistance_aura', kind: 'buff', nameFr: 'Aura de résistance au Feu', nameEn: 'Fire Resistance Aura',
    icon: 'spell_fire_sealoffire', spellId: 19900, category: 'Résistances', scope: 'raid', importance: 'niche',
    slot: 'aura',
    effect: '+60 résistance au Feu pour le raid à 30 m.',
    providers: [{ class: 'PALADIN', specs: ALL }],
    note: 'Utile sur Onyxia.',
  },
  {
    key: 'fire_resistance_totem', kind: 'buff', nameFr: 'Totem de résistance au Feu', nameEn: 'Fire Resistance Totem',
    icon: 'spell_fireresistancetotem_01', spellId: 10538, category: 'Résistances', scope: 'raid', importance: 'niche',
    slot: 'totem_water',
    effect: '+60 résistance au Feu pour le raid à 30 m, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
    note: 'Totem d’eau : il prend la place de Fontaine de mana.',
  },
  {
    key: 'frost_resistance_aura', kind: 'buff', nameFr: 'Aura de résistance au Givre', nameEn: 'Frost Resistance Aura',
    icon: 'spell_frost_wizardmark', spellId: 19898, category: 'Résistances', scope: 'raid', importance: 'niche',
    slot: 'aura',
    effect: '+60 résistance au Givre pour le raid à 30 m.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'frost_resistance_totem', kind: 'buff', nameFr: 'Totem de résistance au Givre', nameEn: 'Frost Resistance Totem',
    icon: 'spell_frostresistancetotem_01', spellId: 10479, category: 'Résistances', scope: 'raid', importance: 'niche',
    slot: 'totem_fire',
    effect: '+60 résistance au Givre pour le raid à 30 m, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
  },
  {
    key: 'shadow_resistance_aura', kind: 'buff', nameFr: 'Aura de résistance à l’Ombre', nameEn: 'Shadow Resistance Aura',
    icon: 'spell_shadow_sealofkings', spellId: 19896, category: 'Résistances', scope: 'raid', importance: 'niche',
    slot: 'aura',
    effect: '+60 résistance à l’Ombre pour le raid à 30 m.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'shadow_protection', kind: 'buff', nameFr: 'Protection contre l’Ombre', nameEn: 'Prayer of Shadow Protection',
    icon: 'spell_holy_prayerofshadowprotection', spellId: 27683, category: 'Résistances', scope: 'raid', importance: 'niche',
    effect: '+60 résistance à l’Ombre pour le raid, 20 min.',
    providers: [{ class: 'PRIEST', specs: ALL }],
  },
  {
    key: 'nature_resistance_totem', kind: 'buff', nameFr: 'Totem de résistance à la Nature', nameEn: 'Nature Resistance Totem',
    icon: 'spell_nature_natureresistancetotem', spellId: 10601, category: 'Résistances', scope: 'raid', importance: 'niche',
    slot: 'totem_air',
    effect: '+60 résistance à la Nature pour le raid à 30 m, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
  },
  {
    key: 'aspect_of_the_wild', kind: 'buff', nameFr: 'Aspect de la nature', nameEn: 'Aspect of the Wild',
    icon: 'spell_nature_protectionformnature', spellId: 20190, category: 'Résistances', scope: 'raid', importance: 'niche',
    effect: '+60 résistance à la Nature pour le raid à 30 m tant que l’aspect est actif.',
    providers: [{ class: 'HUNTER', specs: ALL }],
  },

  // ---------------------------------------------------------------- buffs: cooldowns
  {
    key: 'power_infusion', kind: 'buff', nameFr: 'Infusion de puissance', nameEn: 'Power Infusion',
    icon: 'spell_holy_powerinfusion', spellId: 10060, category: 'Cooldowns', scope: 'single_target', importance: 'useful',
    effect: '+20 % de dégâts et de soins des sorts sur une cible pendant 15 s, recharge 3 min.',
    providers: [{ class: 'PRIEST', specs: ['disc'], talent: 'Infusion de puissance' }],
  },
  {
    key: 'innervate', kind: 'buff', nameFr: 'Innervation', nameEn: 'Innervate',
    icon: 'spell_nature_lightning', spellId: 29166, category: 'Cooldowns', scope: 'single_target', importance: 'useful',
    effect: '+400 % de régénération de mana pendant 20 s, même en incantant ; recharge 6 min.',
    providers: [{ class: 'DRUID', specs: ALL }],
  },
  {
    key: 'oath_of_light', kind: 'buff', nameFr: 'Serment de lumière', nameEn: 'Oath of Light',
    icon: 'spell_holy_greaterblessingoflight', spellId: 1328548, category: 'Cooldowns', scope: 'single_target', importance: 'niche',
    effect: 'Une cible reçoit jusqu’à +400 de soins des Lumières sacrées du paladin, 1 h.',
    providers: [{ class: 'PALADIN', specs: ['hpal'], talent: 'Serment de lumière' }],
  },

  // ---------------------------------------------------------------- debuffs: armure
  {
    key: 'sunder_armor', kind: 'debuff', nameFr: 'Fracasser armure', nameEn: 'Sunder Armor',
    icon: 'ability_warrior_sunder', spellId: 11597, category: 'Armure de la cible', scope: 'enemy', importance: 'core',
    group: 'armor_major',
    effect: '−450 armure par application, jusqu’à 5 fois (−2 250), 30 s.',
    providers: [{ class: 'WARRIOR', specs: ALL }],
  },
  {
    key: 'expose_armor', kind: 'debuff', nameFr: 'Exposer l’armure', nameEn: 'Expose Armor',
    icon: 'ability_warrior_riposte', spellId: 11198, category: 'Armure de la cible', scope: 'enemy', importance: 'useful',
    group: 'armor_major',
    effect: '−450 armure par point de combo (−2 250 à 5 points), 30 s.',
    providers: [{ class: 'ROGUE', specs: ALL }],
    note: 'Ne se cumule pas avec Fracasser armure : la plus forte reste.',
  },
  {
    key: 'faerie_fire', kind: 'debuff', nameFr: 'Lucioles', nameEn: 'Faerie Fire',
    icon: 'spell_nature_faeriefire', spellId: 9907, category: 'Armure de la cible', scope: 'enemy', importance: 'core',
    effect: '−505 armure, 40 s ; la cible ne peut plus se camoufler.',
    providers: [{ class: 'DRUID', specs: ALL }],
  },
  {
    key: 'curse_of_recklessness', kind: 'debuff', nameFr: 'Malédiction de témérité', nameEn: 'Curse of Recklessness',
    icon: 'spell_shadow_unholystrength', spellId: 11717, category: 'Armure de la cible', scope: 'enemy', importance: 'core',
    slot: 'curse',
    effect: '−505 armure, 2 min ; la cible ne fuit plus.',
    providers: [{ class: 'WARLOCK', specs: ALL }],
  },

  // ---------------------------------------------------------------- debuffs: dégâts subis
  {
    key: 'curse_of_the_elements', kind: 'debuff', nameFr: 'Malédiction des éléments', nameEn: 'Curse of the Elements',
    icon: 'warlock_curse_shadow', spellId: 1311680, category: 'Dégâts subis par la cible', scope: 'enemy', importance: 'core',
    slot: 'curse',
    effect: '−75 à toutes les résistances magiques et +10 % de dégâts magiques subis (toutes écoles), 5 min.',
    providers: [{ class: 'WARLOCK', specs: ALL }],
    note: 'Seule vulnérabilité aux sorts partagée dans Forever.',
  },
  {
    key: 'judgement_of_the_crusader', kind: 'debuff', nameFr: 'Jugement du Croisé', nameEn: 'Judgement of the Crusader',
    icon: 'spell_holy_holysmite', spellId: 20303, category: 'Dégâts subis par la cible', scope: 'enemy', importance: 'useful',
    slot: 'judgement',
    effect: 'La cible subit jusqu’à +161 dégâts du Sacré par coup, 40 s.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'hunters_mark', kind: 'debuff', nameFr: 'Marque du chasseur', nameEn: "Hunter's Mark",
    icon: 'ability_hunter_snipershot', spellId: 14325, category: 'Dégâts subis par la cible', scope: 'enemy', importance: 'useful',
    effect: '+143 puissance d’attaque à distance pour tous contre la cible, 2 min.',
    providers: [{ class: 'HUNTER', specs: ALL }],
  },

  // ---------------------------------------------------------------- debuffs: dégâts du boss
  {
    key: 'demoralizing_shout', kind: 'debuff', nameFr: 'Cri démoralisant', nameEn: 'Demoralizing Shout',
    icon: 'ability_warrior_warcry', spellId: 11556, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'core',
    group: 'ap_reduction',
    effect: '−204 puissance d’attaque en mêlée des ennemis à 10 m, 45 s.',
    providers: [{ class: 'WARRIOR', specs: ALL }],
  },
  {
    key: 'demoralizing_roar', kind: 'debuff', nameFr: 'Rugissement démoralisant', nameEn: 'Demoralizing Roar',
    icon: 'ability_druid_demoralizingroar', spellId: 9898, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'useful',
    group: 'ap_reduction',
    effect: '−204 puissance d’attaque en mêlée des ennemis proches, 30 s.',
    providers: [{ class: 'DRUID', specs: ['bear', 'feral'] }],
  },
  {
    key: 'vindication', kind: 'debuff', nameFr: 'Justification', nameEn: 'Vindication',
    icon: 'spell_holy_vindication', spellId: 9452, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'useful',
    group: 'ap_reduction',
    effect: 'Les coups du paladin réduisent d’environ 200 la puissance d’attaque de la cible, 30 s.',
    providers: [{ class: 'PALADIN', specs: ['ret', 'shock'], maybeSpecs: ['pprot'], talent: 'Justification' }],
  },
  {
    key: 'curse_of_weakness', kind: 'debuff', nameFr: 'Malédiction de faiblesse', nameEn: 'Curse of Weakness',
    icon: 'spell_shadow_curseofmannoroth', spellId: 11708, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'useful',
    slot: 'curse',
    effect: '−37 dégâts physiques par coup infligés par la cible, 2 min.',
    providers: [{ class: 'WARLOCK', specs: ALL }],
  },
  {
    key: 'thunder_clap', kind: 'debuff', nameFr: 'Coup de tonnerre', nameEn: 'Thunder Clap',
    icon: 'spell_nature_thunderclap', spellId: 11581, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'core',
    group: 'attack_speed',
    effect: 'Les ennemis touchés attaquent 20 % moins vite, 30 s.',
    providers: [{ class: 'WARRIOR', specs: ALL }],
  },
  {
    key: 'hurricane', kind: 'debuff', nameFr: 'Ouragan', nameEn: 'Hurricane',
    icon: 'spell_nature_cyclone', spellId: 17402, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'niche',
    group: 'attack_speed',
    effect: 'Les ennemis dans la zone attaquent 20 % moins vite pendant 10 s.',
    providers: [{ class: 'DRUID', specs: ALL }],
  },
  {
    key: 'insect_swarm', kind: 'debuff', nameFr: 'Essaim d’insectes', nameEn: 'Insect Swarm',
    icon: 'spell_nature_insectswarm', spellId: 24977, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'useful',
    group: 'hit_reduction',
    effect: '−2 % de chances de toucher pour la cible, 12 s.',
    providers: [{ class: 'DRUID', specs: ['balance'], talent: 'Essaim d’insectes' }],
  },
  {
    key: 'scorpid_sting', kind: 'debuff', nameFr: 'Piqûre de scorpide', nameEn: 'Scorpid Sting',
    icon: 'ability_hunter_criticalshot', spellId: 3043, category: 'Dégâts infligés par le boss', scope: 'enemy', importance: 'useful',
    group: 'hit_reduction', slot: 'sting',
    effect: '−2 % de chances de toucher pour la cible, 20 s.',
    providers: [{ class: 'HUNTER', specs: ALL }],
  },

  // ---------------------------------------------------------------- debuffs: retour de mana et de vie
  {
    key: 'judgement_of_wisdom', kind: 'debuff', nameFr: 'Jugement de sagesse', nameEn: 'Judgement of Wisdom',
    icon: 'spell_holy_righteousnessaura', spellId: 20355, category: 'Retour de mana et de vie', scope: 'enemy', importance: 'core',
    slot: 'judgement',
    effect: 'Les attaques et sorts contre la cible ont une chance de rendre 59 mana à l’attaquant, 40 s.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },
  {
    key: 'judgement_of_light', kind: 'debuff', nameFr: 'Jugement de lumière', nameEn: 'Judgement of Light',
    icon: 'spell_holy_healingaura', spellId: 20344, category: 'Retour de mana et de vie', scope: 'enemy', importance: 'useful',
    slot: 'judgement',
    effect: 'Les attaques en mêlée contre la cible ont une chance de soigner l’attaquant de 61 PV, 40 s.',
    providers: [{ class: 'PALADIN', specs: ALL }],
  },

  // ---------------------------------------------------------------- debuffs: lanceurs de sorts
  {
    key: 'curse_of_tongues', kind: 'debuff', nameFr: 'Malédiction des langages', nameEn: 'Curse of Tongues',
    icon: 'spell_shadow_curseoftounges', spellId: 11719, category: 'Lanceurs de sorts', scope: 'enemy', importance: 'niche',
    slot: 'curse', group: 'cast_speed',
    effect: '+60 % de temps d’incantation pour la cible, 30 s.',
    providers: [{ class: 'WARLOCK', specs: ALL }],
  },
  {
    key: 'mind_numbing_poison', kind: 'debuff', nameFr: 'Poison de distraction mentale', nameEn: 'Mind-numbing Poison',
    icon: 'spell_nature_nullifydisease', spellId: 11400, category: 'Lanceurs de sorts', scope: 'enemy', importance: 'niche',
    group: 'cast_speed',
    effect: '20 % de chances par coup d’allonger de 60 % les incantations de la cible, 14 s.',
    providers: [{ class: 'ROGUE', specs: ALL }],
  },

  // ---------------------------------------------------------------- utilitaires: dissipations
  {
    key: 'decurse', kind: 'utility', nameFr: 'Délivrance de la malédiction', nameEn: 'Remove Curse',
    icon: 'spell_nature_removecurse', spellId: 475, category: 'Dissipations', scope: 'single_target', importance: 'core',
    effect: 'Retire une malédiction (ou un fléau) d’un allié.',
    providers: [
      { class: 'MAGE', specs: ALL },
      { class: 'DRUID', specs: ALL },
    ],
  },
  {
    key: 'dispel_magic', kind: 'utility', nameFr: 'Dissipation de la magie', nameEn: 'Magic dispel',
    icon: 'spell_holy_dispelmagic', spellId: 988, category: 'Dissipations', scope: 'single_target', importance: 'core',
    effect: 'Retire les effets magiques néfastes d’un allié (Purification pour le paladin).',
    providers: [
      { class: 'PRIEST', specs: ALL },
      { class: 'PALADIN', specs: ALL },
      { class: 'WARLOCK', specs: ALL, note: 'Dévorer la magie du chasseur corrompu' },
    ],
  },
  {
    key: 'cure_poison', kind: 'utility', nameFr: 'Guérison du poison', nameEn: 'Poison removal',
    icon: 'spell_nature_nullifypoison', spellId: 8946, category: 'Dissipations', scope: 'single_target', importance: 'core',
    effect: 'Retire les poisons d’un allié.',
    providers: [
      { class: 'DRUID', specs: ALL },
      { class: 'PALADIN', specs: ALL },
      { class: 'SHAMAN', specs: ALL },
    ],
  },
  {
    key: 'cure_disease', kind: 'utility', nameFr: 'Guérison des maladies', nameEn: 'Disease removal',
    icon: 'spell_holy_nullifydisease', spellId: 528, category: 'Dissipations', scope: 'single_target', importance: 'useful',
    effect: 'Retire les maladies d’un allié.',
    providers: [
      { class: 'PRIEST', specs: ALL },
      { class: 'PALADIN', specs: ALL },
      { class: 'SHAMAN', specs: ALL },
    ],
  },
  {
    key: 'purge', kind: 'utility', nameFr: 'Expiation', nameEn: 'Purge',
    icon: 'spell_nature_purge', spellId: 8012, category: 'Dissipations', scope: 'enemy', importance: 'useful',
    effect: 'Retire les effets magiques bénéfiques d’un ennemi.',
    providers: [
      { class: 'SHAMAN', specs: ALL },
      { class: 'PRIEST', specs: ALL, note: 'Dissipation de la magie' },
    ],
  },
  {
    key: 'tranquilizing_shot', kind: 'utility', nameFr: 'Tir tranquillisant', nameEn: 'Tranquilizing Shot',
    icon: 'spell_nature_drowsy', spellId: 19801, category: 'Dissipations', scope: 'enemy', importance: 'useful',
    effect: 'Retire un effet de frénésie (enrage) d’un ennemi, recharge 20 s.',
    providers: [{ class: 'HUNTER', specs: ALL }],
    note: 'Apprentissage incertain dans Forever : à vérifier chez le maître des chasseurs.',
  },

  // ---------------------------------------------------------------- utilitaires: résurrection et invocation
  {
    key: 'rebirth', kind: 'utility', nameFr: 'Renaissance', nameEn: 'Rebirth',
    icon: 'spell_nature_reincarnation', spellId: 20748, category: 'Résurrection et invocation', scope: 'single_target', importance: 'core',
    effect: 'Résurrection en combat, recharge 30 min. Seule résurrection de combat du jeu.',
    providers: [{ class: 'DRUID', specs: ALL }],
  },
  {
    key: 'soulstone', kind: 'utility', nameFr: 'Pierre d’âme', nameEn: 'Soulstone',
    icon: 'spell_shadow_soulgem', spellId: 20765, category: 'Résurrection et invocation', scope: 'single_target', importance: 'core',
    effect: 'Un allié peut se relever après sa mort (pierre posée à l’avance, 30 min).',
    providers: [{ class: 'WARLOCK', specs: ALL }],
  },
  {
    key: 'ritual_of_summoning', kind: 'utility', nameFr: 'Rituel d’invocation', nameEn: 'Ritual of Summoning',
    icon: 'spell_shadow_twilight', spellId: 698, category: 'Résurrection et invocation', scope: 'single_target', importance: 'useful',
    effect: 'Invoque un membre du groupe (le démoniste et 2 joueurs cliquent le portail).',
    providers: [{ class: 'WARLOCK', specs: ALL }],
  },
  {
    key: 'healthstone', kind: 'utility', nameFr: 'Pierre de soins', nameEn: 'Healthstone',
    icon: 'inv_stone_04', spellId: 11730, category: 'Résurrection et invocation', scope: 'raid', importance: 'useful',
    effect: 'Pierres de soins pour le raid : rend 1 440 PV, recharge séparée des potions.',
    providers: [{ class: 'WARLOCK', specs: ALL }],
  },

  // ---------------------------------------------------------------- utilitaires: peur
  {
    key: 'fear_ward', kind: 'utility', nameFr: 'Gardien de peur', nameEn: 'Fear Ward',
    icon: 'spell_holy_excorcism', spellId: 6346, category: 'Peur et contrôle', scope: 'single_target', importance: 'useful',
    effect: 'Protège une cible de la prochaine peur, 3 min (recharge 3 min). Tous les prêtres dans Forever.',
    providers: [{ class: 'PRIEST', specs: ALL }],
  },
  {
    key: 'tremor_totem', kind: 'utility', nameFr: 'Totem de Séisme', nameEn: 'Tremor Totem',
    icon: 'spell_nature_tremortotem', spellId: 8143, category: 'Peur et contrôle', scope: 'party', importance: 'useful',
    slot: 'totem_earth',
    effect: 'Retire peur, charme et sommeil au groupe à 30 m, 5 min.',
    providers: [{ class: 'SHAMAN', specs: ALL }],
  },
  {
    key: 'polymorph', kind: 'utility', nameFr: 'Métamorphose', nameEn: 'Polymorph',
    icon: 'spell_nature_polymorph', spellId: 12826, category: 'Peur et contrôle', scope: 'enemy', importance: 'niche',
    effect: 'Contrôle une bête ou un humanoïde jusqu’à 50 s.',
    providers: [{ class: 'MAGE', specs: ALL }],
  },
  {
    key: 'banish', kind: 'utility', nameFr: 'Bannir', nameEn: 'Banish',
    icon: 'spell_shadow_cripple', spellId: 18647, category: 'Peur et contrôle', scope: 'enemy', importance: 'niche',
    effect: 'Contrôle un démon ou un élémentaire jusqu’à 30 s.',
    providers: [{ class: 'WARLOCK', specs: ALL }],
  },
  {
    key: 'shackle_undead', kind: 'utility', nameFr: 'Entraves des morts-vivants', nameEn: 'Shackle Undead',
    icon: 'spell_nature_slow', spellId: 10955, category: 'Peur et contrôle', scope: 'enemy', importance: 'niche',
    effect: 'Contrôle un mort-vivant jusqu’à 50 s.',
    providers: [{ class: 'PRIEST', specs: ALL }],
  },
  {
    key: 'hibernate', kind: 'utility', nameFr: 'Hibernation', nameEn: 'Hibernate',
    icon: 'spell_nature_sleep', spellId: 18658, category: 'Peur et contrôle', scope: 'enemy', importance: 'niche',
    effect: 'Contrôle une bête ou un draconien jusqu’à 40 s.',
    providers: [{ class: 'DRUID', specs: ALL }],
  },
  {
    key: 'freezing_trap', kind: 'utility', nameFr: 'Piège givrant', nameEn: 'Freezing Trap',
    icon: 'spell_frost_chainsofice', spellId: 14311, category: 'Peur et contrôle', scope: 'enemy', importance: 'niche',
    effect: 'Gèle le premier ennemi qui passe, jusqu’à 20 s (utilisable en combat).',
    providers: [{ class: 'HUNTER', specs: ALL }],
  },
]

export const EFFECTS_BY_KEY: Record<string, EffectInfo> = Object.fromEntries(EFFECTS.map((e) => [e.key, e]))

/** Debuffs that only help their own caster in Forever: listed for information, not tracked. */
export const PERSONAL_DEBUFFS_NOTE =
  'Dans Forever, Tissage de l’ombre, Brûlure améliorée, Froid hivernal, Trait de l’ombre amélioré et Courroux naturel ne profitent plus qu’à leur lanceur : inutile de les compter dans la compo.'
