// Default strategy of each raid: what not to forget on each boss, and the assignment lines a
// raid starts with on the "Strat" tab. Officers can rewrite the notes on the site (they are
// stored per instance and win over these) and fill the lines with players for each raid.
//
// Notes use the format of the site's note editor: one point per line, "- " optional, two
// spaces of indentation for a sub-point.
//
// The Barrow Deeps come from Kesslive's video "Week 1 Barrow Deeps easy 5/8"
// (https://youtu.be/h7NFumzqjhs, 2026-12-10): five bosses killed in week 1, the last three
// were behind the door. Spell names stay in English when the French client data did not have
// them yet (build 1.60.1.71139); class spells and potions use their French names.

import type { Role } from '../types.ts'

export interface TaskTemplate {
  label: string
  /** Players of this role come first in the picker. */
  role?: Role
}

export interface BossStrat {
  /** Tanks the boss needs. */
  tanks?: number
  notes: string
  tasks: TaskTemplate[]
}

export interface RaidStratInfo {
  /** Where the default notes come from, shown under them. */
  source: string
  /** Before going in: entrance, keys, general advice. */
  general: string
  bosses: Record<string, BossStrat>
}

const LIST: Record<string, RaidStratInfo> = {
  bd: {
    source: 'Vidéo de Kesslive, semaine 1 (5 boss sur 8)',
    general: `- Entrer par Berceau-de-l’Hiver (ruines de Kel’Theril, 51,47). Par Hyjal, le premier boss est le Puits du chagrin, le plus dur du raid.
- La grotte de Berceau-de-l’Hiver, avant l’entrée, a des mobs plus costauds que ceux du raid.
- Les 3 derniers boss sont derrière une porte : il faut la Brooch of the Wardens (fragments lâchés par les 5 premiers boss) et de la réputation avec Les Guetteurs. En semaine 1, il manquait environ 400 points de réputation à Kess.
- Raid dur pour les tanks, et presque tout se fait avec un seul tank : gardez vos défensifs.
- Le Puits du chagrin est une course au DPS (enrage à 4 minutes).`,
    bosses: {
      chillhowl: {
        tanks: 2,
        notes: `- Debuff qui s’empile sur le tank actif : +2 % de dégâts subis par stack. Il ne part jamais, même avec une immunité.
- Swap des tanks vers 10 stacks. Gros défensifs (Mur protecteur, Dernier rempart, Rempart de templier) gardés pour après 10 stacks.
- Boule de neige : il vise un joueur avant de la lancer, la cible l’esquive. Elle enlève 70 % de la vie si elle touche.
- Il aspire le raid puis lance un Blizzard : tout le monde sort en courant.
- Après le Blizzard, une grande plaque de glace reste au sol : on sort le boss de là. Le tirer sur un côté dès le pull pour garder de la place.
- Des cristaux de glace tombent sous des joueurs, petits dégâts : les soigneurs remontent.
- Le reste est du tank and spank. Avec un DPS faible, les stacks finissent par tuer les tanks.`,
        tasks: [
          { label: 'Tank 1 (ouvre le combat)', role: 'tank' },
          { label: 'Tank 2 (reprend vers 10 stacks)', role: 'tank' },
        ],
      },
      'elder-tangleclaw': {
        tanks: 1,
        notes: `- Un seul tank : l’autre tank fait du DPS.
- Chaîne d’éclairs : distants écartés de 5 m.
- 2 totems à la fois, au hasard : tout le monde change de cible tout de suite, en sorts mono-cible seulement (les AoE ne touchent pas les totems).
- Priorité Feu, Vent, Eau, Terre :
  - Feu : pulse de plus en plus fort. S’il vit trop longtemps, c’est le wipe.
  - Vent : le boss tape de plus en plus vite, le tank sort ses CD.
  - Eau : enferme un joueur dans une bulle. Tuer le totem ne le libère pas, il faut aussi casser la bulle.
  - Terre : élémentaires par 4, pas élites, le tank les ramasse. Tuer le totem les fait disparaître.
- Feu + Eau : bulle sur un mêlée, tout le monde la casse. Bulle sur un soigneur, les distants la cassent et les mêlées restent sur le Feu.
- À 30 % : les 4 totems d’un coup. Feu, Vent, Eau, Terre dans cet ordre, avec CD et consommables. Ne pas sauter l’Eau.
- Ensuite, retour à 2 totems à la fois jusqu’à la fin.`,
        tasks: [
          { label: 'Tank', role: 'tank' },
          { label: 'Cassent les bulles (distants)', role: 'ranged' },
          { label: 'Restent sur le totem de Feu (mêlées)', role: 'melee' },
        ],
      },
      amethrax: {
        tanks: 2,
        notes: `- Tanks marqués rond et carré. Kess l’a fini à un tank à partir de 40 %, mais prenez-en 2.
- Le tank actif dos au mur extérieur. Tout le reste du raid, l’autre tank compris, à l’intérieur de la salle, derrière le boss.
- Geode Pulse deux fois de suite : les cristaux de la salle explosent, debuff de 4 s. Check de soins, on remonte le raid entre les deux.
- Puis il aspire le raid et fait pousser un énorme cristal d’améthyste : on s’en éloigne, il fait des dégâts autour de lui.
- Crystal Break : frontal qui projette le tank à travers la salle, avec un debuff de dégâts subis (environ +20 %). Taunt après chaque coup.
- 3 Crystal Break par cycle : un tank en prend 2, défensif sur le 2e.
- Des taunts ont raté chez Kess : les tanks doivent avoir du toucher.
- On tourne dans la salle à chaque cycle, et on le tue avant qu’elle soit pleine de cristaux.`,
        tasks: [
          { label: 'Tank rond', role: 'tank' },
          { label: 'Tank carré', role: 'tank' },
        ],
      },
      'well-of-sorrow': {
        tanks: 1,
        notes: `- Course au DPS : enrage à 4 minutes, environ 1 million de PV (tué en 3:50 par Kess). Venez avec tout le stuff possible.
- Un seul tank. Il prend des dégâts de Givre : Aura de résistance au Givre, Potion de protection contre le Givre supérieure.
- Power Overwhelming sur 3 joueurs : dégâts, hâte et ressources infinies, mais une pulsation de dégâts autour de soi, plus forte à chaque stack. Tout le monde écarté, distants à 5 m les uns des autres.
- 3 Larmes corrompues apparaissent : un guerrier ou le 2e tank les prend, sinon elles foncent sur les soigneurs.
- Chaque Larme morte laisse une flaque verte : marcher dedans retire les stacks.
- Les 3 premiers debuffés ont chacun leur flaque. On purge quand on n’en peut plus ou quand un soigneur le demande, le tank vers 18-20 stacks. Garder le debuff le plus longtemps possible.
- Pas deux flaques l’une sur l’autre : une purge peut manger les deux.
- Soigneur debuffé : il gère sa flaque seul (laissez-lui en une), son mana infini sert à arroser le raid.
- Sous 30 % : plus de purge. Tous les CD (Souhait mortel…), on reste écartés et on burn.`,
        tasks: [
          { label: 'Tank', role: 'tank' },
          { label: 'Prend les Larmes corrompues' },
          { label: 'Aura de résistance au Givre' },
          { label: 'Appelle les purges', role: 'healer' },
        ],
      },
      khalith: {
        tanks: 1,
        notes: `- Le tank prend la grosse araignée, Broodweaver. Khalith fixe des joueurs tout le combat : attrapé, on finit dans une toile que le raid doit casser.
- Le point clé : Khalith ralentie en permanence (Brise-genou, Poison affaiblissant, Totem de lien terrestre, Horion de givre). Le joueur fixé tourne autour du boss.
- Les deux araignées meurent ensemble : on cleave, Broodweaver a beaucoup plus de PV.
- Salve de poison : Potion de protection contre la Nature supérieure, Totem de purification du poison, dissipations.
- Gros coup sur le tank (« Dreadful… ») toutes les 15-17 s, long à incanter : 5 à 6k. Mot de pouvoir : Bouclier, Bouclier sacré, Potion de Bouclier de pierre supérieure, Rempart de templier, bijoux.
- Le pire : ce coup en même temps que la salve de poison (rare). Environ 5 minutes de combat.`,
        tasks: [
          { label: 'Tank (Broodweaver)', role: 'tank' },
          { label: 'Ralentit Khalith' },
          { label: 'Ralentit Khalith (relais)' },
          { label: 'Dissipe le poison' },
        ],
      },
    },
  },
}

export const STRATS: Readonly<Record<string, RaidStratInfo>> = LIST

/** Default notes of a section ("general" or a boss key) of an instance, '' when there are none. */
export function defaultNotes(instance: string, section: string): string {
  const info = Object.hasOwn(LIST, instance) ? LIST[instance] : undefined
  if (!info) return ''
  if (section === 'general') return info.general
  return Object.hasOwn(info.bosses, section) ? (info.bosses[section]?.notes ?? '') : ''
}

/** Default assignment lines of a boss, with nobody in them. */
export function defaultTasks(instance: string, bossKey: string): TaskTemplate[] {
  const info = Object.hasOwn(LIST, instance) ? LIST[instance] : undefined
  return info && Object.hasOwn(info.bosses, bossKey) ? (info.bosses[bossKey]?.tasks ?? []) : []
}

export function bossStrat(instance: string, bossKey: string): BossStrat | null {
  const info = Object.hasOwn(LIST, instance) ? LIST[instance] : undefined
  return info && Object.hasOwn(info.bosses, bossKey) ? (info.bosses[bossKey] ?? null) : null
}
