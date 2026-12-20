# Forever Raids

Site d'organisation des raids de la guilde sur **WoW Forever** :

- inscriptions aux raids (présent, en retard, peut-être, réserve, absent) depuis le site ou Discord ;
- ajout d'un perso par son nom, avec autocomplétion : sa classe, son niveau et sa guilde viennent de l'armurerie
  (voir [Ajouter un perso](#ajouter-un-perso)) ;
- onglet **Compo** : rôles, classes, buffs de raid, debuffs appliqués et utilitaires, avec ce qui manque et les conflits (« 2 démonistes pour 3 malédictions ») ;
- onglet **Groupes** : placement en groupes de 5 (glisser-déposer ou toucher-placer), remplissage automatique, buffs de groupe obtenus ;
- onglet **Strat** : l'ordre des boss, ce qu'il ne faut pas oublier sur chacun (notes réécrites par les officiers pour
  toute l'instance) et qui fait quoi sur chaque boss du raid, avec un récapitulatif par joueur ; un raid reprend les
  assignations du raid précédent de la même instance, boss par boss, tant qu'on ne les change pas ;
- fiche de chaque personnage : stuff porté avec infobulles Wowhead, spé détectée, présence, historique ;
- page **Dispos** (`/dispos`) : chaque joueur coche, jour par jour, l'aprem et le soir où il peut raider, pour les
  deux semaines qui viennent affichées ensemble (dispo, peut-être, pas dispo). La semaine de raid suit le reset du
  mercredi à 5 h, heure de Paris. Le calendrier de chaque semaine montre tout le monde, les créneaux les plus remplis
  et les rôles présents ; un officier crée un raid depuis un créneau. L'onglet **Préférences** garde le rythme
  habituel de chacun (créneaux, soirs par semaine, raids qui tentent) ;
- **historique** des raids passés : présence notée, boss tués, lien des logs, compte rendu ;
- onglet **Récap** des raids terminés : le récit de la soirée publié après l'analyse des logs (chiffres, essais sur
  chaque boss, courbes, classements, ce qu'il faut changer), avec les présents et le mot des officiers. Il se
  publie par l'API avec `npm run recap` (voir [docs/recap-api.md](docs/recap-api.md)) ;
- **bot Discord** : annonce des raids avec boutons d'inscription, choix du perso et de la spé, rappels avant le raid, événement Discord optionnel ;
- **add-on en jeu** BigoutsNaddon (`/fraid`) pour importer son stuff quand l'armurerie n'est pas disponible ;
- **butin** : en raid, l'add-on (`/butin`) annonce les jets, lit les réservations softres.it et attribue les objets.
  Le site garde ensuite qui a gagné quoi (onglet **Butin** des raids, page `/butin` avec les stats).

Les données de jeu (raids, boss, buffs, debuffs) sont celles de Forever au 29 novembre 2026 : premiers raids le
9 décembre (Profondeurs des Saisons à 10, Sommet d'Hyjal à 20, Repaire d'Onyxia à 40). Elles sont dans
`src/shared/game/` et se mettent à jour à la main quand Blizzard change quelque chose.

Le site tourne pour la guilde sur https://forever-raids.fly.dev. Envie d'aider ? Lis [CONTRIBUTING.md](CONTRIBUTING.md) :
le site se lance en local sans aucune clé. Code sous licence [MIT](LICENSE).

## Stack

- Node 26 exécute directement le TypeScript du serveur (type stripping), sans étape de compilation.
- Serveur : Hono, SQLite intégré à Node (`node:sqlite`), discord.js 14 (connexion gateway).
- Client : React 19, Vite 8, Tailwind 4, TanStack Query, wouter.
- Hébergement : fly.io, **une seule machine toujours allumée** (le bot garde sa connexion Discord ; deux machines
  feraient deux bots qui répondent aux mêmes boutons), un volume `/data` pour la base.

## Développement

```bash
npm install
cp .env.example .env.local   # puis remplir
npm run dev                  # serveur :8080 + Vite :5173 (proxy /api)
npm run check                # types + tests + build
```

Pour tester le bot en local, utilise une **deuxième application Discord** (bot de dev) sur un serveur de test :
deux processus avec le même token reçoivent tous les deux chaque clic.

## Variables d'environnement

| Variable | Rôle |
|---|---|
| `OFFICER_PASSWORD` | Mot de passe du mode officier (créer les raids, placer les groupes, noter la présence). Le changer déconnecte les officiers. |
| `MEMBER_CODE` | Optionnel. Si défini, il faut ce code pour accéder au site. Le changer déconnecte les membres. |
| `SESSION_SECRET` | Optionnel. Sinon un secret aléatoire est créé dans la base. Le changer déconnecte tout le monde. |
| `DISCORD_TOKEN` | Optionnel. Jeton du bot Discord. |
| `DISCORD_GUILD_ID` | Optionnel mais conseillé. Serveur Discord que le bot sert ; il refuse les autres (il quitte un serveur qui l’invite ensuite). |
| `BNET_CLIENT_ID`, `BNET_CLIENT_SECRET` | Optionnels. API Battle.net pour le stuff automatique (sinon Raider.IO, avec du retard). |
| `GUILD_NAME` | Nom affiché avant réglage dans la page Réglages. |
| `GUILD_RULESET` | `normal` (défaut), `pvp`, `roleplay` ou `roleplay-pvp`. |
| `RAIDERIO_FALLBACK` | Optionnel, actif par défaut. Raider.IO donne le stuff et retrouve un perso quand il n'y a pas de clé Battle.net, et sa recherche de noms alimente l'autocomplétion avec ou sans clé. `0` coupe tout usage de Raider.IO, recherche de noms comprise. |
| `PUBLIC_URL` | URL publique du site (liens dans les messages Discord). |
| `DB_PATH` | Fichier SQLite (`/data/raids.db` en production). |

## Déploiement (fly.io)

```bash
export PATH="$HOME/.fly/bin:$PATH"
fly auth whoami                         # la session expire au bout de 30 jours : fly auth login
```

Première fois :

```bash
fly apps create forever-raids
fly volumes create data --region cdg --size 1 --yes
fly secrets set OFFICER_PASSWORD='…' --stage
fly secrets set DISCORD_TOKEN='…' DISCORD_GUILD_ID='…' --stage   # si le bot est prêt
fly deploy --ha=false
fly scale count 1 --yes                 # toujours une seule machine
```

Ensuite, chaque commit sur `main` qui passe la CI part en ligne tout seul : le job `deploy` de
`.github/workflows/ci.yml` lance `flyctl deploy --remote-only --ha=false`. Fusionner une pull request la met donc
en prod, zip de l'add-on compris (`npm run build` le refait, le site le sert sur `/addon/BigoutsNaddon.zip`). Le déploiement remplace la machine (quelques secondes d'interruption ; les pages ouvertes se reconnectent
seules). `fly deploy --ha=false` depuis son poste marche toujours, pour un déploiement à la main.

Le job utilise un token de déploiement fly limité à l'app, rangé dans le secret `FLY_API_TOKEN` de l'environnement
GitHub `production`, que seule la branche `main` peut utiliser. Il expire au bout d'un an (le premier le
9 décembre 2027) : le job échoue alors sur une erreur d'authentification. Pour le renouveler :

```bash
fly tokens create deploy -a forever-raids -n github-actions -x 8760h | tr -d '\n' \
  | gh secret set FLY_API_TOKEN --env production --repo abet-v/forever-raids
```

La CI garde aussi le zip de l'add-on 30 jours sur la page de chaque run, pull requests comprises, pour essayer une
PR en jeu avant de la fusionner. Quand `## Version` du `.toc` change sur `main`, le job `addon-release` publie une
release GitHub `addon-vX.Y.Z` avec le zip.

## Bot Discord

1. https://discord.com/developers/applications → **New Application**.
2. **General Information** : laisse « Interactions Endpoint URL » **vide** (sinon le bot ne reçoit plus les clics).
3. **Bot** → Reset Token → copie-le dans le secret `DISCORD_TOKEN`. Aucun intent privilégié n'est nécessaire.
4. Pour un bot privé : **Installation** → Install Link « None », puis **Bot** → décoche « Public Bot ».
5. Invite le bot avec le lien de la page **Réglages** du site (permissions : voir les salons, envoyer des messages,
   liens intégrés, historique, fils publics, messages dans les fils, créer des événements).
6. Dans **Réglages**, choisis le salon des annonces, le rôle à mentionner (rends-le mentionnable dans Discord),
   le rappel et l'option d'événement Discord.
7. Mets l'identifiant du serveur dans `DISCORD_GUILD_ID` pour que le bot ne serve que lui.

`/raid annoncer` est réservé aux membres qui ont « Gérer les événements » (modifiable dans Paramètres du serveur →
Intégrations).

## Ajouter un perso

Sur le site (inscription à un raid, page Roster, « Ajouter quelqu'un » des officiers), on tape le début du prénom ou
du nom de famille. Le site propose, dans cet ordre :

1. les persos déjà dans le roster ;
2. les membres de la guilde réglée dans **Réglages**, d'après son roster sur l'armurerie (clé Battle.net nécessaire) ;
3. les persos que trouve la recherche de Raider.IO, limités à la région du site, au mode de jeu `GUILD_RULESET` et à
   la faction de la guilde.

Choisir un perso qui n'est pas encore sur le site le cherche sur l'armurerie (Battle.net, ou Raider.IO sans clé). Une
fiche à confirmer s'affiche avec son portrait, sa classe, son niveau, sa race et sa guilde, et la classe n'est plus à
choisir. Le formulaire à la main (prénom, nom, classe) ne revient que si l'armurerie ne connaît pas le perso ou ne
répond pas. Un perso d'une autre faction ou d'un autre mode de jeu est refusé. Un nom tapé sans ses accents
(« Evangeline » pour « Évangéline ») est retrouvé quand un seul perso porte ce nom. Le stuff d'un perso ajouté arrive
tout seul quelques secondes plus tard.

Le nom de la guilde dans **Réglages** doit être son nom exact en jeu, accents compris : c'est lui que le site cherche
sur l'armurerie pour proposer ses membres en premier. La carte Guilde dit si la guilde a été trouvée, si
l'armurerie n'a pas répondu, ou si elle est introuvable. « Vérifier sur l'armurerie » relance la recherche.

Sur Discord, le bot suit les mêmes règles :

- `/perso créer` propose les persos pendant qu'on tape le nom. Les options `classe` et `spé` sont facultatives. La
  classe vient de l'armurerie et la spé de ses talents (sinon la spé par défaut de la classe) ; `classe` ne sert que
  pour un perso que l'armurerie ne connaît pas.
- Dans la fenêtre d'inscription d'un membre sans perso, la classe est facultative quand l'armurerie est disponible.
  Avec le prénom et le nom de famille, le bot lit la classe sur l'armurerie. S'il ne la trouve pas, il répond avec un
  bouton qui rouvre la fenêtre avec les noms et l'heure d'arrivée déjà remplis.

## Stuff des personnages

- **Battle.net** (conseillé) : crée un client sur https://develop.battle.net/access/clients et mets
  `BNET_CLIENT_ID` / `BNET_CLIENT_SECRET`. Le stuff se met à jour tout seul toutes les 6 h. Chaque joueur doit
  activer « Sites et applications communautaires » dans la confidentialité de son compte Battle.net, être niveau 10
  et s'être déconnecté au moins une fois. Les données d'un profil devenu privé sont effacées (règle Blizzard des
  30 jours).
- **Raider.IO** : utilisé sans clé Battle.net, à la demande seulement ; les données peuvent dater de quelques jours.
  Sa recherche de noms sert aussi à l'autocomplétion, avec ou sans clé (`RAIDERIO_FALLBACK=0` la coupe).
- **Add-on** : BigoutsNaddon, dans `addon/BigoutsNaddon` (zippé dans `public/addon/BigoutsNaddon.zip` à chaque
  build). En jeu, `/fraid` affiche un code à coller sur la fiche du perso. Les exports WoWSims sont aussi acceptés. La
  page Add-on du site (`/addon`) donne le zip, sa version et l'installation pas à pas. Jusqu'à la 2.0.0, l'add-on
  s'appelait ForeverRaids. L'ancien lien du zip mène au nouveau, et l'add-on désactive l'ancien s'il le trouve encore
  installé. Son nom est dans `src/shared/addon.ts`.

## Butin en raid (`/butin`)

Le même add-on aide le maître du butin à distribuer les objets, dans l'esprit de Gargul. Il sert au maître du butin
(butin de maître activé) et aux officiers.

- Quand le maître du butin ouvre le corps d'un boss en raid, les objets bleus et plus (réglable) arrivent dans la
  liste « À distribuer », et la fenêtre `/butin` s'ouvre toute seule tant qu'il reste des objets à donner sur le
  corps. Les objets qu'il ramasse dans ses sacs arrivent aussi dans la liste.
- « Jet » sur un objet de la liste, ou Alt+clic sur l'objet (fenêtre de butin, sacs, chat), prépare un jet. L'add-on
  l'annonce en avertissement de raid (`/roll 100` pour Besoin, `/roll 99` pour Second, 20 s) avec un compte à
  rebours. Il lit les jets, écarte les relances, les mauvais dés et les joueurs hors du groupe, classe Besoin avant
  Second et fait relancer les ex aequo entre eux.
- Pour les réservations softres.it, `/butin sr` puis coller l'export « Gargul » du raid (le CSV marche aussi). Sur un
  objet réservé, seuls les réservataires présents lancent les dés. S'il n'en reste qu'un, l'objet lui revient sans
  jet. L'infobulle des objets dit qui les a réservés (SR) et signale les réservations hard (HR).
- « Donner… » attribue un objet sans jet, à un joueur ou pour le désenchantement. Une attribution se reprend depuis
  l'onglet « Attribués ».
- Un objet encore sur le corps part directement chez son gagnant, comme avec le menu « Attribuer » du jeu. Si le
  corps est fermé, il part à sa prochaine ouverture. Un objet donné avec le menu du jeu est noté aussi, avec le jet du
  gagnant s'il y en a eu un.
- Un objet dans les sacs du maître du butin se remet par échange. Quand le gagnant ouvre l'échange, l'add-on pose
  ses objets dans la fenêtre, sans jamais valider l'échange à la place du maître du butin.
- Les joueurs qui ont l'add-on voient une petite fenêtre Besoin / Second / Passer quand un officier ou le maître du
  butin lance un jet. Sans l'add-on, `/roll` suffit.
- En fin de soirée, `/butin export` donne le code à coller sur la page du raid (voir
  [Butin sur le site](#butin-sur-le-site)).

Pendant un combat de boss, le jeu bloque les messages de chat des add-ons. Les annonces attendent la fin du combat.

Commandes : `/butin` (la fenêtre), `/butin sr`, `/butin jet <objet>`, `/butin donner <objet> <Prénom Nom>`,
`/butin export`, `/butin config`, `/butin nouvelle`. Une séance couvre une soirée, et une nouvelle s'ouvre toute
seule après 6 h sans butin ou dans un autre raid.

Le module n'a pas encore servi en vrai raid, les retours de la première soirée sont bienvenus. Ses scénarios tournent
hors du jeu dans un faux client (`tests/addon/`), avec `npm test` ou `lua5.1 tests/addon/scenarios.lua addon/BigoutsNaddon`.

## Butin sur le site

Le soir du raid, le maître du butin tape `/butin export` en jeu. Un officier copie le code affiché, qui commence par
`!FRL1!`, et le colle dans l'onglet Butin du raid.

- « Vérifier le code » montre l'import sans rien enregistrer. On y voit chaque objet avec son gagnant et son boss, les
  inscrits vus en jeu et les boss tués. Le site prévient quand la soirée a eu lieu plus d'un jour avant ou après le
  raid, dans une autre instance, avec des gagnants hors du roster, quand elle est déjà importée dans un autre raid,
  quand la séance était encore ouverte en jeu ou quand des objets n'étaient pas encore échangés.
- « Importer » enregistre tout d'un bloc. Deux cases, cochées par défaut, notent présents les inscrits vus en jeu et
  ajoutent les boss tués au bilan. Une présence déjà notée ne change jamais.
- Recoller le code de la même soirée la met à jour sans doublon. Les corrections des officiers restent, un objet retiré
  par un officier ne revient pas et les objets ajoutés à la main ne bougent pas. Collée dans un autre raid, la soirée y
  déménage.
- Les officiers ajoutent un objet que l'add-on a manqué, par son numéro ou son lien Wowhead. Ils corrigent le gagnant,
  le type d'attribution, le jet, le boss ou la note, et retirent un objet ou un import entier.

Le site relie chaque gagnant à son perso par « Prénom Nom », avec une espace ou un tiret comme dans les liens du jeu.
Un prénom seul suffit quand un seul perso le porte. Sinon les inscrits du raid, puis la classe, départagent. Un gagnant
inconnu du roster garde son nom de jeu, et ses objets rejoignent sa fiche dès qu'elle existe.

Les membres voient l'onglet Butin d'un raid dès qu'il a du butin, l'onglet Butin de chaque fiche et la page `/butin`.
Cette page compte les objets de chaque joueur par type, ses raids présents et ses objets par raid. Elle se filtre par
instance, par période et par types comptés, et sa recherche « Qui a eu… ? » trouve un objet ou un joueur.

Le code est `!FRL1!` suivi du JSON de la soirée en base64url, sans `=` final. Le site accepte aussi le base64 standard
et les retours à la ligne. Le décodeur est dans `src/server/loot/code.ts`, le format dans `src/shared/loot.ts`.

## Sauvegarde et restauration

La base tourne en mode WAL : **ne copie jamais `raids.db` seul pendant que le site tourne**, les dernières
modifications sont encore dans `raids.db-wal`. Pour une sauvegarde cohérente :

```bash
fly ssh console -C "node -e \"const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('/data/raids.db');d.exec(\\\"VACUUM INTO '/data/backup.db'\\\");d.close()\""
fly ssh sftp get /data/backup.db ./backup-$(date +%F).db
fly ssh console -C "rm /data/backup.db"
```

Restauration : arrête la machine, remplace `/data/raids.db` par la sauvegarde et supprime `raids.db-wal` et
`raids.db-shm`, puis redémarre. Fly garde aussi des instantanés quotidiens du volume pendant 5 jours
(`fly volumes snapshots list`).
