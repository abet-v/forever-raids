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
// The three behind the door come from his "Barrow Deeps Last 3 Raid Guide/Commentary"
// (https://youtu.be/e_F6LZ54XaI, 2026-12-16; he had not killed Sonya yet), checked against
// the first kills on Warcraft Logs that day: spell names from SpellName (frFR, build
// 1.60.1.71427), and the logs win where they disagree with the video (the bombs are Shadow,
// three players are enough on the orb, the ghosts shoot the closest player).
//
// Hyjal Summit comes from Jampanos's guide for <Progress>: the video "Hyjal Summit COMPLETE
// Raid Guide" (https://youtu.be/de8iFcsMWbM) and the written guides linked from it
// (mobalytics.gg/wow-forever/hyjal-summit-raid, updated 2026-12-13), which win where the two
// disagree. Spell names are the French client's (SpellName, build 1.60.1.71346, and the
// guild's Warcraft Logs report for the Time-Lost Battalion); the ones the client does not have
// yet stay in English, as do NPCs whose French name nobody has seen.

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
    source: 'Vidéos de Kesslive : semaine 1, puis les 3 derniers boss',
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
      'ravus-and-darlissa': {
        tanks: 2,
        notes: `- En jeu, la rencontre s’appelle Tourment des Sayaads.
- Avant, dans la prison, 2 mini-boss :
  - Oghma (centaure) : sortir tout de suite de son Ouragan (zone de Nature qui ralentit). Interrompre Tranquillité, son soin.
  - Ze’flaera (dragon féérique) : Transfert sur un joueur puis Escapade arcanique, des dégâts autour d’elle et 6 s de silence. Ses Éclairs des arcanes s’empilent sur le tank (+10 % de dégâts des Arcanes subis par stack).
  - Les statues de hiboux du trash fixent un rayon sur un joueur (Marque du corbeau) : il l’emmène loin du groupe. Sonya fait pareil.
- Combat de placement à 2 tanks. Ils tapent fort sur les tanks (Capture) : cap de défense si possible.
- 3 soigneurs : Kess l’a tué du premier coup en passant à 3.
- Ils partagent leurs PV (Asservissement éternel) : on tape l’un ou l’autre, pas besoin d’équilibrer.
- Les deux boss loin l’un de l’autre, un de chaque côté de la salle. Trop proches (une dizaine de mètres), ils deviennent rouges : Ivre d’amour, +50 % de vitesse d’attaque, c’est le wipe.
- Les tirer vers le fond de la salle, puis remonter petit à petit pour garder de la place.
- Perte et fracas : un joueur par boss toutes les 30 s (grosse boule rose). Il court au fond, à plus de 15 m de tout le monde : ça explose au bout de 5 s et laisse une flaque d’Ombre pour tout le combat. Ça peut tomber sur un tank.
- Attirance primitive : chaque boss attire un joueur toutes les 41 s, le plus loin de lui d’après Kess. S’il atteint son boss, il meurt.
  - On le libère en le descendant à 50 % de vie. Stun, ralentissement, peur, cécité, pièges. Pas de DoT dessus.
  - Placement : le 3e soigneur le plus loin de Ravus, le démoniste le plus loin de Darlissa. Jamais un tank ni les 2 autres soigneurs (un tank attiré, c’est le wipe).
  - Chasseur : pièges là où les deux attirés se croisent. Aussi Totem de lien terrestre, Choc martial. Bénédiction de liberté après un piège si l’attiré prend une bombe.
  - Le tank peut aussi reculer son boss pour gagner du temps.
  - Après chaque pose de bombes, le joueur le plus loin change : on se replace.
- Nova de passion : 2 s d’incantation, de l’Ombre sur tout le raid, environ toutes les 20 s pour chaque boss.
- Presque tout est en Ombre : Protection contre l’Ombre, Aura de résistance à l’Ombre.
- 2 objets, dont du set.`,
        tasks: [
          { label: 'Tank Ravus', role: 'tank' },
          { label: 'Tank Darlissa', role: 'tank' },
          { label: 'Le plus loin de Ravus, pour être attiré (3e soigneur)', role: 'healer' },
          { label: 'Le plus loin de Darlissa, pour être attiré (démoniste)', role: 'ranged' },
          { label: 'Pièges et CC là où les attirés se croisent', role: 'ranged' },
          { label: 'Aura de résistance à l’Ombre' },
        ],
      },
      'dellynar-songwood': {
        tanks: 2,
        notes: `- Le plus simple de la prison : on danse, et on fait 2 groupes avec chacun un tank.
- Au pull, 4 images apparaissent et se téléportent sur des joueurs : Cascade des arcanes pendant 24 s, à 8 m autour d’elles. On s’en éloigne. On ne peut pas les taper.
- Orbe arcanique, la seule vraie mécanique : elle part vers le tank et explose sur lui, avec des dégâts sur tout le raid.
  - Chaque joueur qu’elle traverse l’affaiblit : 3 joueurs suffisent pour le minimum, mettez-en 4.
  - Le groupe du tank se place entre le boss et lui. Le tank recule un peu pour que l’orbe traverse le groupe avant de le toucher.
  - Vulnérabilité aux arcanes : +500 % de dégâts de l’orbe pendant 30 s pour ceux qu’elle a touchés. Les groupes alternent : groupe 1 avec le tank 1, groupe 2 avec le tank 2, et swap des tanks à chaque orbe.
  - Le groupe suivant attend déjà sur sa marque (rond et carré chez Kess).
- Après chaque 2e orbe, Avancée inexorable : le boss part contre un mur et la salle se remplit d’explosions pendant 8 s. Tout le monde court au mur d’en face.
- Puis les images reviennent sur le raid : on se déplace tous ensemble du même côté (Kess : à droite), pour que personne ne se fasse couper. On ne reste pas dans les flaques (Mana débordant).
- Tempête runique : un joueur prend un gros DoT pendant 12 s, qui touche aussi tout le monde à 5 m de lui. Il s’écarte, on le soigne en priorité.
- Vers 9 % : Arrêt du temps (tout le raid assommé), il ouvre un portail et s’en va. C’est la fin du combat.`,
        tasks: [
          { label: 'Tank 1 (orbes du groupe 1)', role: 'tank' },
          { label: 'Tank 2 (orbes du groupe 2)', role: 'tank' },
          { label: 'Prennent l’orbe avec le tank 1 (3 ou 4 joueurs)' },
          { label: 'Prennent l’orbe avec le tank 2 (3 ou 4 joueurs)' },
          { label: 'Annonce les orbes et le mur' },
        ],
      },
      'sonya-darkhallow': {
        tanks: 2,
        notes: `- Kess ne l’a pas tuée : ses essais, croisés avec les premiers kills (environ 5 min).
- Distants écartés sur le bord de la salle, mêlées sur le boss, tanks vers le bord.
- Coup de pied énergique sur le tank, puis Attaque d’ombre : −95 % d’armure et des dégâts d’Ombre pendant 14 s. Swap à chaque fois, sinon le tank meurt. Elle peut être esquivée ou bloquée.
- Transfert puis Éventail de couteaux : des dégâts autour d’elle et un saignement de 15 s. Rester écartés.
- À 75 %, 50 % et 25 % : Ombres enveloppantes, le noir pendant 22 s.
  - Tout le monde collé au même endroit, loin des piliers et des murs.
  - Ses pièges se voient mal au début, avant que la rune s’allume. Ils immobilisent : avec le Barrage d’ombre qui suit, c’est la mort.
  - Dans le noir, tout le monde prend des dégâts (Ombres croissantes) : on soigne en continu.
  - Barrage d’ombre, 3 fois : elle se téléporte dans le groupe et incante 3 s. On avance tout de suite le long du bord, puis on s’arrête. L’explosion et la flaque derrière tuent : pas un GCD de trop.
- Après le 1er noir, les statues de hiboux fixent un rayon sur un joueur (Marque du corbeau), environ toutes les 25 s. Il l’emmène loin du raid sans passer sur les autres. Après le 2e noir : 2 rayons.
- Vers 20 %, après le 3e noir : l’Avatar de la vengeance arrive. On joue au centre de la salle, toujours écartés.
  - Tant qu’il vit, Sonya ne prend presque rien (−99 %) : tout le monde sur l’Avatar.
  - Il frappe fort en Ombre et se stun : stuns en chaîne pour soulager les tanks. Les swaps sur Sonya continuent.
  - Ses esprits violets (on ne peut pas les taper) tirent des Sphères d’ombre sur le joueur le plus proche, souvent le tank de l’Avatar. Les autres restent loin d’eux.
  - Avatar mort : Assimiler, Sonya est assommée 10 s et prend +15 % de dégâts. Tous les CD.
- Beaucoup d’Ombre : Protection contre l’Ombre, Aura de résistance à l’Ombre.
- Rez buggé dans sa salle (en combat en permanence, cibles invalides) : descendre l’escalier et sortir de la salle pour rez, boire et rebuff.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (swap à chaque Attaque d’ombre)', role: 'tank' },
          { label: 'Stuns sur l’Avatar' },
          { label: 'Aura de résistance à l’Ombre' },
        ],
      },
    },
  },
  hs: {
    source: 'Guide de Jampanos (Progress) : vidéo et guides Mobalytics du 13/12',
    general: `- 13 boss. Bandalar à l’entrée, puis 3 ailes dans l’ordre qu’on veut. Quand les 3 sont finies, un escalier s’ouvre sous la plateforme de l’entrée vers le Conseil des Épines, Nythus et le Roi sauvage.
- L’ordre ici est celui du guide : le milieu (Verdant Labyrinth), la droite (Southern Peaks), puis l’Undergrove.
- Compo : 2 tanks, plus 2 DPS avec une spé tank pour le Conseil des Épines (ou un démoniste costaud en endurance pour Dame Chantétoile). 4 à 5 soigneurs, le reste en DPS.
- Prêtres et druides sont les meilleurs soigneurs ici : les dégâts de raid sont surtout des DoT, et ils soignent en bougeant. Chamans et paladins dépendent plus de leur placement.
- Au moins un de chaque classe : idéalement 2 paladins, 1 druide équilibre ou farouche, 2 à 4 chamans pour leurs totems.
- Un chasseur obligatoire : le livre de Tir tranquillisant tombe ici (Pisteur Mortebrise) et sert au Conseil des Épines. S’il manque des chamans, son Aspect de la nature remplace le Totem de résistance à la Nature.
- Beaucoup de dégâts de Nature, surtout sur le Roi sauvage : Totem de résistance à la Nature ou Aspect de la nature, bijoux de résistance à la Nature, Potion de résistance à la magie (sur Forever, elle se cumule avec le reste).`,
    bosses: {
      bandalar: {
        tanks: 2,
        notes: `- Le tank principal le tourne dos au raid : Wild Slash est un frontal de Nature sur tous ceux qui sont devant.
- Mêlées et soigneurs groupés derrière le boss, distants un peu plus loin, tous dans l’axe.
- Force de la nature : des tréants foncent sur le raid. Le 2e tank les ramasse et les pose sous le boss sans passer devant, puis tout le monde les tue en AoE.
- Les soigneurs restent avec les mêlées : ce sont eux qui prennent l’aggro des tréants au début.
- Sarments sur 5 joueurs (9 s) : dissiper vite (Épuration, Dissipation de la magie), Heaven’s Wrath arrive toujours juste après.
- Heaven’s Wrath : 3 joueurs marqués sortent du raid en moins de 6 s, sinon ils explosent sur les autres (10 m). Chacun sort de son côté.`,
        tasks: [
          { label: 'Tank (dos au raid)', role: 'tank' },
          { label: 'Tank des tréants', role: 'tank' },
          { label: 'Dissipe les Sarments', role: 'healer' },
        ],
      },
      'ancient-of-decay': {
        tanks: 2,
        notes: `- Raid groupé en ligne derrière le boss. Le tank le prend là où il est et le tourne vers le mur, jamais vers le raid.
- Mycosis (debuff à icône de champignon) sur 3 joueurs à la fois, avec de gros dégâts : ils sortent du raid vers la gauche (sens antihoraire). Un seul joueur désigné les guérit une fois dehors.
- Jamais de dissipation au hasard : chaque guérison laisse un tapis de petits champignons rouges, et marcher dedans redonne Mycosis. Attention en sortant et en revenant.
- Chaque guérison donne aussi Spore-Scarred (+20 % de dégâts de Nature subis, permanent, cumulable). Avec des Mycosis bien posées, ça reste bas.
- Putréfaction (canalisation de 8 s) : de gros champignons poussent sous les joueurs puis explosent. Le raid se déplace ensemble vers la droite (sens horaire), quelques pas par seconde suffisent.
- Ensuite, on recommence les Mycosis au nouvel endroit : le côté gauche est propre.
- Rotting Breath : frontal sur le tank, −25 % de soins reçus par stack. Swap à 2 stacks.
- Un tank qui a Mycosis va lui aussi la poser du bon côté.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (swap à 2 stacks)', role: 'tank' },
          { label: 'Guérit Mycosis (le seul à dissiper)', role: 'healer' },
        ],
      },
      'time-lost-battalion': {
        tanks: 2,
        notes: `- 3 boss l’un après l’autre : Vaelorian, Basaltus, Astraea. Quand le boss actif passe sous 50 %, le suivant arrive. L’ancien quitte le combat à 35 % : on le tape jusque-là.
- Après un tour complet (Vaelorian revient quand Astraea passe sous 50 %), un boss n’arrive qu’à la mort du précédent : plus jamais 2 boss à la fois.
- Un tank prêt à chaque arrivée : un boss sans tank va droit sur un soigneur. Personne sur les points d’arrivée des boss.
- De petits adds apparaissent tout le combat : on les tue tout de suite, surtout les mêlées.
- Vaelorian : tiré vers l’entrée, raid bien écarté.
  - Marque du chaos sur le tank : du Gangrefeu au sol chaque seconde. Le tank bouge le long des bords. Swap possible, pas obligatoire.
  - Étincelle de gangrefeu sur 6 joueurs : dissiper (Magie) le plus vite possible.
  - Métamorphose puis Attaque chaotique (10 m autour d’un joueur) : rester écartés, gros dégâts de raid.
- Basaltus : très rapide, il tue un soigneur en un coup. Le 2e tank le prend dès son arrivée.
  - Lancer de rocher : il se tourne vers un joueur puis lance un rocher qui roule. Dès qu’il regarde vers vous, courez sur le côté. Un rocher tue.
  - Vague d’avalanche : projette tout le raid en l’air, un peu plus fort à chaque fois. On décurse la Malédiction des montagnes.
- Astraea : le tank libre la prend à son arrivée.
  - Lacération phasique : des stacks sur le tank, et chaque stack explose sur tout le raid (13 % de la vie par stack). Swap à 2 stacks.
  - Floraison des arcanes : le joueur ciblé sort et va exploser loin du raid, sinon il laisse une flaque.
  - Égide prismatique : un bouclier, et tant qu’il tient elle fait très mal au raid. Tout le monde le casse en priorité.
- Nos 16 wipes du 13/12 : surtout les rochers sur des joueurs groupés, les boss arrivés ou revenus sans tank, et l’Égide pas cassée à temps.`,
        tasks: [
          { label: 'Tank Vaelorian, puis Astraea', role: 'tank' },
          { label: 'Tank Basaltus (prêt à son arrivée)', role: 'tank' },
          { label: 'Dissipe Étincelle de gangrefeu', role: 'healer' },
        ],
      },
      'sylvestris-dusksong': {
        tanks: 2,
        notes: `- 3 phases. Phase 1 (100 à 75 %) : Sylvestris seule. Le tank la retourne, son tir fait peu de dégâts et recule à peine.
- Distants et soigneurs écartés autour d’elle, environ 10 m entre chacun, à cause de Ricochet.
- Pluie de flèches : on en sort vite, sans se regrouper en bougeant.
- Phase 2 (75 à 60 %) : Stormwraith atterrit. Sylvestris devient insensible et n’attaque plus. Le 2e tank prend Stormwraith, tout le monde garde sa place.
- Bond tempétueux : il saute sur un joueur, dégâts de Nature autour. Le tank le ramène à sa place.
- Dévastation : malédiction sur 8 joueurs pendant 10 s, à décurser tout de suite. Une seule qui expire tue son joueur.
- Phase 3 (sous 60 %, 50 % dans la vidéo) : les deux sont actifs, un tank chacun, et l’Aura de foudre de Stormwraith touche les mêlées. Mêmes mécaniques, beaucoup plus de dégâts : rester écartés tout le temps.
- Presque tout vise les distants : les mêlées n’ont qu’à taper. Soigneurs vers le milieu pour couvrir tout le raid.`,
        tasks: [
          { label: 'Tank Sylvestris', role: 'tank' },
          { label: 'Tank Stormwraith', role: 'tank' },
          { label: 'Décursent Dévastation' },
        ],
      },
      'anara-chillwind': {
        tanks: 2,
        notes: `- Anara au bord du cercle intérieur, tournée vers l’intérieur. Raid groupé en ligne derrière elle.
- Feu de la lune ou Feu ombreux sur le tank (1,5 s d’incantation) : le tank part à 20 m dès le début de l’incantation, l’autre tank taunt. Un dissipeur dédié le dissipe là-bas (explosion de 20 m).
- Le tank ne va pas plus loin : il doit rester à portée de dissipation, sauf s’il est paladin.
- Phase lunaire : Marque lunaire sur 6 joueurs. Ils partent vers la gauche (sens horaire) et se font dissiper hors du raid. Chaque dissipation laisse un Effondrement d’étoile (dégâts, ralentissement). Le DoT est plus dangereux que l’étoile : vite sortir, vite dissiper.
- Après les Météores, tout le raid tourne vers la droite (sens antihoraire) le long du cercle. Bougez large : un joueur mal placé fait tomber une étoile au mauvais endroit.
- Cascade lunaire : remonter la vie du raid et se rapprocher du boss, sans étoile derrière soi. 3 projections, puis phase ombreuse.
- Phase ombreuse : plus de Météores. Marque ombreuse sur 3 joueurs, et leurs Trous noirs aspirent et tuent au contact. Dissiper sans couper le chemin des autres, sortir des trous noirs tout de suite. Le raid se décale un peu à chaque marque.
- Singularité : elle se téléporte au centre. Personne au milieu à la fin de l’incantation. Gros dégâts, puis retour en phase lunaire.
- Ce retour est le pire moment (Singularité et nouvelles Marques lunaires) : Pierres de soins, Potions de soins majeures et dissipations rapides.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (taunt sur Feu de la lune ou Feu ombreux)', role: 'tank' },
          { label: 'Dissipe le tank', role: 'healer' },
          { label: 'Dissipent les marques', role: 'healer' },
        ],
      },
      'elder-minderel': {
        tanks: 2,
        notes: `- Phase 1 : l’Ancien est insensible et passif. Une Chasseresse apparaît de chaque côté : les tanks les tiennent à 30 m l’une de l’autre, sinon Force de la lune les renforce.
- On sort des Rayons lucides.
- On descend la Chasseresse de gauche à 50 % : elle lance Rage lunaire (5 s), une énorme AoE autour d’elle. On change tout de suite pour l’autre, et ainsi de suite. Les mêlées ne restent jamais dans la Rage lunaire.
- Les sentinelles ont peu de vie : on les tue dès qu’elles arrivent au raid.
- Druides de la Serre : les distants les tuent vite, ils abîment Ala’ro.
- Druide de la Griffe : très dangereux. Un joueur désigné le kite avec des ralentissements dès qu’il apparaît, puis le raid le tue quand il a assez de menace. Les tanks ne le prennent pas. Autre option : une chaîne d’étourdissements et tout le monde dessus.
- Soigner Ala’ro à 100 % lance la phase 2 : c’est vous qui choisissez le moment. Attendre que les 2 Chasseresses soient mortes. Les soigneurs qui ont du temps soignent Ala’ro.
- Phase 2 : l’Ancien est actif. Ala’ro l’étourdit régulièrement pendant 10 s, lui et les adds (Cristallisation).
- Les adds continuent, et les druides de la Serre viennent taper le raid : le 2e tank ramasse ce qui arrive.
- Cyclone : sortir de la direction où le boss regarde, puis déplacer le boss pour ne pas être sur le chemin du retour.
- Lucioles sur le tank : armure très réduite, l’autre tank taunt.
- Éclat lunaire : on soigne, en priorité ceux qui l’ont. Affliction prismatique : décurser au plus vite.`,
        tasks: [
          { label: 'Tank Chasseresse de gauche', role: 'tank' },
          { label: 'Tank Chasseresse de droite', role: 'tank' },
          { label: 'Kite le Druide de la Griffe (ralentissements)' },
          { label: 'Décurse Affliction prismatique' },
        ],
      },
      'tracker-stillwind': {
        tanks: 2,
        notes: `- Tout le raid serré autour du boss, jamais du côté du tank actif : un pas de côté suffit pour esquiver Flèches multiples.
- Il alterne Armes embrasées et Armes givrées (buff visible sur lui) :
  - Armes embrasées : Lame ardente frappe aussi autour du tank, même si l’infobulle ne le dit pas. Le tank ne se rapproche jamais du raid, surtout après Flèches multiples.
  - Armes givrées : Lame glaciale empile du Givre et ralentit, Perce-armure retire 75 % d’armure pendant 15 s. Swap des tanks sur Perce-armure.
- Flèche givrante : des pièges sous 3 joueurs, armés au bout de 3 s (6 s d’étourdissement). Tout le raid se décale ensemble, le tank en premier.
- Vent hurlant : il pousse le raid vers un bord. Rester vers le milieu de l’arène et courir contre le vent. Ou se mettre dans la zone de givre d’un piège déclenché exprès : elle supprime presque toute la poussée.
- Saignements sur 6 joueurs, Frisson mordant en continu, gros dégâts sur le tank : beaucoup de soins. Il s’enrage vers 15 %.
- Pas compliqué, mais il faut de la précision et beaucoup de soins : un DPS peut passer soigneur.
- Il doit lâcher le livre de Tir tranquillisant : à donner à un chasseur, pour le Conseil des Épines.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (swap sur Perce-armure)', role: 'tank' },
        ],
      },
      'old-gloomlurker': {
        tanks: 2,
        notes: `- Vision limitée à 24 m : on se parle.
- Le boss et le Foglurker patrouillent camouflés : les tanks les prennent vite au pull, un non-tank meurt facilement.
- Si personne n’a pris le Foglurker, le 2e tank va le chercher et le ramène au boss. Personne ne tape le Foglurker.
- Les 2 tanks 1er et 2e sur la menace du boss : Coup mélancolique repousse sa cible et remet sa menace à zéro.
- Implorer les brumes, 30 s après le pull puis toutes les 40 à 45 s : un Mist-Forgotten Horror apparaît quelque part et canalise des dégâts sur tout le raid. Dès l’incantation, le raid s’écarte tout autour du boss pour le trouver et le tuer vite.
- Le boss ne doit jamais être à moins de 30 m de l’Horror : Brouillard de rénovation soigne les adds près de lui.
- Autre façon (guide écrit) : Coup mélancolique semble buggé et ne remet pas la menace à zéro. Un seul tank sur le boss, et le 2e prend le Foglurker plus tard et protège les DPS qui cherchent l’Horror.`,
        tasks: [
          { label: 'Tank Vieux Sombrerôdeur', role: 'tank' },
          { label: 'Tank Foglurker (le cherche au pull)', role: 'tank' },
        ],
      },
      gharalis: {
        tanks: 2,
        notes: `- Pas ciblable au début : ramasser 3 Perles d’Élune dans l’eau autour de la plateforme pour le lancer.
- Le tank l’emmène au bord de la plateforme. Distants écartés, mêlées groupées derrière lui sans se coller. Pas de flaques d’acide au centre au début.
- Crachat putride (vers 9 s, puis toutes les 15 à 20 s) : 3 projectiles et des flaques d’acide pour 40 s. Le tank déplace le boss si les flaques gênent, sinon il bouge peu.
- Cri bouillant : dégâts sur tout le raid et DoT de 30 s, juste après le 1er Crachat puis à chaque fin du DoT. Les druides et prêtres soigneurs sont rois ici.
- Miasme nauséabond (3 joueurs, toutes les 15 à 20 s) : dégâts sur soi et ses voisins, ralentissement. On saute dans l’eau pour l’enlever, surtout les mêlées.
- Morsure vicieuse sur le tank toutes les 20 s environ (gros coup et saignement) : swap.
- Quand Gharalis meurt, le fantôme de Kathris descend au centre pour 30 s et un tank la prend. Il faut la passer sous 40 % pour finir le combat.
- Sinon, elle rentre dans le corps : Gharalis revient avec Possession instable (+5 % de dégâts infligés, +20 % de dégâts subis), puis Kathris revient à sa mort.
- Deux façons de faire :
  - DPS moyen : garder les CD de plus d’une minute pour le 2e Gharalis, quand il a Possession instable.
  - Gros DPS : tout garder pour le 1er fantôme et finir dessus.
- Pierres de soins et Potions de soins majeures quand Cri bouillant et Miasme se cumulent.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (swap sur Morsure vicieuse)', role: 'tank' },
          { label: 'Ramassent les 3 Perles d’Élune' },
        ],
      },
      kathris: {
        tanks: 2,
        notes: `- Un des combats les plus durs, avec un check de DPS à la fin.
- Trait de dissimulation sur le tank : chaque stack augmente de 100 % les dégâts du suivant. Swap après chaque Trait.
- Cri perçant (2 s, dégâts d’Ombre sur tout le raid et 6 s de silence) : à interrompre à chaque fois, au moins 2 interrupteurs.
- Esprit torturé : malédiction sur 7 joueurs pendant 12 s, à décurser, sinon contrôle mental. Plusieurs décurseurs. Rater les interruptions ou les décurses, c’est le wipe.
- Longe de l’âme à 30, 20 et 10 % : le boss se téléporte au centre et canalise 30 s, avec une Aura de peur de 15 m. Les mêlées tapent à distance max.
- 3 secteurs prévus, un par Longe. Avant chaque Longe, le tank amène le boss 15 à 20 m dans le secteur suivant. On peut retenir le DPS pour choisir le moment.
- Déchirure de l’âme : les joueurs touchés vont dans le secteur, assez près les uns des autres pour que leurs fantasmes apparaissent groupés. Pas collés pour autant : Âme fracturée fait de gros dégâts autour de chacun et laisse une flaque d’Ombre.
- 5 fantasmes à la 1re Longe, 8 à la 2e, 10 à la 3e. Ils marchent vers le boss, et chaque fantasme qui l’atteint met Mal (DoT d’Ombre) sur tout le raid.
- On les laisse se regrouper, puis la Colère divine d’un paladin les étourdit tous.
- On tue les fantasmes des 2 premières Longes. À la 3e, on les fait apparaître le plus loin possible du centre, bien groupés, on les étourdit, et tout le monde tue le boss sous 10 %.
- Astuce : tenir le boss vers 10,5 %, puis le passer sous 10 % pendant Hanter. La 3e Longe attend la fin de la canalisation, ce qui laisse quelques % de plus.
- Garder les CD de DPS pour la fin.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (swap après chaque Trait)', role: 'tank' },
          { label: 'Interrompt Cri perçant (1)' },
          { label: 'Interrompt Cri perçant (2)' },
          { label: 'Décursent Esprit torturé' },
          { label: 'Colère divine sur les fantasmes' },
        ],
      },
      'council-of-thorns': {
        tanks: 4,
        notes: `- 4 boss qui partagent leurs PV : Mave Whisperwind, Baelin Ashleaf, Dame Chantétoile et l’Ancien Sendariel. Chacun a une aura de 20 m (bonus pour le conseil ou malus pour les joueurs) : on les garde écartés, chacun avec son tank, comme sur le schéma du guide.
- Mave : Tranquillité (1,5 s) soigne énormément le conseil, à interrompre à chaque fois. Un guerrier protection la tanke, avec des mages et des chamans en secours (ou un guerrier ou un voleur posté là juste pour ça). Sinon elle tape peu.
- Baelin : il tue les tanks. En Forme de félin redoutable, il empile des saignements et la Fureur du tigre. En Forme d’ours redoutable, il enchaîne les Mutiler : CD du tank. À la fin de l’ours, il est étourdi 10 s.
  - Le chasseur qui a le Tir tranquillisant enlève la Fureur du tigre tout de suite.
  - Il se tanke derrière le pilier : Rugissement surpuissant (+10 % de dégâts pour ses alliés, cumulable) ne touche que ce qui le voit. Le tank reste visible des soigneurs. On a le temps de l’y amener avant le 1er Rugissement.
- Dame Chantétoile : tank classique au contact, ou démoniste tank avec beaucoup d’endurance qui reste hors de son aura. Éclat lunaire sur son tank : dissiper tout de suite, puis le tank sort de la flaque qu’il laisse.
- Essaim d’insectes massif sur 10 joueurs : guérir le poison au plus vite.
- Ancien Sendariel : la cible principale, à cause de Force de la nature (6 tréants par vague, annoncés par un cercle vert sur son tank). Le mieux pour le tanker est un paladin : Consécration n’a pas de limite de cibles.
  - Attendre que le tank ait la menace sur une nouvelle vague avant d’AoE. Gros CD, bijoux et explosifs quand il y en a beaucoup, vers 3 vagues.
  - Peau d’écorce (−75 % de dégâts subis) : s’il y a peu de tréants, les distants changent de boss et les mêlées restent sur les tréants.
- Ouragan sur un joueur : tout le monde en sort tout de suite, tanks compris, même celui de Baelin. Il dure 30 s. S’il tombe sur Sendariel, le raid tourne.
- Soigneurs et distants écartés au milieu de la salle, entre les boss. Chaque soigneur reste d’abord à portée de son tank, les distants mettent des DoT sur plusieurs boss.
- Variante de la course, plus dure : kiter les tréants, avec Sendariel en bas et les 3 autres en haut de la rampe, des ralentissements et un paladin.`,
        tasks: [
          { label: 'Tank Mave (interrompt Tranquillité)', role: 'tank' },
          { label: 'Interrompent Tranquillité (secours)' },
          { label: 'Tank Baelin (derrière le pilier)', role: 'tank' },
          { label: 'Tir tranquillisant sur Baelin', role: 'ranged' },
          { label: 'Tank Dame Chantétoile', role: 'tank' },
          { label: 'Dissipe l’Éclat lunaire sur son tank', role: 'healer' },
          { label: 'Tank Ancien Sendariel (paladin)', role: 'tank' },
          { label: 'Guérissent le poison (Essaim d’insectes)' },
        ],
      },
      nythus: {
        tanks: 2,
        notes: `- Le tank le tourne vers un côté de l’arène. Mêlées et soigneurs groupés de l’autre côté, distants écartés.
- Souffle de décomposition : frontal sur le tank, +60 % de dégâts de Nature subis par stack. Swap à 2 stacks.
- Agonie ligeracine : dégâts de Nature sur tout le raid toutes les 2 s, pendant tout le combat.
- Ronces écrasantes sur 6 joueurs : enracinés, ils sont écrasés à la fin d’une incantation de 20 s. Tout le monde tue les ronces, on peut taper les siennes. Si l’incantation va finir, on les contrôle pour l’arrêter.
- Le tank peut avoir des ronces aussi : les distants l’aident, toujours écartés.
- Foudre d’émeraude : vise un distant et rebondit sur ses voisins. Distants écartés, et les mêlées ne courent pas vers eux.
- À 100 % de mana, Rêve instable : il repousse le raid, puis donne 30 s de régén de mana énorme (+1 000 %) et +15 % de hâte. Les soigneurs vident leur mana.
- Ensuite, Réveil sans rêve : étourdi 10 s et +100 % de dégâts subis. CD de DPS à ce moment. Il lance des Ronces juste avant : on peut les ignorer pour profiter du burst.
- Bug actuel (guide du 13/12) : il ne regagne plus de mana après le 1er Rêve instable. Les soigneurs économisent ensuite.
- Avec ce bug, tout le raid peut se mettre au contact, sauf 3 ou 4 distants qui prennent la Foudre. Si la Foudre se met à toucher les mêlées, on s’écarte comme prévu.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (swap à 2 stacks)', role: 'tank' },
          { label: 'Distants écartés pour la Foudre', role: 'ranged' },
        ],
      },
      'the-wild-king': {
        tanks: 2,
        notes: `- Le combat le plus dur. Phase 1 : 3 formes animales au hasard, 30 s chacune, jamais deux fois la même de suite. Une fois la menace prise, l’amener vers le centre (le plus simple en forme d’araignée).
- Forme d’araignée : raid groupé sur le boss, dissipeurs de poison prêts (Malveillance sur 5 joueurs). À la fin, Tombeau soyeux : 5 cocons sur des joueurs, à détruire en AoE et aux explosifs. Garder les sapeurs pour les araignées après 65 %.
- Forme de corbeau de l’effroi : raid groupé, Totem de séisme posé vers 15 s (Hurlement effroyable fait fuir 5 joueurs, ça se dissipe aussi). Lacération redoutable sur le tank (gros DoT, −50 % de soins reçus pendant 30 s) : swap.
- Forme de lézard-tonnerre : distants et soigneurs écartés derrière lui. Heurt sauvage : il charge un joueur et frappe au bout de 3 s, tout le monde autour s’écarte.
  - Chaîne d’éclairs ne doit toucher personne d’autre que le tank : tanks et mêlées à distance max, chacun de son côté, et pas de regroupement après la charge.
  - Un Totem de glèbe dans le groupe des tanks l’absorbe : jusqu’à 2 chamans dans ce groupe.
- 85 % : Chuterêve, dégâts de Nature sur tout le raid jusqu’à la fin.
- 65 % : Convoquer les esprits. Un Esprit sauvage toutes les 8 s, depuis les bords. Il fixe un joueur (Fixation, rayon bleu), et s’il arrive à 10 m de lui, il explose et tue tout autour.
  - Jamais gourmand : fixé, on part loin jusqu’à ce qu’il meure.
  - Surveiller ses debuffs tout le temps.
  - Faire passer les esprits par le boss, pour que les mêlées les tapent.
  - Les distants mettent des DoT sur chaque esprit dès qu’ils le voient.
  - Rester loin des bords : un esprit qui apparaît collé à vous, c’est la mort.
- 45 % : Forme sauvage (15 s d’incantation), phase finale. Il garde Malveillance, Hurlement effroyable, Lacération redoutable et Chaîne d’éclairs, et ajoute Assimilation : 3 grandes flaques qui font mal et le soignent. On en sort tout de suite.
- Le tank le garde au centre. Personne ne se met sur un autre joueur, sauf avec 2 Totems de glèbe dans le groupe des tanks.
- Chamans : d’abord 2 dans le groupe des tanks (Glèbe), puis les autres répartis (Purification du poison, Séisme). Sinon, dissipations à la main.
- Soigneurs : garder du mana pour la fin, laisser les dissipations aux DPS.
- Un 3e tank aide beaucoup en phase finale : la Lacération reste presque tout le temps sur les deux tanks.
- Dégâts de Nature énormes : Totem de résistance à la Nature ou Aspect de la nature en permanence, Potion de résistance à la magie, bijoux de résistance à la Nature.`,
        tasks: [
          { label: 'Tank 1', role: 'tank' },
          { label: 'Tank 2 (swap sur Lacération)', role: 'tank' },
          { label: 'Tank 3 (renfort en phase finale)', role: 'tank' },
          { label: 'Totem de glèbe (groupe des tanks)' },
          { label: 'Totem de séisme (corbeau)' },
          { label: 'Dissipent le poison (Malveillance)' },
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
