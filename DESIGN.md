---
name: Runsheet Studio
description: Service plans and serving schedules for Favor Church. Sage ground, deep green navigation, white surfaces, Favor orange as the only accent.
colors:
  bg: "#e8eee5"
  sunk: "#d8e2d4"
  surface: "#ffffff"
  ink: "#121411"
  muted: "#485347"
  rule: "#c6d1c1"
  rule-2: "#8e9c88"
  accent: "#f45500"
  accent-text: "#a53400"
  accent-soft: "#ffe2d2"
  link: "#005f79"
  focus: "#005eb8"
  ok: "#24583f"
  warn: "#8a4b00"
  bad: "#a8261c"
  ok-soft: "#d3e6da"
  warn-soft: "#ffeacc"
  bad-soft: "#fde3df"
  nav-bg: "#18291f"
  nav-ink: "#eef3ea"
  nav-muted: "#a7b9a8"
  nav-cur: "#284033"
  p-hover: "#2c3a30"
  focus-on-dark: "#9cc8ff"
  warn-on-dark: "#ffc46b"
  bad-on-dark: "#ffb4a8"
  link-on-dark: "#9fd8ea"
  accent-on-dark: "#ff9a5c"
  cmp-hl: "#ffe680"
  day-sat: "#005eb8"
  day-sun: "#b3123a"
  classic-bg: "#fcfcfb"
  classic-sunk: "#eeeeec"
  classic-ink: "#111111"
  classic-muted: "#4a4a48"
  classic-rule: "#d8d8d5"
  classic-rule-2: "#8c8c88"
  classic-link: "#111111"
  classic-nav-bg: "#141414"
  classic-nav-ink: "#f4f4f2"
  classic-nav-muted: "#b2b2ae"
  classic-nav-cur: "#2c2c2b"
typography:
  page-title:
    fontFamily: "Favorvetica Bold, Arial, sans-serif"
    fontSize: "28px"
    fontSizeFrom600: "36px"
    fontWeight: 700
    lineHeight: 1.05
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Favor Sans, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 400
    lineHeight: 1.5
  control:
    fontFamily: "Favor Sans, Arial, sans-serif"
    fontSize: "15px"
    fontWeight: 700
    lineHeight: 1.2
  small:
    fontFamily: "Favor Sans, Arial, sans-serif"
    fontSize: "13px"
    lineHeight: 1.45
  table-text:
    fontFamily: "Inter (Medium as regular, Bold), Arial, sans-serif"
    fontSize: "16px"
    letterSpacing: "-0.0187em"
  scale:
    t-2xs: "10px"
    t-badge: "11px"
    t-xs: "12px"
    t-s: "13px"
    t-m: "15px"
    t-b: "16px"
    t-l: "18px"
    t-xl: "22px"
    t-2xl: "28px"
    t-3xl: "36px"
rounded:
  r1: "6px"
  r2: "12px"
  r-round: "999px"
  home-card-r: "16px"
spacing:
  s1: "4px"
  s2: "8px"
  s3: "12px"
  s4: "16px"
  s5: "24px"
  s6: "32px"
  s7: "48px"
  touch: "44px"
  cell: "40px"
  row-min: "64px"
  row-quiet: "52px"
  time-col: "92px"
  rail: "240px"
  rail-min: "72px"
  tab-h: "60px"
  side: "400px"
  ws-side-mid: "320px"
  ws-bar1-h: "60px"
  ws-bar2-h: "48px"
  ring: "3px"
  ring-offset: "2px"
components:
  button:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    borderColor: "{colors.ink}"
    rounded: "{rounded.r1}"
    height: "{spacing.touch}"
  button-hover:
    backgroundColor: "{colors.sunk}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.r1}"
  button-primary-hover:
    backgroundColor: "{colors.p-hover}"
  button-danger:
    textColor: "{colors.bad}"
    borderColor: "{colors.bad}"
  button-quiet:
    textColor: "{colors.link}"
  input:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.rule-2}"
    rounded: "{rounded.r1}"
    height: "{spacing.touch}"
  popover:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.ink}"
    rounded: "{rounded.r2}"
  dialog:
    backgroundColor: "{colors.bg}"
    borderColor: "{colors.ink}"
    rounded: "{rounded.r2}"
  toast:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.bg}"
    rounded: "{rounded.r1}"
  nav:
    backgroundColor: "{colors.nav-bg}"
    textColor: "{colors.nav-muted}"
  nav-current:
    backgroundColor: "{colors.nav-cur}"
    textColor: "{colors.nav-ink}"
    markColor: "{colors.accent}"
  count-badge:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.r-round}"
  home-card:
    backgroundColor: "{colors.surface}"
    borderColor: "{colors.rule}"
    rounded: "{rounded.home-card-r}"
  live-badge:
    backgroundColor: "{colors.accent-soft}"
    textColor: "{colors.accent-text}"
    rounded: "{rounded.r-round}"
---

# Design System: Runsheet Studio

This file describes the look that is on `main` as of 2 January 2027 (version 2.23.4). It is a description, not a plan. Read it before you design or change a screen, and update it in the same pull request when the look changes.

Where the values come from:

| Group | Source file |
|---|---|
| Colours, type scale, spacing, radii, sizes, layers, both looks | [src/v3/styles/tokens.css](src/v3/styles/tokens.css) |
| Buttons, fields, tags, popovers, sheets, toasts, rows, rail | [src/v3/styles/v3.css](src/v3/styles/v3.css) |
| Page bar, tab bar, dark service header | [src/v3/shell/shell.css](src/v3/shell/shell.css) |
| Fonts | [src/v3/styles/fonts.ts](src/v3/styles/fonts.ts), files in `public/fonts/favor` and `public/fonts/inter` |
| Text size, font choice, look choice | [src/v3/type-controls/type-controls.css](src/v3/type-controls/type-controls.css), [look.ts](src/v3/type-controls/look.ts) |
| Motion | [src/v3/motion/tokens.ts](src/v3/motion/tokens.ts), mirrored in tokens.css |
| Browser bar colour | [src/lib/theme-color.ts](src/lib/theme-color.ts) |
| Logo and icon | [src/v3/ui/Logo.tsx](src/v3/ui/Logo.tsx), files in `public/v3/logo` |

Two tests keep the code honest: [src/v3/ui/\_\_tests\_\_/tokens.test.ts](src/v3/ui/__tests__/tokens.test.ts) fails when a V3 stylesheet holds a raw colour or an off-scale length, and [src/v3/motion/\_\_tests\_\_/cssTokens.test.ts](src/v3/motion/__tests__/cssTokens.test.ts) fails when the motion values drift.

A code comment that cites a bare "DESIGN.md A1" or "DESIGN.md B2" means that feature's own design record (for sections, [docs/v3/255-sections/DESIGN.md](docs/v3/255-sections/DESIGN.md)), not this file.

## Overview

Runsheet Studio is a working tool for the people who plan and run a church service: a timeline of activities with times, people and notes, used on a phone backstage and on a laptop while planning. It reads as Favor but has its own scheme, so it is not mistaken for another Favor app. Rico, 13 December 2026: "Cream still feels generic ... i need a different branding scheme for runsheets" and "dark green looks like the best one. lock that in".

Screens: Home, Roster, Services, Songs, one workspace per service (Cards and Table views, Compare, version history), sign-in, and an offline page. Routes are listed in [docs/v3/README.md](docs/v3/README.md).

## Colors

- **Ground and surfaces.** The page is sage (`--bg`). Cards, inputs, popovers and activity rows are white (`--surface`). Past and pressed things sit on `--sunk`.
- **Navigation chrome.** The rail, the phone tab bar, page bars under 900 px and the service header at every width are deep green (`--nav-bg`) with light text. Inside the chrome the status, link and focus colours swap to their `-on-dark` values.
- **One accent.** Favor orange (`--accent`) marks the current nav item, the Roster count, dots and Live. Orange text on a light ground uses `--accent-text`, because plain orange fails contrast. Text on an orange fill is dark ink, not white.
- **Status** is `--ok`, `--warn`, `--bad` as text colour, with the matching `-soft` tint for a note box. Status is never colour alone: it always carries a word.
- **Lines.** `--rule` divides rows. `--rule-2` edges form controls. `--ink` edges buttons, popovers and dialogs.
- **Venue pills** use eight muted tint and text pairs, `--tone-1` to `--tone-8`. None is orange, red or blue. SAT is blue and SUN is red on the date tile, the day word only. Rico, 29 December 2026: "SAT blue and SUN red (only the day word). Weekdays as is."
- **Global services** show on every campus on the dark navigation ground with a "Global" mark. Rico, 26 December 2026: "global services & runsheets should show up on all campuses but with a different color (like a contrasted variant)".
- **Compare** marks a changed value with `--cmp-hl` and a darker underline.
- Stylesheets under `src/v3` hold no raw colour. Add a token in tokens.css first.

### The two looks

People pick a look in the Aa sheet and in the one-time welcome. It is saved per device and applied before paint: Classic sets `data-look="classic"` on `<html>`, and Rosemary carries no attribute.

| Look | Stored as | What changes |
|---|---|---|
| Rosemary (default) | `green` | The values at the top of this file |
| Classic | `classic` | Neutral black, white and grey for ground, lines, ink and chrome (`classic-*` above). Links turn ink. |

Both looks keep the orange accent, the status colours, the compare highlight and the focus ring. A new colour token needs a Classic value when it is a ground, a line or an ink.

## Typography

- **Favorvetica Bold** is for page titles, date numerals and the brand wordmark only.
- **Favor Sans** 400 and 700 is the interface font and the default in the Cards view.
- **Inter** (Medium as regular, Bold as bold) is the default in the Table, the compare table and the activity editor, tracked at `--tc-track`. Rico, 20 December 2026: "Can you kern letter-spacing of runsheet on inter so that it follows how favor.church/mnl website inter is kerned?"
- Numbers are tabular everywhere (`font-variant-numeric: tabular-nums` on the root).
- Sizes come from the scale `--t-2xs` to `--t-3xl`. A few places step off it. Home's date and card time grow with the screen (`--home-date-size`, 36 to 58 px, and `--home-time-size`, 28 to 40 px). The Roster table text and its phone tabs are 14 px, and the Roster phone title shrinks on narrow screens ([leader.css](src/v3/roster/leader/leader.css)). The Table's confirm heading is 24 px. The welcome's small preview uses 9 px.
- **Runsheet text size.** The Aa sheet scales the runsheet content (all of the Cards timeline and all of the Table) in seven steps: 0.625, 0.75, 0.875, 1, 1.125, 1.25, 1.5. Row padding steps with it. Chrome and the service header keep the fixed scale. Rico, 20 December 2026: "allow 2 more levels of smaller font please than the smallest one in design" and "Pls affect everything in timeline and bulk edit." A new piece of runsheet content must use the scale tokens so it follows the size; check it at the smallest and the largest step.
- The Aa sheet has two Font buttons, Inter and Favorvetica, saved per device. The Favorvetica choice sets the content in Favor Sans.

## Layout and breakpoints

Media queries may use only the widths listed in tokens.test.ts. The main ones:

| Width | What happens |
|---|---|
| under 600 | Phone. 16 px gutters. Dialogs are bottom sheets with a grabber. Page title 28 px. |
| 600 and up | Dialogs are centred cards. Page title 36 px. |
| under 900 | Bottom tab bar, 60 px plus the safe area: three tabs, and a fourth, Runsheet, while a service is open or running. Page bars are deep green, edge to edge. |
| 900 and up | Left rail, 240 px, collapsing to 72 px. Page bars sit on the sage ground with a rule under them. The service header is two dark bars, 60 and 48 px. |
| 1180 and up | The service workspace gets a right column, 320 px wide. |
| 1440 and up | The right column is 400 px. |

Smaller steps exist at 380, 420, 720, 760 and 820 px, and for landscape phones 500 and 560 px high.

- Touch targets are 44 px (`--touch`). Table cells are 40 px (`--cell`).
- Spacing is the seven steps 4 to 48 px. The only literal lengths allowed in a stylesheet are 1 and 2 px hairlines and nudges.
- The rail collapse button sits beside the logo and folds into the logo when the rail is collapsed. Rico, 13 December 2026: "a sidebar collapser like chatgpt beside the logo on desktop."
- In the Table only the column header stays while scrolling. The service header, the tools and Key roles scroll away. Rico, 25 December 2026: "stop keeping upper 3 rows fixed."
- The service title bar and toolbar are dark green on desktop too. The column header and section headings stay light. Rico, 31 December 2026: "I want top 2 bars here dark green on desktop too, like how mobile's is dark green".
- On Songs, Find, Filters, New song and the account button share the page bar's one row with the title, and the row stays while the list scrolls. Filters and sort are folded behind Filters, which shows a number while one is on. The column header stays under the row. Rico, 1 January 2027: "keep it fixed above even while scrolling. preferrably it moves to the right same area as the "Songs" header with filters folded".
- No empty bands on a phone: a page bar without a sub line is one row high.
- A floating control on desktop sits at the right edge of the content and never covers the right column (Rico, 20 December 2026: "Desktop location should wrap the content's right still on desktop.").

## Shape and depth

- Radius: 6 px for controls, 12 px for surfaces (popovers, panels, dialogs), round for avatars, pills and floating buttons. Home cards are 16 px.
- The look is flat and ruled. Depth comes from 1 px lines, not from shadows.
- One shadow (`--shadow`) for things that float: popovers, toasts, the floating View and Aa buttons. Home cards have a faint shadow that deepens on hover.
- The scrim behind a dialog is `--scrim`.
- Layers, low to high: floating buttons and sticky bars 20, tab bar 30, scrim 40, sheet 50, popover 60, toast 70.

## Components

Shared pieces are in [src/v3/ui](src/v3/ui). Use them before writing a new one.

| Component | Rest | States |
|---|---|---|
| Button `.v3-btn` | 44 px high, 1 px ink border, transparent, 15 px bold | Hover: sunk fill. Press: scales to 0.96, except inside bars and chrome. Disabled: 50 % opacity. Busy: 75 % opacity, progress cursor. |
| Primary `.v3-btn-primary` | Ink fill, page-ground text | Hover: `--p-hover` |
| Quiet `.v3-btn-quiet` | No border, underlined link colour, regular weight | |
| Danger `.v3-btn-danger` | Red border and text, no fill | |
| Icon button `.v3-btn-icon` | 44 by 44, no border. 40 by 40 in the second service bar from 900. | Needs an accessible name |
| Segmented switch `.v3-seg` | Ink border, 44 px parts | Pressed: sunk fill, bold, 3 px ink line at the bottom |
| Input `.v3-inp` | White, `--rule-2` border, 16 px text, 44 px high | Focus: blue border and ring. Invalid: 2 px red border with the error text under it. |
| Tag `.v3-tag` | 13 px bold coloured text, no fill | ok, warn, bad, quiet |
| Note `.v3-note` | Sunk box, 6 px radius | warn, bad, ok tints |
| Avatar | 44 px circle with initials, 24 px small | A photo covers the initials once it has loaded |
| Popover and menu | White, ink border, 12 px radius, shadow, options 44 px high | Checked option is bold. Danger option is red. |
| Dialog | Under 600 a bottom sheet, up to 92 % of the height, with a grabber. From 600 a centred card with an ink border. A full sheet is a right side panel from 600. | Footer buttons fill the width on a phone and sit right from 600 |
| Songs list row | A muted 14 px music note before every title, as on a song's line in a runsheet. Second lines, the songwriters and the Double and Archived labels start at the title. A song with an Artist, the band or performer, has it on a line under the title, and on a phone before the songwriters. One without shows nothing for it. Rico, 2 January 2027: "Have a separate artist field too". 50 songs per page. Rico, 2 January 2027: "Where's the song emoji beside the title?" | |
| Songs and Songwriters switch | A segmented switch over the list, full width on a phone. Songwriters is a list A to Z, 50 per page, "No songwriter" last. Under 900 px a raised white band for each letter, and per person the name, the number of songs and one muted line of the songs sung last. From 900 px raised cards, two across and three from 1180 px, with a 4 px edge and the number in the colour of the last sung song's theme. Rico, 2 January 2027: "Design it so it doesn't look flat" and "A mobile, B desktop". One opens its songs in the normal list, with "All songwriters" and the name over it. No Filters beside Find. Rico, 2 January 2027: "I'd also like a switcher to artists"; the name is his choice, as the artist line of a song names its songwriters. | |
| Songs page control | Under 900 px a white pill that floats over the list, centred above the tab bar: Previous, "2 of 10", Next. It rests under the last row, so it hides none. A clear swipe left or right turns the page too. From 900 px it stays under the list and says which songs. Rico, 2 January 2027: "make it easier to navigate on mobile by keeping left right buttons floating" | Muted on the first and last page |
| A to Z in Songs and Songwriters | Every letter and "#" for numbers and signs. Under 900 px a tall bar at the right edge, 44 px wide, on the page's ground beside the list. A drag shows the letter large, and lifting goes there. From 900 px, and on a low screen, one row over the list that stays while it scrolls. A letter on another page turns the page. In Songs only while sorted by title. Rico, 2 January 2027: "it's good to have an A to Z navigation in songs" | The letter of the first row in view is deep green. One with no entry is light and muted, and does nothing. |
| Song window | From 900 px a centred window, 896 px wide and 50 to 90 % of the height, over the Songs list. Deep green head, white body in two columns: lyrics left; charts, video and Sung right. The Artist, where there is one, is the first of the facts, on a row of its own. Under 900 px the song is a page. | Edit opens in the same window, with Cancel and Save at its foot |
| Song video | A YouTube frame, full width, 16:9, 12 px radius, with a small link to YouTube under it, at every width | |
| Toast | Ink fill, bottom right, above the tab bar under 900 | Its action keeps a 44 px target |
| List row | 64 px minimum, divided by rules, optional date tile | Hover: sunk |
| Activity row | Time column 92 px at the default text size (80 px under 600), bold start time, muted length, title, people | Past: sunk ground and muted text. Open: chevron turns. |
| Section heading | Page ground under an ink rule, 18 px title, its time at the right | Activities under it stay white |
| Nav item | Muted light text on deep green | Current: bold, with a 3 px orange mark that slides between items. In the rail it also gets a lighter green fill; in the phone tab bar it does not. The Runsheet link of a running service is different: when current it has no mark and no green fill, and sits on a soft orange tile with orange text. |
| Count badge | 18 px orange pill, dark ink text | |
| Venue pill | Round, 12 px bold, one of eight tones | As a filter chip, pressed swaps tint and text |
| Home card | White, 16 px radius, rule border | Hover: darker border, deeper shadow |
| Live badge | Soft orange pill, uppercase, with a pulsing orange dot | Reduced motion: the dot is steady |
| Loading | Grey shapes in the page's own boxes, then the last saved screen, with small spinners | Only the spinner animates, except in Compare, where the grey shapes pulse |

Rules that shape the components:

1. No extra chrome. No Done button where a click outside closes, one word on a button where one word works, panels show only while in use, sheets stay small. Rico, 20 December 2026: "Remove done. Clicking outside closes it too." and "Smaller modal pls. Keep minimalist". Undo and Redo are hidden when empty under 900 px (Rico, 30 December 2026: "Hide undo / redo also if they're empty."). From 900 px, and from 600 px beside the day's tabs, they stay in place, disabled.
2. A create action is the whole row with a muted plus at the right. Rico, 20 December 2026: "make the entire row of button and then there is a plus at the right which is vertically centered and a bit muted".
3. The two view buttons show their names, Cards and Table. Rico, 25 December 2026: "name the "cards" and "table" views pls instead of just icons."
4. A running service reads as live everywhere: the pulsing badge on Home, and Live beside the time in the workspace. Rico, 20 December 2026: "A live running runsheet should show live indicator in the home, pulsing, and the orange tab too shouldn't be hidden".
5. Past items get muted text and the sunk ground, and can collapse into an Earlier band. Rico, 13 December 2026: "the past timestamps shown should not only mute the text, but also use the muted green background."
6. A control covers every surface it fits: what can be edited in Cards can be edited in the Table (Rico, 20 December 2026).
7. Follow conventions people know. A view switch writes a URL parameter so Back steps between views. A dialog closes back to the view under it. The Table moves like a spreadsheet: Enter moves down, Shift+Enter makes a new line. Pinch zoom scales the whole table. Rico, 20 December 2026: "Move down, like excel. Shift enter creates newline."
8. Opening the app shows shapes and then the last saved screen, never a full-screen wait. Rico, 29 December 2026: "can you show instead skeleton view of signed in runsheet with a more subtle signing in with loading icon somewhere?"
9. Align by eye: a title centres on the logo beside it (`--title-cap-shift`). Rico, 30 December 2026: "make sure the center of the H is aligned with the center of the logo."
10. Icons are Heroicons 24 outline, drawn at 16, 20 or 24 px.
11. In the Table's cell menus, "Clear contents" empties the selected cells and sits above the line. The red entry under the line, "Delete row", "Delete 3 rows" or "Delete section", asks first. The question names the rows and says what moves, and it opens on Cancel. Rico, 2 January 2027: "add a "Clear contents" (so that it's easy to remove contents of one cell) and change Delete Activity to Delete row (or x rows for multiple) with confirm."
12. While the on-screen keyboard is open, the Save bar takes no room and shows no buttons. In the Table only the cell bar with Done stays above the keyboard. Cancel and Save come back when the keyboard closes. Rico, 2 January 2027: "When keyboard is open, can you only show the "Done" part and save/cancel only shows up when keyboard is out of focus".
13. A song opens in a window over the list on a computer, not in a third column. Rico, 1 January 2027: "I see that it opens a third column. but actually i prefer a modal to open the song, similar to runsheet v1's". Its video plays in the window on a phone too. Rico, 1 January 2027: "Watch on Youtube for mobile should show embedded youtube frame too."

### Rules kept from built feature designs

Most of the design records of issues 308 and 335 are archived in [docs/history.jsonl](docs/history.jsonl). What still holds from them and from the undo and welcome designs:

- **Apply to other services (issue 308).** After a save, one line under the service header: 44 px high, sunk ground, 13 px text, with an underlined Review link ([apply.css](src/v3/apply/apply.css)).
- **Undo toasts** stay 10 seconds.
- **Team grid for viewers (issue 335).** A 24 px photo or initials per entry, a "View only" label, and Declined shown muted with a quiet tag, never red ([viewer.css](src/v3/roster/viewer/viewer.css)).
- **Welcome (issue 521).** One dialog, "Look and text size", once per device. Behaviour is in [docs/v3/README.md](docs/v3/README.md), exact sizes in [docs/v3/521-welcome/HANDOFF.md](docs/v3/521-welcome/HANDOFF.md).

### Logo and app icon

The mark is a light green rounded diamond with a white three-line sheet and orange along its full right side. The app icon puts it on a dark green rounded square. Use `RunsheetIcon` (with `onDark` inside the chrome) and `RunsheetLockup` (sign-in). The icon is locked (Rico, 30 December 2026: "Yep lock that icon in."). The logo keeps its own proportions everywhere: set one dimension and leave the other on auto. Rico, 26 December 2026: "This is forbidden for our logo", about a stretched logo.

## Motion

- Hover and disclosure: 100 to 240 ms on `--ease`. A button press springs back on `--m-spatial-fast`. The rail collapses over 240 ms.
- Most movement uses the spring tokens `--m-spatial-*`, and most fades use `--m-effects-*`. The Aa button and the opening of its sheet move on `--m-effects-*`, so they do not overshoot. Only transform, translate, scale, rotate, clip-path and opacity may be animated with these tokens.
- Leaving: bottom sheets, side panels and the Aa sheet leave on `--m-exit`, 200 ms. Centred dialogs, popovers and toasts leave on `--m-spatial-fast` with an `--m-effects-fast` fade ([uiMotion.ts](src/v3/ui/uiMotion.ts)).
- On navigation the bars are static: the page bar, the tab bar and the rail never slide, fade or recolour. Only the current-item mark moves. The page body fades through.
- Three modes, set as `data-motion`: expressive, calm (no overshoot, used while a service runs) and reduced (no movement, 100 ms fades).
- With the system's reduced motion setting the app picks reduced mode. CSS transitions and animations stop. What still runs is the 100 ms fade of the page body on navigation and the scripted 100 ms opacity fades, for example of dialogs, sheets, popovers, toasts, activity rows and the activity editor.

## Dark mode

There is none. The root sets `color-scheme: light`. The choice people have is the look, Rosemary or Classic.

## Words and labels

- The product is "Runsheet Studio". The nav reads Home, Roster, Services. Songs opens from the account window. The rail also has a Runsheet link, and the phone tab bar shows it while a service is open or running. While a service runs, that link is marked live in orange. Plain job nouns: Rico, 13 December 2026: "Calendar change it to Roster. Live change it to Runsheet".
- The views are Cards and Table. The looks are Rosemary and Classic. "Green" is only the stored value. Rico, 25 December 2026: "rosemary is the green (yes rename it)" and, on 21 December, "Don't call it plain: call it classic."
- Times follow Favor style: no space before the meridian (6AM), campus shortcodes (MNL), and the Manila reference time in orange. Rico, 20 December 2026: "use shortcode like MNL and times ... (no space between time and meridian 6AM)". Roster and Global times are written this way; activity times are not yet (see Known differences).
- Live and Ended are bold words in the text colour.
- Plain, short, literal wording. A disabled action says why in a line under it (`.v3-reason`).

## Coming, not built

Two designs are stamped and not on `main`. Do not describe them here until they are built: SongSelect chart import (issue 744) and photos of the people on a service (issue 747).

## Known differences

Where the app shows something other than the rule above. Listed, not fixed here.

| Where | What it shows | The rule |
|---|---|---|
| PDF export ([src/lib/runsheetExport/pdfDocument.tsx](src/lib/runsheetExport/pdfDocument.tsx)) | Slate greys and Noto Sans on white | Its own print style. Screen tokens do not apply to it. |
| Toasts from the classic event forms, and a Roster save that failed after the person left Roster ([AppToaster.tsx](src/components/providers/AppToaster.tsx)) | Slate fill `#0f172a`, 8 px radius, 13 px | The V3 toast: ink fill, 6 px radius, 15 px |
| Link chip in read-only rich text ([RichTextContent.tsx](src/components/runsheet/RichTextContent.tsx)) | Tailwind blue chip | Links are `--link` |
| Root `html, body` in [globals.css](src/app/globals.css) | Slate ground `#f8fafc`, system font, on a page with no V3 root | Sage ground, Favor Sans |
| [tailwind.config.js](tailwind.config.js) legacy palette | Indigo, Manrope, "Alte Haas Grotesk" from the classic app | Only the `v3` keys, which point at tokens.css |
| Activity times in the workspace (`formatClock` in [src/v3/workspace/model.ts](src/v3/workspace/model.ts)), the saved time (`formatSavedTime` in [src/v3/sync/SyncChip.tsx](src/v3/sync/SyncChip.tsx)) and version history times (`formatVersionTime` in [src/v3/history/model.ts](src/v3/history/model.ts)) | "8:00 AM", with a space | "8AM", "8:30AM" as in Roster and Global ([src/lib/v3/global/time.ts](src/lib/v3/global/time.ts)) |
| Home cards | 16 px radius and a soft shadow | Newer than the 12 px ruled surface (Home R1, December 2026). Both stay: 16 px is for Home cards only. |
| Cards view and Table | Favor Sans in Cards, Inter in the Table, by default | On purpose (issue 331). The Font choice sets one font for both. |

## Do and don't

Do:

- Build from the tokens and the shared components. Add a token before a new value.
- Check every change at 390, 820 and 1280 px or wider, in both looks, and at the smallest and largest text size. A fix for one width leaves the others where they were (Rico, 20 December 2026: "good for mobile & tablet. Change position of desktop first.").
- Keep 44 px targets, a visible focus ring (3 px, 2 px offset), and a word beside every status colour.
- Show as many rows as fit on a phone: tight rows, no empty header band.
- Build a prototype for a stamp from the real screens, tokens and type (Rico, 20 December 2026: "a more pixel-accurate high fidelity prototype based on current app").

Don't:

- No cream ground, and no second accent colour.
- No white text on orange.
- No raw colour or off-scale length outside tokens.css.
- No motion on the bars, and none that ignores reduced motion.
- No stretched or redrawn logo or icon.
- No icon-only view switch.

## Not verified

- This pass read the code on `main`. It did not open the production site in a browser, so a difference between `main` and what is deployed would not show here.
- Exact pixel sizes of dialogs (built with `calc()` from spacing tokens in v3.css) were not measured.
- The Table is being changed in open pull requests. This file covers it only through the shared tokens and components.
- The contrast ratios named in code comments were not re-measured.
- One of Rico's rules is not met everywhere in the code: not every create action is a whole row with a plus (component rule 2). "New template", for one, is a normal button.
