# Récap d'un raid : l'API

Après un raid, un officier publie le récap de la soirée : ce qui est tombé, comment se sont passés les essais,
ce qu'il faut changer la prochaine fois. Le site l'affiche dans l'onglet **Récap** du raid.

Le récap est un document JSON fait de sections et de blocs typés (texte, chiffres, tableau, barres, courbes,
essais, chronologie, encadré). Le site dessine ce qu'on lui envoie et ne calcule rien : l'analyse des logs se
fait avant, et le document en contient le résultat. Les types sont dans `src/shared/recap.ts`, la validation dans
`src/server/recap/schema.ts`.

## Publier avec le script

Le script lit `OFFICER_PASSWORD` dans `.env.local` et parle au site local (`http://localhost:8080`) sauf si
`--url` (ou `RECAP_URL`) en désigne un autre.

```sh
npm run recap -- raids                                  # les derniers raids et leur numéro
npm run recap -- check recap.json                       # valide le fichier, sans rien envoyer
npm run recap -- push 3 recap.json --url https://forever-raids.fly.dev
npm run recap -- push 3 recap.json --kills amethrax,well-of-sorrow --logs https://fr.forever.warcraftlogs.com/reports/…
npm run recap -- get 3                                  # le récap publié, en JSON
npm run recap -- delete 3                               # le retire
```

`push` remplace tout le récap du raid. Avec `--kills` (clés de boss séparées par des virgules) et `--logs`, il
met aussi à jour les boss tués et le lien des logs du raid avant de publier. `check` donne la liste des
problèmes, chacun avec son chemin dans le document (`sections.0.blocks.3.columns.1.key : colonne « a » en double`).

## Les routes

| Méthode | Route | Qui | Réponse |
|---|---|---|---|
| `GET` | `/api/raids/:id/recap` | tout le monde | le récap, ou `null` s'il n'y en a pas ; 404 si le raid n'existe pas |
| `PUT` | `/api/raids/:id/recap` | officier | publie ou remplace ; renvoie le récap avec `raidId`, `createdAt`, `updatedAt`, `updatedBy` |
| `DELETE` | `/api/raids/:id/recap` | officier | `{ "ok": true, "removed": true }` (`false` s'il n'y avait rien) |

Pour être officier, `POST /api/login` avec `{ "password": "…" }` renvoie le cookie de session `fr_session`.
Un document refusé donne une erreur 400 `{ "error": "invalid", "message": "sections.0.title : …" }`. Une
publication ou une suppression est notée dans le journal, et les pages ouvertes sur le raid se mettent à jour
toutes seules.

## Le document

| Champ | | Ce que c'est |
|---|---|---|
| `title` | obligatoire | Le titre de la soirée : « Améthrax et le Puits du chagrin tombent ». 120 caractères au plus. |
| `summary` | | Une ou deux phrases, 600 caractères au plus. Elles ouvrent le premier écran, au-dessus des chiffres. |
| `stats` | | Les chiffres du haut de page, 8 au plus ; 4 ou 5 se lisent le mieux (voir le bloc `stats`). |
| `takeaways` | | Ce qu'il faut changer la prochaine fois : de 1 à 5 points de 240 caractères au plus. Ils s'affichent à la fin du haut de page, sous « Pour la prochaine fois », et le sommaire y mène. |
| `sections` | obligatoire | Les sections, 24 au plus (une liste vide est permise). |
| `source` | | D'où viennent les chiffres : `{ "label": "Warcraft Logs", "url": "https://…" }`. Lien en `https` seulement. |

Une section a un `title`, un `subtitle` facultatif, des `blocks` (16 au plus) et, si elle parle d'un boss, sa
clé dans `boss` (`"well-of-sorrow"`) : la section affiche alors si le boss est tombé. La clé doit être celle
d'un boss de l'instance du raid (`src/shared/game/raids.ts`).

Une clé inconnue est refusée : une faute de frappe (`"colums"`) donne une erreur au lieu de ne rien afficher.

### Bien raconter

- **Une section par combat.** Une section longue se découpe en parties avec des blocs `heading` (« Puissance
  accablante », « DPS sur le boss ») ; le sommaire les liste sous leur section.
- **La phrase d'abord, la preuve ensuite.** Chaque section ou partie commence par un bloc `text` qui dit ce qui
  s'est passé, puis viennent les blocs qui le montrent (essais, courbes, barres, tableaux).
- **Des chiffres courts.** Une valeur de `stats` se lit d'un coup d'œil : « 4e pull » plutôt que « Kill au 4e
  pull », et le reste va dans `hint`. Sur un téléphone, deux chiffres tiennent par ligne.
- **Ce qu'il faut changer va dans `takeaways`**, pas dans un encadré au milieu d'une section.
- **Les joueurs s'écrivent `[[Prénom]]`**, ou `[[Prénom Nom]]` quand le prénom est partagé (« Le Pape »,
  « Le Cassoulet »). Le site les affiche dans la couleur de leur classe, avec un lien vers leur fiche.

## Les blocs

Tous les blocs ont un `type`. Avec `"span": "half"`, deux blocs qui se suivent partagent une ligne sur un grand
écran ; un bloc `half` seul prend toute la largeur. Les blocs `table`, `bars`, `chart`, `pulls` et `timeline`
acceptent un `title` et une `caption` (une ligne sous le titre : ce qui est mesuré, d'où ça vient). Chaque
graphique a un bouton **Tableau** qui montre les mêmes valeurs en tableau.

### `heading` : une partie de section

```json
{ "type": "heading", "text": "DPS sur le boss", "subtitle": "Il faut 3 509 de DPS pour battre l'enrage" }
```

Toujours sur toute la largeur. Les titres des blocs qui suivent passent un niveau en dessous.

### `text` : des paragraphes

```json
{ "type": "text", "text": "Le boss tombe au quatrième pull.\n\n- Personne ne dépasse 24 stacks.\n  - même les tanks" }
```

### `callout` : un encadré

```json
{ "type": "callout", "tone": "warn", "title": "Flacons : 5 sur 10", "text": "Cinq joueurs avaient un flacon." }
```

`tone` vaut `gold` par défaut. L'encadré se place entre deux traits de sa couleur, sans boîte.

### `stats` : des chiffres

```json
{
  "type": "stats",
  "items": [
    { "label": "Durée", "value": 231, "format": "duration" },
    { "label": "Morts", "value": 0, "tone": "ok" },
    { "label": "Brise-cristal", "value": "5 + 5", "hint": "en alternance" }
  ]
}
```

`value` est un nombre (affiché avec `format`, `unit`, `decimals`) ou un texte court. `hint` ajoute une ligne de
contexte sous la valeur, `tone` colore la valeur. 8 chiffres au plus.

### `table` : un tableau

```json
{
  "type": "table",
  "title": "Consommables",
  "columns": [
    { "key": "who", "label": "Joueur", "kind": "player" },
    { "key": "count", "label": "Potions", "kind": "bar" }
  ],
  "rows": [{ "who": "Bigout", "count": 3 }, { "who": "Kaelis", "count": null }]
}
```

`kind` vaut `text` (textes), `number` (nombres, alignés à droite), `player` (un nom de joueur, dans sa couleur
de classe) ou `bar` (un nombre avec une barre proportionnelle à la plus grande valeur de la colonne). Sans
`kind`, une colonne de nombres est `number`. Une clé de colonne s'écrit en lettres, chiffres, `-` et `_`.
Une case absente ou `null` s'affiche « – ». 8 colonnes et 100 lignes au plus.

### `bars` : des barres classées

```json
{
  "type": "bars",
  "title": "DPS du raid, par pull",
  "palette": "ordinal",
  "items": [{ "label": "Pull 1", "value": 2716 }, { "label": "Kill", "value": 3833, "note": "1 mort" }],
  "reference": { "value": 3509, "label": "Pour battre l'enrage" }
}
```

Les barres s'affichent dans l'ordre donné. `note` apparaît au survol et dans le tableau. `reference` trace une
ligne pointillée à une valeur. Avec `"players": true`, les libellés sont des joueurs : chaque barre prend la
couleur de la classe. Sans ce champ, le site le devine quand la plupart des libellés sont des joueurs du raid
(`"players": false` l'en empêche). `"palette": "ordinal"` colore des essais successifs du plus terne au plus
vif, dans le même or que le bloc `pulls` : un pull garde sa couleur dans toute la section. 50 barres au plus.

### `chart` : des courbes

```json
{
  "type": "chart",
  "title": "Vie du boss, pull par pull",
  "palette": "ordinal",
  "x": { "label": "Temps de combat", "format": "duration", "min": 0, "max": 240 },
  "y": { "label": "Vie du boss", "format": "percent", "min": 0, "max": 100 },
  "series": [
    { "name": "Pull 1", "points": [[0, 100], [120, 61], [220, 29.1]] },
    { "name": "Kill", "points": [[0, 100], [120, 52], [220, 0]] }
  ],
  "markers": [{ "x": 196, "label": "PA 7" }, { "x": 240, "label": "Enrage" }],
  "reference": { "value": 20, "label": "Cible à 3:15" }
}
```

Les courbes partagent l'axe `x`, en général des secondes de combat. `points` est une liste de paires `[x, y]`.
`markers` trace des lignes verticales à des moments du combat, `reference` une ligne horizontale. `palette` vaut
`categorical` par défaut (une couleur par série, pour des choses différentes) ou `ordinal` (des essais
successifs, du plus terne au plus vif). Hors `ordinal`, quand chaque série porte le nom d'un joueur et que leurs
classes diffèrent, les courbes prennent les couleurs de classe. Sur un écran assez large, de 2 à 4 courbes
portent leur nom au bout du trait ; sinon une légende les nomme. Au plus : 8 séries, 1 500 points par série,
30 repères.

### `pulls` : les essais sur un boss

```json
{
  "type": "pulls",
  "title": "Les quatre essais",
  "enrage": 240,
  "items": [
    { "label": "Pull 1", "outcome": "wipe", "duration": 220, "bossHealth": 29.1, "deaths": 9, "at": "21:23", "note": "1er mort à 1:56" },
    { "label": "Kill", "outcome": "kill", "duration": 220, "bossHealth": 0, "deaths": 1, "at": "22:00" }
  ]
}
```

`duration` est en secondes, `bossHealth` est la vie restante du boss en pourcentage (0 pour un kill), `at` un
repère court (l'heure du pull). Sans `label`, les essais s'appellent « Pull 1 », « Pull 2 »… `enrage` (en
secondes) s'affiche sous le titre quand il n'y a pas de `caption`. 40 essais au plus.

### `timeline` : une chronologie

```json
{
  "type": "timeline",
  "items": [
    { "at": 75, "label": "Phase 2", "detail": "Les adds arrivent par la gauche", "tone": "warn" },
    { "at": 231, "label": "Mort du boss", "tone": "ok" }
  ]
}
```

`at` est en secondes depuis le début du combat ; le site trie les évènements. 80 au plus.

## Nombres, couleurs, texte

**`format`** d'un nombre (stats, colonnes, barres, axes) :

| `format` | Exemple |
|---|---|
| `number` (défaut) | `12345` donne « 12 345 » |
| `compact` | `51086` donne « 51,1 k » |
| `percent` | la valeur est déjà un pourcentage : `29.1` donne « 29,1 % » |
| `duration` | des secondes : `220` donne « 3:40 », `3960` donne « 1 h 06 » |

`unit` s'ajoute après le nombre (« PV », « stacks »), sauf avec `percent` et `duration`. `decimals` va de 0 à 2 ;
par défaut, aucune décimale pour un entier et une sinon.

**`tone`** (chiffres, encadrés, évènements) : `neutral`, `gold`, `ok` (vert), `warn` (orange), `bad` (rouge),
`info` (bleu).

**Texte.** Dans `summary` et les blocs `text` et `callout` :

- une ligne vide sépare deux paragraphes ;
- `- ` commence un point, `  - ` (deux espaces avant) un sous-point ;
- `**gras**`, `*italique*`, `[[Joueur]]`, `[texte](https://…)`.

Les points de `takeaways`, les `detail` de `timeline` et les `note` de `pulls` acceptent les mêmes marques sur
une seule ligne (pas de listes). Le site enlève les espaces au début et à la fin des textes et pose les espaces
insécables du français : « 2 716 », « 41 % », « boss : » ne se coupent pas en fin de ligne.

## Limites

| | Au plus |
|---|---|
| titre | 120 caractères |
| résumé | 600 caractères |
| libellés, sous-titres, légendes, notes | 160 caractères |
| bloc de texte ou encadré | 6 000 caractères |
| case de tableau | 300 caractères |
| chiffres du haut de page ou d'un bloc `stats` | 8 |
| points de `takeaways` | 5, de 240 caractères |
| sections | 24, de 16 blocs |
| colonnes, lignes | 8, 100 |
| barres | 50 |
| séries, points par série, repères | 8, 1 500, 30 |
| essais, évènements | 40, 80 |
| document entier, une fois enregistré | 240 000 caractères |

## Exemple complet

Un récap inventé pour l'exemple : aucune de ces valeurs ne vient d'un vrai raid. `npm run recap -- check` le
valide tel quel.

```json
{
  "title": "Améthrax tombe au premier essai",
  "summary": "Premier kill d'Améthrax, sans un mort. Le Puits du chagrin résiste : le boss finit à 12 % au meilleur essai.",
  "stats": [
    { "label": "Améthrax", "value": 231, "format": "duration", "hint": "1er essai, aucun mort", "tone": "ok" },
    { "label": "Puits du chagrin", "value": 12, "format": "percent", "hint": "vie restante au meilleur essai" },
    { "label": "Boss tués", "value": "3/8" }
  ],
  "takeaways": [
    "Purger à 20 stacks au plus.",
    "[[Bigout]] tient les Larmes loin de la mêlée."
  ],
  "sections": [
    {
      "title": "Puits du chagrin",
      "subtitle": "Course au DPS : enrage à 4:00",
      "boss": "well-of-sorrow",
      "blocks": [
        { "type": "text", "text": "Trois essais, et le DPS monte à chaque fois : il manque encore 12 % au meilleur." },
        {
          "type": "pulls",
          "title": "Les trois essais",
          "enrage": 240,
          "items": [
            { "outcome": "wipe", "duration": 201, "bossHealth": 41, "deaths": 10, "at": "21:20" },
            { "outcome": "wipe", "duration": 226, "bossHealth": 27.5, "deaths": 10, "at": "21:31" },
            { "outcome": "wipe", "duration": 238, "bossHealth": 12, "deaths": 8, "at": "21:44" }
          ]
        },
        { "type": "heading", "text": "DPS sur le boss" },
        { "type": "text", "text": "Il faut 3 500 de DPS sur le boss ; le meilleur essai en fait 3 100." },
        {
          "type": "bars",
          "span": "half",
          "title": "DPS du raid, par pull",
          "palette": "ordinal",
          "items": [{ "label": "Pull 1", "value": 2450 }, { "label": "Pull 2", "value": 2800 }, { "label": "Pull 3", "value": 3100 }],
          "reference": { "value": 3500, "label": "Pour battre l'enrage" }
        },
        {
          "type": "bars",
          "span": "half",
          "title": "Les DPS au pull 3",
          "players": true,
          "items": [{ "label": "Kaelis", "value": 812 }, { "label": "Bigout", "value": 640 }]
        }
      ]
    }
  ],
  "source": { "label": "Warcraft Logs", "url": "https://www.warcraftlogs.com/reports/exemple" }
}
```
