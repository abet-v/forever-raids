# Contribuer à Forever Raids

Merci de filer un coup de main ! Les idées et les bugs passent par les
[issues](https://github.com/abet-v/forever-raids/issues), le code par une pull request.

## Lancer le site chez soi

Il faut Node 26 (il exécute le TypeScript du serveur directement) et, pour les tests de l'add-on, `lua5.1` ou
`luajit`.

```bash
npm install
cp .env.example .env.local   # aucune clé n'est nécessaire pour démarrer
npm run dev                  # serveur :8080 + Vite :5173
```

Le site tourne sans Discord, sans Battle.net et sans Raider.IO : chaque intégration s'allume seulement quand sa
variable est remplie (voir le tableau du [README](README.md#variables-denvironnement)). Le mot de passe officier
en local est celui de ton `.env.local`.

Pour toucher au bot Discord, crée ta propre application Discord et un serveur de test. N'utilise jamais le jeton du
bot de la guilde : deux processus connectés avec le même jeton reçoivent chacun tous les clics.

## Avant d'ouvrir une pull request

```bash
npm run check   # types + tests + build, c'est ce que lance la CI
```

- Une branche par sujet, une pull request par sujet.
- Un comportement nouveau ou corrigé vient avec son test (`tests/`, Vitest ; l'add-on est testé avec un faux client
  WoW en Lua, voir `tests/server/gear-addon.test.ts`).
- Le site et l'add-on sont en français ; le code et ses commentaires en anglais.
- Les données de jeu (raids, boss, buffs, debuffs) sont dans `src/shared/game/`. Indique ta source (Wowhead
  Forever, capture en jeu) quand tu les modifies.

## Ce qui ne doit jamais arriver dans le dépôt

- un fichier `.env`, `.env.local` ou une base SQLite (`*.db`) : ils sont dans le `.gitignore`, ne force pas leur ajout ;
- un jeton Discord, une clé Battle.net, un mot de passe, même « de test ».

Si un secret part par erreur dans un commit, préviens tout de suite dans une issue (sans le recopier) : il faudra le
révoquer, le supprimer de l'historique ne suffit pas.

## Production

Le site de la guilde tourne sur fly.io. Chaque commit sur `main` qui passe la CI part en ligne tout seul : une pull
request fusionnée est en prod quelques minutes après. Seul le mainteneur fusionne.
