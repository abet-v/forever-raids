---
name: "Forever Raids"
description: "One place for a WoW Forever guild's raid nights: sign-ups, composition, groups, strategy, recap and loot."
colors:
  bg: "#0e0c0a"
  surface: "#16130f"
  surface-2: "#1d1914"
  surface-3: "#27221a"
  line: "#342c21"
  line-strong: "#4f4331"
  ink: "#ece3cf"
  ink-muted: "#a89a80"
  ink-faint: "#8f8268"
  gold: "#dcae50"
  gold-strong: "#f1c96b"
  gold-ink: "#1b1407"
  ok: "#6cc777"
  warn: "#e3ad42"
  bad: "#e0645a"
  info: "#67aee6"
  bench: "#a99ad8"
  cls-warrior: "#c69b6d"
  cls-paladin: "#f48cba"
  cls-hunter: "#aad372"
  cls-rogue: "#fff468"
  cls-priest: "#ffffff"
  cls-shaman: "#2a8ff0"
  cls-mage: "#3fc7eb"
  cls-warlock: "#8788ee"
  cls-druid: "#ff7c0a"
  q0: "#9d9d9d"
  q1: "#ffffff"
  q2: "#1eff00"
  q3: "#0070dd"
  q4: "#a335ee"
  q5: "#ff8000"
  series-amber: "#d28e05"
  series-aqua: "#00a888"
  series-orange: "#e76624"
  series-blue: "#338ced"
  series-magenta: "#e24d8b"
  series-green: "#0aac23"
  series-violet: "#9887ef"
  series-red: "#eb6263"
  ordinal-gold-1: "#7b5e22"
  ordinal-gold-2: "#937231"
  ordinal-gold-3: "#ab8741"
  ordinal-gold-4: "#c49d50"
  ordinal-gold-5: "#deb360"
  ordinal-gold-6: "#f8c970"
typography:
  display:
    fontFamily: "Cinzel Variable, ui-serif, Georgia, serif"
    fontSize: "1.875rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "0.025em"
  headline:
    fontFamily: "Cinzel Variable, ui-serif, Georgia, serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: "0.025em"
  title-lg:
    fontFamily: "Cinzel Variable, ui-serif, Georgia, serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.56
    letterSpacing: "0.025em"
  title:
    fontFamily: "Cinzel Variable, ui-serif, Georgia, serif"
    fontSize: "1rem"
    fontWeight: 600
    lineHeight: 1.5
    letterSpacing: "0.025em"
  title-sm:
    fontFamily: "Cinzel Variable, ui-serif, Georgia, serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.43
    letterSpacing: "0.025em"
  title-part:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 600
    lineHeight: 1.375
  figure:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  body-reading:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.95rem"
    fontWeight: 400
    lineHeight: 1.625
  body:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  label:
    fontFamily: "Inter Variable, ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.33
rounded:
  sm: "0.25rem"
  md: "0.375rem"
  lg: "0.5rem"
  card: "0.75rem"
  full: "9999px"
spacing:
  inline: "0.5rem"
  group: "0.75rem"
  block: "1rem"
  block-wide: "1.25rem"
  gutter-wide: "1.5rem"
  section-row: "1.75rem"
  section-column: "2rem"
  page-end: "4rem"
components:
  button-primary:
    backgroundColor: "{colors.gold}"
    textColor: "{colors.gold-ink}"
    rounded: "{rounded.lg}"
    padding: "0 1rem"
    height: "2.5rem"
  button-primary-hover:
    backgroundColor: "{colors.gold-strong}"
  button-secondary:
    backgroundColor: "{colors.surface-3}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0 1rem"
    height: "2.5rem"
  button-secondary-hover:
    backgroundColor: "#322b21"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.lg}"
    padding: "0 1rem"
    height: "2.5rem"
  button-ghost-hover:
    backgroundColor: "{colors.surface-3}"
    textColor: "{colors.ink}"
  button-danger:
    backgroundColor: "rgb(224 100 90 / 0.15)"
    textColor: "{colors.bad}"
    rounded: "{rounded.lg}"
    padding: "0 1rem"
    height: "2.5rem"
  button-danger-hover:
    backgroundColor: "rgb(224 100 90 / 0.25)"
  button-sm:
    padding: "0 0.75rem"
    height: "2rem"
  input:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0 0.75rem"
    height: "2.5rem"
  card:
    backgroundColor: "rgb(22 19 15 / 0.9)"
    textColor: "{colors.ink}"
    rounded: "{rounded.card}"
    padding: "1rem"
  card-wide:
    padding: "1.25rem"
  card-header:
    textColor: "{colors.gold}"
    typography: "{typography.title}"
    padding: "0.75rem 1rem"
  badge:
    backgroundColor: "{colors.surface-3}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.label}"
    rounded: "{rounded.md}"
    padding: "0.125rem 0.375rem"
  badge-gold:
    backgroundColor: "rgb(220 174 80 / 0.15)"
    textColor: "{colors.gold-strong}"
  nav-link:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.md}"
    padding: "0.375rem 0.75rem"
  nav-link-active:
    backgroundColor: "rgb(220 174 80 / 0.15)"
    textColor: "{colors.gold-strong}"
  tab:
    textColor: "{colors.ink-muted}"
    padding: "0.625rem 0.75rem"
  tab-active:
    textColor: "{colors.gold-strong}"
  figure-value:
    textColor: "{colors.ink}"
    typography: "{typography.figure}"
  tooltip:
    backgroundColor: "rgb(29 25 20 / 0.95)"
    textColor: "{colors.ink}"
    rounded: "{rounded.lg}"
    padding: "0.5rem 0.75rem"
---

# Design System: Forever Raids

## Overview

**Creative North Star: "The Guild Ledger"**

A ledger the guild writes before each raid and reads back after it. Surfaces are near-black warm stone that rises in small tonal steps, divided by 1px hairlines. Gold is the one accent. It marks titles, links, the current tab or page, selected options, the primary action, focus and every boss kill. Cinzel, an inscriptional capital face, sets the titles. Inter sets everything else, figures included, with French number formatting.

Density is moderate. Body text is 0.875rem, labels are 0.75rem, and cards pad 1rem on phones and 1.25rem from 640px. Members mostly read, often on a phone from a Discord link, while officers edit on a desktop. Pages stack in one column on phones, and officer tools stay in their own card or row, apart from what members read.

The Récap tab extends the system for long reading. Figures stand unboxed between hairlines, callouts sit between two tinted rules with a drawn icon, part headings open under a hairline, and every chart has a table view. PRODUCT.md confirms one rejection. The site works in the spirit of the game's UI without imitating it, so it borrows the game's warmth, a capital title face and the class and quality colours, and none of its interface frames.

**Key Characteristics:**
- Warm near-black stone surfaces in four tonal steps, divided by 1px hairlines.
- One accent, gold, in two strengths, with a dark gold ink for text on a gold fill.
- Cinzel 600 for titles, Inter for everything else.
- Soft black shadows under cards, deeper ones only for layers that float.
- Corners from 0.25rem to 0.75rem, larger on larger elements.
- The turned square marks kills and list points.
- Class and item-quality colours keep the game's meaning.
- Charts with a table view, values printed on the chart, and two palettes validated on the card surface.

## Colors

A warm stone neutral, one gold accent, five status hues, the game's class and quality colours, and two chart palettes validated on the card surface.

### Primary
- **Guild Gold** (#dcae50): Card and section titles, links, the active tab's underline, the focus outline, selected options, filled kill diamonds, list points, the attendance bar and the primary button's fill.
- **Bright Gold** (#f1c96b): Gold text on a gold tint, as in the current page in the nav, the active tab label, the kill badge and gold badges. Also the Récap headline and the primary button's hover.
- **Gold Ink** (#1b1407): Text on a gold fill. It exists for the primary button.

### Neutral
- **Night Stone** (#0e0c0a): The page. The body adds a faint gold glow at the top, a 1200px by 500px radial gradient of gold at 7%, and darkens to #0b0a08 at the bottom, fixed to the viewport. The sticky header uses Night Stone at 85% under a medium backdrop blur.
- **Card Stone** (#16130f): Cards and Récap sections at 90% opacity, modals, sticky table heads, the patch behind a bar's value and the 3px halo behind chart text. The chart palettes were validated on it.
- **Raised Stone** (#1d1914): Inputs, idle segmented options, inset panels in working areas, hover on list and table rows, tooltips and toasts at 95%.
- **Hover Stone** (#27221a): Hover fills, the secondary button, neutral badges, progress and bar tracks, skeleton blocks.
- **Hairline** (#342c21): Card borders, the rule under card headers, dividers between figures and rows, the chart grid.
- **Strong Hairline** (#4f4331): Borders of controls, outlined diamonds for bosses still standing, the chart's base axis, the scrollbar thumb.
- **Parchment Ink** (#ece3cf): Text and values.
- **Muted Ink** (#a89a80): Subtitles, secondary text, inactive tabs and links, figure labels.
- **Faint Ink** (#8f8268): Hints, captions under figures, table heads, chart ticks, the dash of an empty cell.

### Status
Each status tints the same way. Badges put the hue as text on a 15% fill with a 35% border, and notice bars use a 10% fill.
- **Signal Green** (#6cc777): Confirmed sign-ups, a finished raid, success toasts, the healer icon.
- **Signal Amber** (#e3ad42): Late sign-ups, raids waiting to be closed, warnings, a raid over capacity, the ranged icon.
- **Signal Red** (#e0645a): Errors, absences, cancelled raids, destructive buttons, invalid fields, the melee icon.
- **Signal Blue** (#67aee6): Tentative sign-ups, planned raids, information notices and callouts.
- **Bench Lavender** (#a99ad8): Bench sign-ups ("Réserve") and nothing else.

The tank icon uses a pale blue (#8fb3ff) written into the component, not a token.

### Game conventions
- **Class colours** (cls-warrior to cls-druid): The game's values, for character names, a player's bar and a player's line. The components read the same values from src/shared/game/classes.ts.
- **Item quality** (q0 to q5): Poor, common, uncommon, rare, epic and legendary, on item names and icon rings. Enchant lines use uncommon green, as in the game's tooltips.

### Chart palettes
Both palettes were validated with the dataviz checks on Card Stone (#16130f) in dark mode, and they live in src/client/features/recap/format.ts. The validation covers that surface only. A chart on another surface needs the checks run again.
- **Categorical**, in this fixed order: amber (#d28e05), aqua (#00a888), orange (#e76624), blue (#338ced), magenta (#e24d8b), green (#0aac23), violet (#9887ef), red (#eb6263). Series n takes colour n and the list wraps after eight. Single-series bars and the small bars inside tables use amber.
- **Ordinal gold**, dim to bright: #7b5e22, #937231, #ab8741, #c49d50, #deb360, #f8c970. It colours the pulls of one boss. With n pulls, pull i takes step round(i * 5 / (n - 1)), so the latest pull is the brightest, and a lone series takes the brightest. A pull keeps its colour across the pulls list, the bars and the lines of a section.
- **Players**: a bar named after a player always takes the class colour. Lines take class colours only when every line is a player and no two share a class; otherwise they take a palette.

### Named Rules
**The Gold Kill Rule.** A boss kill is drawn in gold, as a filled gold diamond and a "Tué" badge. A boss still standing or a wipe stays in stone, with an outlined diamond or a neutral badge. Red never marks a wipe.

**The Kept Meaning Rule.** Class colours name a class and quality colours name an item's quality. They never decorate, and nothing else borrows them.

**The Validated Palette Rule.** Chart series take their colours from the two palettes above, in order, or from class colours. Adding a hue means running the same checks on #16130f first.

## Typography

**Display Font:** Cinzel Variable (with ui-serif, Georgia, serif)
**Body Font:** Inter Variable (with ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif)
**Label/Mono Font:** Labels use Inter. The platform monospace stack appears only in key and command chips and in file paths.

**Character:** Cinzel is a capitals-only face drawn from Roman inscriptions. Its lowercase letters render as small capitals, so a title written in sentence case reads as small caps. Inter is a plain sans that holds dense French text and numbers.

### Hierarchy
- **Display** (Cinzel 600, 1.875rem from 640px and 1.25rem to 1.5rem below, line-height 1.2, tracking 0.025em): Page titles and the raid title, in Parchment Ink.
- **Headline** (Cinzel 600, 1.5rem from 640px and 1.25rem below, line-height 1.33, tracking 0.025em): The Récap headline, in Bright Gold.
- **Title large** (Cinzel 600, 1.125rem, tracking 0.025em): Modal titles in Guild Gold, and upcoming raid card titles in ink that turn Bright Gold on hover. The guild name in the header uses this size with 0.05em tracking.
- **Title** (Cinzel 600, 1rem, line-height 1.5, tracking 0.025em): Card and Récap section titles, in Guild Gold.
- **Title small** (Cinzel 600, 0.875rem, tracking 0.025em): Sub-headings in Guild Gold, such as "Sommaire" and "Pour la prochaine fois".
- **Part title** (Inter 600, 0.95rem, line-height 1.375): Récap part headings in Guild Gold, a step under the Cinzel section title. An optional line under it uses Label size at 400 in Muted Ink.
- **Figure** (Inter 600, 1.5rem, line-height 1.25, tracking -0.025em): The value of a figure. A tone colour may tint the value.
- **Body reading** (Inter 400, 0.95rem, line-height 1.625, at most 62ch): The Récap summary, text blocks and takeaways. The officers' report uses the same leading and measure at 0.875rem.
- **Body** (Inter 400, 0.875rem, line-height 1.43): Default interface text, lists and tables.
- **Label** (Inter 500, 0.75rem, line-height 1.33, sentence case): Badges, table heads and tab counts. Figure labels and captions use the same size at 400.

### Named Rules
**The Titles Only Rule.** Cinzel sets page, card and section titles and nothing else. Part headings, chart titles, numbers, labels, buttons and sentences are Inter.

**The French Figures Rule.** Numbers follow French typography: a narrow no-break space (U+202F) between thousands and before % or a unit, a decimal comma, and durations written 3:40 or 1 h 06. Numbers in columns use tabular figures.

## Layout

Pages sit in a centred column at most 72rem wide, with 1rem gutters (1.5rem from 640px), 1.5rem above the content and 4rem below. The header sticks to the top. On phones its navigation drops to a row of its own and scrolls sideways. Blocks on the raid page and in the Récap stack 1.25rem apart, blocks inside most other tabs 1rem apart, and a tab panel starts 1.25rem under its tab bar.

The raid page is a back link, a header card, a tab bar and the tab panel. A finished raid opens on its Récap. From 1024px the Récap splits into a main column and a 17rem rail, 1.25rem apart. The rail sticks 5rem below the top of the screen, never grows taller than the screen minus 6rem, and scrolls on its own. The sommaire shows only from 1024px. On phones the other rail cards follow the main column.

Inside a Récap section, blocks sit on a grid. It has one column on phones and, from 1024px, two columns 2rem apart with 1.75rem between rows. Two half blocks share a row, and everything else spans the width. Figures follow their container, not the screen. They take two columns when the container is narrow, one row of up to five from a 36rem container, and two rows past five.

Charts measure their own width. The line plot is 220px tall, or 180px under 480px. Two to four lines are named at their ends at every width, with the last value from 520px. A line that ends in the last sixth of the axis has its name in a column right of the plot. Names sit at least 16px apart, and names that would overlap are centred as a group on their lines' ends, so of two lines that end together one name goes above and one below. A legend above the plot replaces the names when there are more than four lines, or when the column would take more than 40% of the chart's width.

Breakpoints are Tailwind's defaults (640px, 768px, 1024px and 1280px). Most responsive changes happen at 640px.

### Named Rules
**The Edge Fade Rule.** A sideways scroller that hides content, such as the tab bar or a wide table, fades 28px at the hidden end, and only while something is hidden. The tab bar scrolls the active tab clear of the fade.

## Elevation & Depth

Depth comes from tone first and shadow second. The page is Night Stone. Cards are Card Stone at 90% with a Hairline border. Anything raised inside a card, such as an input, a tooltip or an inset panel, is Raised Stone, and hover lifts a fill to Hover Stone. Shadows are soft and black. Cards sit on a low one. Menus, tooltips, toasts, modals and a dragged chip get deeper ones.

### Shadow Vocabulary
- **Card rest** (`box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.2), 0 4px 6px -4px rgb(0 0 0 / 0.2)`): Every card, Récap section and raid card.
- **Float** (`box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.4), 0 8px 10px -6px rgb(0 0 0 / 0.4)`): Chart tooltips and toasts, with a small backdrop blur.
- **Drag** (`box-shadow: 0 20px 25px -5px rgb(0 0 0 / 0.6), 0 8px 10px -6px rgb(0 0 0 / 0.6)`): A player chip while it is dragged between groups.
- **Modal** (`box-shadow: 0 25px 50px -12px rgb(0 0 0 / 0.6)`): Dialogs, over a black backdrop at 70% with a 2px blur.
- **Gold edge** (`box-shadow: inset 0 1px 0 rgb(255 255 255 / 0.25)`): The top highlight of the primary button.

### Named Rules
**The Stone Steps Rule.** Raise an element by one stone step before reaching for a shadow: Night Stone, Card Stone, Raised Stone, Hover Stone.

## Shapes

Corners grow with the element. Cards, modals and empty states round at 0.75rem. Buttons, inputs, segmented options, notices, toasts, tooltips and inset panels round at 0.5rem. Badges, nav links, icon buttons and game icons round at 0.375rem. Inline links, counters and key chips round at 0.25rem. Progress tracks and status dots are fully round. Chart bars are 14px tall and round only their right end.

Borders are 1px. The active tab's 2px gold underline and the 1.5px dashed reference and event lines in charts are the exceptions. Empty states use a dashed Strong Hairline border.

Game icons come from the Wowhead CDN at 16, 20, 28, 40 or 56px, with 0.375rem corners and a near-black 1px border. Interface icons are drawn inline in SVG on a 20-unit grid, with strokes of 1.8 to 2 and round caps and joins. Role icons are filled shapes on a 24-unit grid.

### Named Rules
**The Diamond Rule.** The turned square is the site's mark. A filled gold diamond is a kill, 12px in the boss strip and 8px in boss lists and badges, and an outlined one in Strong Hairline is a boss still standing. Gold diamonds of 6px at 80% are the points of Récap lists and takeaways, and 10px diamonds in a tone mark timeline events. Sign-up statuses, sub-points and the raid header's notes keep round dots.

## Components

### Buttons
Quiet stone buttons, with gold kept for the one that completes the task.
- **Shape:** 0.5rem corners and a 1px border. Medium is 2.5rem tall with 1rem side padding and 0.95rem text. Small is 2rem tall with 0.75rem padding and 0.875rem text. Icons sit 0.5rem from the label.
- **Primary:** Guild Gold fill, semibold Gold Ink text, a Bright Gold border at 60% and the gold edge highlight. It completes a task, such as signing up, saving, closing the raid or logging in.
- **Hover / Focus:** Primary hover fills Bright Gold. Colours change over 150ms. Focus shows the global 2px Guild Gold outline with a 2px offset. Disabled buttons drop to 50% opacity, and a loading button swaps its icon for a spinner and sets aria-busy.
- **Secondary (default):** Hover Stone fill, Strong Hairline border, Parchment Ink text. Hover goes one step lighter (#322b21) with a gold border at 50%.
- **Ghost:** No fill and no border, Muted Ink text. Hover adds a Hover Stone fill and Parchment Ink.
- **Danger:** Signal Red text on red at 15% with a 40% border, and 25% on hover. A destructive action asks inline ("Supprimer ?", then confirm or cancel) instead of opening a dialog.

### Chips
- **Style:** Badges have 0.375rem corners, a 1px border, Label type and 2px by 6px padding. Each tone is the hue as text on a 15% fill with a 35% border. Neutral is Hover Stone with Muted Ink and a Strong Hairline border. Gold uses Bright Gold text and a 40% border.
- **State:** Sign-up statuses map to tones. Présent is green, En retard amber, Peut-être blue, Réserve lavender and Absent red. The kill badge puts an 8px gold diamond before "Tué", while "Pas tué" and a wipe with the boss's remaining health stay neutral. The chosen option in a segmented control turns gold, and the chosen status in the sign-up picker takes its tone with a 1px ring in the same colour.

### Cards / Containers
- **Corner Style:** 0.75rem.
- **Background:** Card Stone at 90%.
- **Shadow Strategy:** Card rest, see Elevation & Depth.
- **Border:** 1px Hairline. A Hairline rule separates the header from the body.
- **Internal Padding:** 1rem on phones and 1.25rem from 640px. The header pads 0.75rem by 1rem, with 1.25rem sides from 640px. It holds the Cinzel title in Guild Gold, an optional 0.875rem Muted Ink subtitle under it, and actions on the right that wrap.
- **Empty states:** A dashed Strong Hairline border, 0.75rem corners, a centred 1.125rem Cinzel title in ink at regular weight and 0.875rem muted text.
- **Inset panels:** Working areas, such as forms, editors, the armory import and the officer tray under a roster row, group controls in a Raised Stone box with a Hairline or Strong Hairline border and 0.5rem corners. Récap blocks never use one.

### Inputs / Fields
- **Style:** 2.5rem tall, 0.5rem corners, Raised Stone fill, Strong Hairline border, 0.75rem side padding and a Faint Ink placeholder. The label sits 0.375rem above in 0.875rem medium ink, and the hint sits below in 0.75rem Faint Ink.
- **Focus:** The border turns Guild Gold and no outline is drawn. Hover lightens the border to #5d4f3a.
- **Error / Disabled:** An invalid field takes a Signal Red border, and the error replaces the hint in 0.75rem red, tied to the field with aria-describedby. Disabled fields drop to 60% opacity. Checkboxes use the gold accent colour.
- **Segmented control:** Options in a wrapping row with 0.5rem corners, Raised Stone fill and Muted Ink at rest. The chosen one has a Guild Gold border, a gold fill at 15% and Bright Gold text. Arrow keys move the choice.

### Navigation
- **Header:** 0.875rem medium links in 0.375rem pills with 0.375rem by 0.75rem padding. They rest in Muted Ink and take a Hover Stone fill on hover. The current page is Bright Gold on gold at 15% and carries aria-current. On phones the nav takes its own row and scrolls sideways.
- **Tabs:** A row over a Hairline rule. Each tab is 0.875rem medium with 0.625rem by 0.75rem padding. The active tab has a 2px Guild Gold underline and Bright Gold text, and its count pill sits on gold at 20%. Arrow keys move between tabs.
- **Back link:** 0.875rem Muted Ink with a left chevron, gold on hover.

### Character name
Every player appears the same way. The 20px spec icon comes first, then the first name in semibold class colour, with the surname added when another roster character shares the first name. A click opens the character panel, and the name underlines on hover and focus. In charts and rich text it drops the icon. Next to a chart line, the name wears the class colour only when the line does. Beside lines in palette colours, names stay in Muted Ink.

### Figures
Numbers for the Récap lead and stats blocks, with no box around them. Each figure has a label above in 0.75rem Muted Ink, the value in Figure type, and an optional hint below in 0.75rem Faint Ink. Hairlines divide figures and never surround them.

### Callout
A takeaway, warning or note inside a Récap section. It sits between two rules in its tone, the hue at 45% or red at 50%, with a 20px drawn icon in the hue. Ok gets a check in a circle, warn and bad a triangle, info and neutral an i in a circle, and gold, the default, a diamond. The title is semibold in the hue and the text is 0.875rem ink. It draws no box. A rule that would double the section's edge, or the rule above the next part heading, is left out.

### Boss strip
One diamond per boss in instance order, filled gold when killed and outlined when not, with a gap where the route splits at a gate or a wing. The count follows, such as "4/8 boss", with the numbers in semibold tabular ink. Each diamond has a title and a screen-reader name.

### Charts
- **Frame:** Title in 0.875rem semibold ink, caption in 0.75rem Muted Ink, and a ghost toggle, "Tableau" or "Graphique", that swaps the chart for a table of the same values.
- **Ranked bars:** 14px bars, rounded at the right end, beside a right-aligned label column of 7.5rem (9.5rem from 640px). The value follows the bar on a Card Stone patch, so a reference line never runs through it. Hover or focus brightens the bar to 1.18 over 150ms and shows its note. A reference value is a 1.5px dashed Faint Ink line, labelled under the chart.
- **Lines:** 2px lines with round joins, a 10% wash under a lone series, and 8px end dots ringed with 2px of Card Stone. A name away from its line's end has a 1px leader in the line's colour at 80%, drawn under the dots. The leader leaves the dot upward or downward, then runs level to the name, and it breaks 8px either side of another line's end dot so it never seems to come from that dot. The grid is Hairline, the base axis Strong Hairline, ticks 11px Faint Ink, and axis names and event labels Muted Ink over a 3px Card Stone halo. Events and references are 1.5px dashed lines, 6px on and 4px off. A crosshair and a tooltip follow the pointer or the arrow keys.
- **Pulls:** One row per pull on shared columns, holding the label and time, an 8px track filled in the pull's ordinal gold, the outcome badge, the duration and the deaths. On phones the track moves under its row.
- **Timeline:** Times right-aligned in a 3rem column, 10px diamonds in their tone on a 1px Hairline spine.
- **Tables:** 0.875rem text, heads in Label type and Faint Ink over a Hairline, rows divided by Hairline at 50%, numbers right-aligned and tabular, players as character names, and optional 64px amber bars beside numbers from 640px.

### Modal and toasts
- **Modal:** A native dialog with 0.75rem corners, Card Stone, a Strong Hairline border and the modal shadow. The header holds a 1.125rem Cinzel title in Guild Gold and a close button, and the footer right-aligns its actions over a Hairline. Widths are 28rem, 36rem, 48rem and 64rem.
- **Toasts:** Bottom centre, 0.5rem corners, 0.875rem text, the float shadow and a backdrop blur. Success is green on a dark green tint, errors red on a dark red tint, information ink on Raised Stone. Errors stay at least 6 seconds.

## Do's and Don'ts

### Do:
- **Do** build each view from the stone tokens: a Night Stone page, Card Stone cards at 90% with a 1px Hairline border and 0.75rem corners, Raised Stone for inputs and floating layers, Hover Stone for hover.
- **Do** keep Guild Gold for titles, links, the current tab or page, selected options, the primary action, focus and kills.
- **Do** set page, card and section titles in Cinzel 600 with 0.025em tracking, and everything else in Inter, part headings and chart titles included.
- **Do** show players with the character name: spec icon, class colour, and the surname when the first name is shared.
- **Do** give each chart a title, a caption and a table view, and print values on the chart at bar ends and line ends.
- **Do** colour chart series from the categorical palette or the ordinal gold, in order, or with class colours: always for a player's bar, and for lines when each one is a player of a different class.
- **Do** separate figures with hairlines, with the label above in 0.75rem, the value in Inter 600 at 1.5rem and the hint below.
- **Do** format numbers in French and set number columns in tabular figures.
- **Do** draw icons inline in SVG in currentColor, on a 20-unit grid with round caps, labelled in French or hidden from screen readers.
- **Do** fade the hidden end of a sideways scroller over 28px.

### Don't:
- **Don't** imitate the game's interface. PRODUCT.md asks for the spirit of the game's UI without imitating it, so take its warmth and its title face, not its frames or textures.
- **Don't** use class or item-quality colours for anything but a class or a quality, and don't adjust their values. A player's name beside a line of another colour stays in Muted Ink.
- **Don't** draw a wipe or a boss still standing in red. Red is for errors, absences and destructive actions.
- **Don't** put a box inside a Récap section card. Récap blocks group with hairlines and space.
- **Don't** hide a value behind a tooltip. A tooltip repeats what the chart or its table already shows.
- **Don't** let colour carry meaning alone. Kills carry "Tué" and a screen-reader name, roles carry an icon, statuses carry a label.
- **Don't** put a small label above a title. A title stands alone, with its subtitle under it.
- **Don't** use a typed character such as ✓, ✗, ✕, ▲ or → as an icon.
