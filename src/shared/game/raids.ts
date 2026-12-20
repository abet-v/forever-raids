// Raids of WoW Forever (research of 2026-11-29: Blizzard raid overview, client DB2 build
// 1.60.1.71139, Icy Veins). Sizes are fixed: no flex, no Heroic. The first tier opened on
// 2026-12-09. Boss order is the order the site shows everywhere (strategy tab, report, loot).
// The Barrow Deeps follow the kill order of Kesslive's week-1 video ("Week 1 Barrow Deeps easy
// 5/8", entering from Winterspring), then his guide to the three bosses behind the door ("Barrow
// Deeps Last 3 Raid Guide/Commentary"): Ravus and Darlissa, Del'lynar, then Sonya.
// Hyjal Summit follows Jampanos's guide (<Progress>, video and Mobalytics guides of 2026-12-13):
// Bandalar, then three wings the raid takes in any order, then the staircase to the last three.
// Other raids follow the client's Legacy challenge: Forever has no dungeon journal.

export interface BossInfo {
  key: string
  nameFr: string
  nameEn: string
  /** Final boss of the instance, when known. */
  final?: boolean
  /** Part of the instance the boss is in, when its paths branch (Hyjal's wings). */
  wing?: string
  /**
   * Other names the game gives the fight, in French and English: the encounter's name (what
   * the add-on records at the kill) when it is not the boss's.
   */
  aliases?: string[]
}

export interface RaidInfo {
  key: string
  nameFr: string
  nameEn: string
  /** Short label shown on badges. */
  short: string
  /** Player cap. Forever raids are 10, 20 or 40 players. */
  size: number
  /** open: in the game (possibly from opensAt). upcoming: announced, no date. custom: free-form event. */
  availability: 'open' | 'upcoming' | 'custom'
  /** A dungeon run as a raid group (UBRS): not offered in the raid preferences. */
  dungeon?: boolean
  /** ISO date the raid opens, when it is in the future. */
  opensAt?: string
  bosses: BossInfo[]
  /** Wowhead icon name used as the raid's picture. */
  icon: string
  /** Rough composition guideline (min, max) for the role counters. */
  roleTargets?: { tank: [number, number]; healer: [number, number] }
  /** Short French notes shown on the raid page. */
  notes?: string[]
  /**
   * A way that stays shut until the raid has done or got something (a key, a reputation, other
   * bosses), before a boss: a few words for the boss order, a sentence for the strategy tab.
   */
  gate?: { beforeBoss: string; short: string; label: string }
}

// Hyjal's wings, under the names of the guides: the French client's names are not known yet.
const VERDANT = 'Verdant Labyrinth (milieu)'
const PEAKS = 'Southern Peaks (droite)'
const UNDERGROVE = 'Undergrove'

const LIST: RaidInfo[] = [
  {
    key: 'bd',
    nameFr: 'Profondeurs des Saisons',
    nameEn: 'The Barrow Deeps',
    short: 'Profondeurs',
    size: 10,
    availability: 'open',
    opensAt: '2026-12-09',
    icon: 'inv_misc_root_01',
    roleTargets: { tank: [2, 2], healer: [2, 3] },
    notes: [
      'Raid à 10 sous le mont Hyjal. Entrée conseillée : Berceau-de-l’Hiver (ruines de Kel’Theril). Par Hyjal, le premier boss est le Puits du chagrin, le plus dur.',
      'Les 3 derniers boss sont derrière une porte : il faut la Brooch of the Wardens (fragments des 5 premiers boss) et de la réputation avec Les Guetteurs.',
    ],
    gate: {
      beforeBoss: 'ravus-and-darlissa',
      short: 'Porte scellée',
      label: 'Porte scellée : Brooch of the Wardens (fragments des 5 premiers boss) et réputation avec Les Guetteurs',
    },
    bosses: [
      { key: 'chillhowl', nameFr: 'Froidhurle', nameEn: 'Chillhowl' },
      { key: 'elder-tangleclaw', nameFr: 'Ancien Griffe-nouée', nameEn: 'Elder Tangleclaw' },
      { key: 'amethrax', nameFr: 'Améthrax', nameEn: 'Amethrax' },
      { key: 'well-of-sorrow', nameFr: 'Puits du chagrin', nameEn: 'Well of Sorrow' },
      { key: 'khalith', nameFr: 'Khalith la Tisseffroi', nameEn: 'Khalith the Dreadspinner' },
      {
        key: 'ravus-and-darlissa',
        nameFr: 'Ravus et Darlissa',
        nameEn: 'Ravus and Darlissa',
        // DungeonEncounter 3485 (build 1.60.1.71427).
        aliases: ['Tourment des Sayaads', 'Torment of the Sayaad'],
      },
      { key: 'dellynar-songwood', nameFr: 'Del’lynar Chantebois', nameEn: "Del'lynar Songwood" },
      { key: 'sonya-darkhallow', nameFr: 'Sonya Sanctombre', nameEn: 'Sonya Darkhallow', final: true },
    ],
  },
  {
    key: 'hs',
    nameFr: 'Sommet d’Hyjal',
    nameEn: 'Hyjal Summit',
    short: 'Hyjal',
    size: 20,
    availability: 'open',
    opensAt: '2026-12-09',
    icon: 'spell_nature_natureguardian',
    roleTargets: { tank: [2, 3], healer: [4, 6] },
    notes: [
      'Raid à 20 : Bandalar à l’entrée, puis 3 ailes dans l’ordre qu’on veut. Quand les 3 ailes sont finies, un escalier s’ouvre sous la plateforme de l’entrée vers les 3 derniers boss.',
      'Prenez un chasseur : le livre de Tir tranquillisant tombe dans le raid et sert au Conseil des Épines.',
    ],
    gate: {
      beforeBoss: 'council-of-thorns',
      short: 'Escalier : les 3 ailes finies',
      label: 'L’escalier sous la plateforme de l’entrée s’ouvre quand les 3 ailes sont finies',
    },
    bosses: [
      { key: 'bandalar', nameFr: 'Bandalar', nameEn: 'Bandalar' },
      { key: 'ancient-of-decay', nameFr: 'Ancien de la putréfaction', nameEn: 'Ancient of Decay', wing: VERDANT },
      { key: 'time-lost-battalion', nameFr: 'Bataillon perdu dans le temps', nameEn: 'Time-Lost Battalion', wing: VERDANT },
      { key: 'sylvestris-dusksong', nameFr: 'Sylvestris Chandelaube', nameEn: 'Sylvestris Dusksong', wing: VERDANT },
      { key: 'anara-chillwind', nameFr: 'Anara Noroît', nameEn: 'Anara Chillwind', wing: PEAKS },
      { key: 'elder-minderel', nameFr: 'Ancien Minderel', nameEn: 'Elder Minderel', wing: PEAKS },
      { key: 'tracker-stillwind', nameFr: 'Pisteur Mortebrise', nameEn: 'Tracker Stillwind', wing: PEAKS },
      { key: 'old-gloomlurker', nameFr: 'Vieux Sombrerôdeur', nameEn: 'Old Gloomlurker', wing: UNDERGROVE },
      { key: 'gharalis', nameFr: 'Gharalis l’Abyssal', nameEn: 'Gharalis the Abyssal', wing: UNDERGROVE },
      { key: 'kathris', nameFr: 'Kathris la Hantée', nameEn: 'Kathris the Haunted', wing: UNDERGROVE },
      { key: 'council-of-thorns', nameFr: 'Conseil des Épines', nameEn: 'Council of Thorns' },
      { key: 'nythus', nameFr: 'Nythus le Ligerêve', nameEn: 'Nythus the Dreambound' },
      { key: 'the-wild-king', nameFr: 'Le roi sauvage', nameEn: 'The Wild King', final: true },
    ],
  },
  {
    key: 'ony',
    nameFr: 'Repaire d’Onyxia',
    nameEn: "Onyxia's Lair",
    short: 'Onyxia',
    size: 40,
    availability: 'open',
    opensAt: '2026-12-09',
    icon: 'inv_misc_head_dragon_01',
    roleTargets: { tank: [2, 4], healer: [8, 12] },
    notes: [
      'Chaque joueur doit avoir l’Amulette de Feu-draconique dans ses sacs.',
      'Combat en trois phases : prévoir de la résistance au Feu.',
    ],
    bosses: [{ key: 'onyxia', nameFr: 'Onyxia', nameEn: 'Onyxia', final: true }],
  },
  // Upper Blackrock Spire, added 2026-12-09: a 10-player dungeon of map 229 (Blackrock Spire).
  // Names from the client (GroupFinderActivity, and DungeonEncounter for the bosses whose kill the
  // game reports: Emberseer, Rend, the Beast, Drakkisath, Valthalak), Wowhead for the others.
  {
    key: 'ubrs',
    nameFr: 'Sommet du pic Rochenoire',
    nameEn: 'Upper Blackrock Spire',
    short: 'UBRS',
    size: 10,
    availability: 'open',
    dungeon: true,
    icon: 'achievement_boss_generaldrakkisath',
    roleTargets: { tank: [1, 2], healer: [2, 3] },
    notes: [
      'Donjon à 10 du pic Rochenoire. L’add-on de butin demande un groupe de raid en « Maître du butin ».',
      'Le jeu ne signale pas la mort de Solakar, Jed et Goraluk. Leur butin arrive sous le boss précédent ou sans boss, à corriger dans l’onglet Butin.',
    ],
    bosses: [
      { key: 'emberseer', nameFr: 'Pyrogarde Prophète ardent', nameEn: 'Pyroguard Emberseer' },
      { key: 'solakar', nameFr: 'Solakar Voluteflamme', nameEn: 'Solakar Flamewreath' },
      { key: 'jed', nameFr: 'Jed Guette-runes', nameEn: 'Jed Runewatcher' },
      { key: 'goraluk', nameFr: 'Goraluk Brisenclume', nameEn: 'Goraluk Anvilcrack' },
      { key: 'rend', nameFr: 'Chef de guerre Rend Main-noire', nameEn: 'Warchief Rend Blackhand' },
      { key: 'the-beast', nameFr: 'La Bête', nameEn: 'The Beast' },
      { key: 'drakkisath', nameFr: 'Général Drakkisath', nameEn: 'General Drakkisath', final: true },
      { key: 'valthalak', nameFr: 'Seigneur Valthalak', nameEn: 'Lord Valthalak' },
    ],
  },
  {
    key: 'mc',
    nameFr: 'Cœur du Magma',
    nameEn: 'Molten Core',
    short: 'MC',
    size: 40,
    availability: 'upcoming',
    icon: 'spell_fire_incinerate',
    roleTargets: { tank: [3, 5], healer: [10, 13] },
    notes: ['Annoncé en version remaniée, sans date ni taille confirmées. Liste de boss de Classic, à revoir à la sortie.'],
    bosses: [
      { key: 'lucifron', nameFr: 'Lucifron', nameEn: 'Lucifron' },
      { key: 'magmadar', nameFr: 'Magmadar', nameEn: 'Magmadar' },
      { key: 'gehennas', nameFr: 'Gehennas', nameEn: 'Gehennas' },
      { key: 'garr', nameFr: 'Garr', nameEn: 'Garr' },
      { key: 'shazzrah', nameFr: 'Shazzrah', nameEn: 'Shazzrah' },
      { key: 'baron-geddon', nameFr: 'Baron Geddon', nameEn: 'Baron Geddon' },
      { key: 'sulfuron', nameFr: 'Messager de Sulfuron', nameEn: 'Sulfuron Harbinger' },
      { key: 'golemagg', nameFr: 'Golemagg l’Incinérateur', nameEn: 'Golemagg the Incinerator' },
      { key: 'majordomo', nameFr: 'Chambellan Executus', nameEn: 'Majordomo Executus' },
      { key: 'ragnaros', nameFr: 'Ragnaros', nameEn: 'Ragnaros', final: true },
    ],
  },
  {
    key: 'other',
    nameFr: 'Autre sortie',
    nameEn: 'Other',
    short: 'Autre',
    size: 40,
    availability: 'custom',
    icon: 'inv_misc_questionmark',
    bosses: [],
  },
]

export const RAIDS: Record<string, RaidInfo> = Object.fromEntries(LIST.map((r) => [r.key, r]))
export const RAID_LIST: readonly RaidInfo[] = LIST

export function isRaidKey(v: unknown): v is string {
  return typeof v === 'string' && Object.hasOwn(RAIDS, v)
}

/** Number of 5-player groups for a raid size (10 → 2, 20 → 4, 40 → 8). */
export function groupCount(size: number): number {
  return Math.max(1, Math.min(8, Math.ceil(size / 5)))
}
