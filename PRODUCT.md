# Product

<!-- impeccable:product-schema 1 -->

Facts marked *(inferred)* were not confirmed in an interview. They come from the code, the live site and the
owner's requests of 2026-12-16; the owner can correct them.

## Platform

web

## Users

- **Guild members** of "Les Bigouts Naines", an Alliance guild on WoW Forever (EU, Normal ruleset), about 36
  characters in Dec 2026. They sign up for raids, check the composition, groups and strategy before a raid, and
  look back at past raids. Many open the site on a phone, often from a Discord link *(inferred)*.
- **Officers** (one shared password) create raids, place groups, write the strategy, close raids (attendance,
  bosses killed, logs) and import loot.
- **The site owner**, an officer, analyses Warcraft Logs reports with Claude and publishes the result as a raid
  recap through the API.

## Product Purpose

Run the guild's raid nights in one place: before the raid (who comes, composition, groups, strategy), during it
(loot add-on) and after it (attendance, bosses killed, logs, recap). Success is a raid night where nobody asks
"who's coming", "what do I do on this boss" or "why did we wipe" in Discord.

## Positioning

Built for this guild and for WoW Forever specifically: Forever's character names (first name + surname), its
raids and bosses in French, its buffs and debuffs, the armory of the Forever realms, and an in-game add-on
(BigoutsNaddon) that talks to the site. Generic raid planners know none of this.

## Operating Context

- Raids run in the evening, Paris time, typically 20:30–23:30, several nights a week.
- Discord is where the guild talks; the bot announces raids with sign-up buttons and links back to the site.
- Warcraft Logs (forever.warcraftlogs.com) records the raids. Log analysis happens outside the site (owner +
  Claude) and lands on the site as a recap document pushed through the API.
- One fly.io machine; every merge to main deploys and restarts it (about 6 s of downtime). Deploys should not
  land during a raid.

## Capabilities and Constraints

- Name-based sign-up, no accounts. Officer mode by password. An optional guild code (MEMBER_CODE) can gate the
  whole site; it was not set in Dec 2026, so pages are reachable by anyone with the URL (robots are refused).
- Raid page tabs: Inscriptions, Compo, Groupes, Strat, Récap (the former Bilan), Butin.
- Recaps are structured JSON documents (text, stat tiles, tables, bar and line charts, pull comparisons,
  timelines, callouts), one per raid, written by officers through the API, read by everyone who can see the
  raid. The site never computes them from logs itself.
- French UI. Game names in French where the client has them, English where it does not yet.
- Never two machines (two Discord bots would answer the same clicks). Never test writes on production.

## Brand Commitments

- Guild name and site title come from the Réglages page; the repo and site keep the name "Forever Raids".
- Dark, warm stone surfaces with a gold accent and Cinzel display titles, in the spirit of the game's UI without
  imitating it. WoW class colours and item quality colours are game conventions and keep their meaning.
- Plain, friendly French, tutoiement, short sentences ("GG à tous !").

## Evidence on Hand

- Live data: raids since 2026-12-11 (Profondeurs des Saisons, Sommet d'Hyjal), attendance, strategy notes.
- Warcraft Logs report 9F1MCbaBZXTzK3LY (Barrow Deeps, 2026-12-15) analysed in detail; it is the first recap.
- No testimonials, metrics or third-party claims exist; none should be invented.

## Product Principles

1. The raid night is the unit: everything hangs off a raid page and its tabs.
2. Phone first for reading, desktop first for officer editing *(inferred)*.
3. Facts over opinions in recaps: numbers from the logs, what to change next time. Players are named to help
   them. A recap may name an MVP and a worst when the guild asks for one: each comes with the numbers behind it
   and what to work on, and a death the raid caused is never pinned on one player.
4. Officers' tools stay one click away but never crowd what members read.
5. Live: changes show on open pages without a reload.

## Accessibility & Inclusion

French screen-reader labels on icons and charts; colour is never the only carrier of meaning (kill or wipe,
class) *(inferred)*.
