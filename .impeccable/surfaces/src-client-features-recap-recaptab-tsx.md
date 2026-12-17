---
version: 1
slug: "src-client-features-recap-recaptab-tsx"
primary_target: "src/client/features/recap/RecapTab.tsx"
related_targets: ["src/client/pages/RaidPage.tsx"]
---

# Récap tab of a raid (/raids/:id/recap)

Scope: the post-raid tab of the raid page, which replaces "Bilan" and absorbs it (présents, boss tués, logs, compte rendu), plus the raid-page fixes that frame it (landing tab of a finished raid, tab overflow, header notes, ambiguous first names). Extension of the established world: tokens, Card, Tabs, CharacterName stay. The site has no DESIGN.md yet: the finish writes one from the shipped code (the world, plus the recap's chart and figure rules).

Visitor mode: Read (members after a raid, often on a phone from a Discord link), with an Operate corner for officers (close the raid, edit the bilan, remove the recap).

Audience and job: a member wants to know, in this order, what we killed, what happened on the hard boss, what they personally should change, then who came and where the logs are. The owner publishes the content through the API (scripts/recap.ts); the page only draws typed blocks.

Constraints: dark warm stone world, gold accent, Cinzel titles, Inter for everything else including figures; class colours keep their meaning; French copy; no nested cards; charts validated (categorical #d28e05,#00a888,#e76624,#338ced,#e24d8b,#0aac23,#9887ef,#eb6263 on #16130f; ordinal gold ramp #7b5e22→#f8c970); every chart has a table view; tooltips never gate.

## Direction contract

THESIS: a raid night told as a match report, not a dashboard: the headline and the boss strip first, then one section per fight, split into parts under sub-headings, where the evidence (pulls, curves, rankings) sits under the sentence it proves. Refuses the KPI-grid-of-cards dashboard and the wall-of-text forum post.

OWN-WORLD: the site's stone surfaces and hairlines; Cinzel gold section titles; figures in Inter, unboxed, divided by hairlines; kill diamonds in gold; gold ordinal ramp for pulls; class-coloured bars and names; tinted callouts with a drawn icon; no boxes inside cards.

STORY: the member understands the night in one screen (title, summary, figures, bosses), finds their own name in the rankings, and leaves with the things to change next raid, listed at the end of the lead ("Pour la prochaine fois") and one tap away in the sommaire. Officers can fix the bilan or remove the recap without leaving the tab.

FIRST VIEWPORT: under the tabs, the lead: recap title (Cinzel, ~1.5rem), a byline (when it was published, the Warcraft Logs link), a two-line summary, a row of 4–5 figures split by hairlines, the boss strip (one diamond per boss, filled when killed, "4/8"), then "Pour la prochaine fois". On desktop a sticky rail on the right that fits the screen: sommaire (the parts of each fight, and a link to the takeaways), boss list, officer tools; présents and the officers' words close the page. On a 390px phone the title, byline, summary and figures fit above the fold; the boss strip and the takeaways follow.

FORM: established raid-page composition extended (main column + sticky rail), position 1 of 1. seed: none (pinned) "il faudrais un onglet "Recap" dans les raids … Des graph, des tableau etc.."

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
