# Implementation handoff: Runsheet Studio desktop workspace and tighter timeline

Status: **GOLD STAMPED**, ready for engineering. Author: Fable (designer). Written 2026-12-20.
This is one self-contained mission. The prototype is the target; this document says how to read it and what counts as done.

## 1. Intent and receipt

- **Intent (immutable reference):** GitHub issue `favorchurch/runsheet.favor.church#330`, "Locked intent" section. Read it first, unchanged.
- **Gold Stamp:** Rico, message "Gold stamp this." at 2026-12-20 01:32 UTC (9:32 AM Manila), in reply to a message that named Rev 1 and listed three designer calls for his OK. All three are approved as part of the target:
  1. Right column 320px from 1180 to 1439px, 400px from 1440px.
  2. Phone rows under 44px tall below the Default text size.
  3. Back also returns to compare when the current service's own column was used to leave it.
- **Scope:** the whole prototype as mapped in `COVERAGE.md`. Out-of-scope stubs stay out of scope (section 6).
- **Known limitation at the stamp:** the prototype was never rendered in a browser by the designer. Rico could view the artifact himself. No fresh-eyes visual review has happened. The first rendered screenshots of the target come from this mission's review (section 8).

## 2. The target

| | |
|---|---|
| Artifact | https://claude.ai/artifact/5eZtmN5MEbhkdEXnJ57unQ, version `1797730038-5b1c` ("Rev 1"). Only Rico can open this link. |
| Source | `/mnt/project-files/runsheet-desktop-design/prototype/index.html` plus `prototype/fonts/` (5 files, copied unchanged from the repo's `public/fonts`) |
| sha256 of `index.html` | `aa0be2adac8da9a79aa34e0b52682414399b0b0a840f6eb5edb9b69533950d2e` (check with `sha256sum` before starting) |
| Coverage map | `/mnt/project-files/runsheet-desktop-design/COVERAGE.md` |
| Product baseline | `favorchurch/runsheet.favor.church` at `30ab914` |

**Open it:** open `prototype/index.html` in a browser with the `fonts/` folder beside it. The dark strip on top is review tooling (viewport, right column, compare, text size, View, role, data state, "Play journey step"). Only the framed area is the design. "Spec and states" opens the in-file spec and the control state matrix. The line under the toolbar shows the simulated history and where Back goes.

**Put the target in the repo:** the PR should also commit the stamped prototype, byte for byte, under `docs/design/runsheet-desktop-330/` (`index.html`, `fonts/`, `COVERAGE.md`, this file). The hash above must still match after the commit.

**Fixture vs structure.** Fixture, not required: the service ("MNL Crowne", Sun 20 Dec), activity names, notes, people, role names, file names, "8 of 10", the 9:20 AM clock, presence initials TJ and GC, user Juno Almazan. Required: structure, sizes, colours, labels, states and behaviour below. Real data may wrap differently without a redesign.

## 3. Acceptance criteria

All colours, spacing and radii are existing tokens in `src/v3/styles/tokens.css`. No new colours.

### 3.1 Responsive rules

| Viewport | Shell | Header | Rows | Key roles, Preacher notes |
|---|---|---|---|---|
| Under 900 | Tab bar, no rail (unchanged) | Two bars on deep green, 61 + 67px (unchanged from #328) | Stacked row, tightened (3.3) | Two disclosures above the timeline (unchanged) |
| 900 to 1179 | Rail 240px, 72px collapsed | **New:** two bars on the sage ground, 60 + 48px | **New:** wide row (3.4) | Two disclosures above the timeline (unchanged) |
| 1180 to 1439 | same | same, plus the details toggle | wide row | Right column **320px** (today 400px), collapsible |
| 1440 and up | same | same | wide row | Right column 400px, collapsible |

- The wide row applies whenever the **timeline column** is 600px or wider (a rule on the column, not the viewport). Under 600px the stacked row is used. It must hold with the rail collapsed and with the right column open or closed.
- Desktop timeline and header run edge to edge of the content column with 24px gutters (16px on phones). The timeline's old centred 1176px maximum is dropped.
- View (eye) button stays centred on the timeline column, Aa stays 24px from the timeline column's right edge; both shift when the right column opens or closes.

### 3.2 Desktop header (900 and up)

| Bar | Height | Left | Right |
|---|---|---|---|
| 1 | 60px, padding 0 24px 0 12px | Back (44px icon button), title 22px/1.2 bold, sub line 13px muted | Saved status (planners only), Share (44px outlined, icon and word), More (44px icon button) |
| 2 | 48px, padding 0 24px, 1px `--rule` above; the header ends with 1px `--ink` | "**10AM** with" 15px label, then one 36px chip per other same-day service (pressed: ink fill, white text, check icon; 44px hit area) | Presence initials (24px, planners only), Timeline and Bulk edit 40px icon buttons ("Table" for viewers), 1px by 24px `--rule-2` divider, details toggle (1180 and up) |

- Share is in bar 1 from 900px (today it joins the header only from 1180px). Under 900 it stays in More.
- Buttons in a bar share one height: 44 in bar 1, 40 in bar 2.
- Loading: bar 2 keeps its height and shows only the layout icons.
- **More no longer lists "Compare with another service".** The separate Compare services page and its "Add service" are removed. The chips are the only way into compare, same day only.

### 3.3 Row tightening, every text size, every viewport

No minimum row height (today 64px). Row padding left and right is the gutter. Top and bottom padding and the column gap step with the text size:

| Step | Scale | Padding top and bottom | Column gap | Two-line row today | Two-line row new |
|---|---|---|---|---|---|
| Smallest | 0.625 | 5px | 8px | 64px | 37.5px |
| Smaller | 0.75 | 6px | 9px | 64px | 42px |
| Small | 0.875 | 7px | 10px | 64px | 48.6px |
| Default | 1 | 8px | 12px | 65.8px | 55.5px |
| Large | 1.125 | 8px | 12px | 71px | 60.4px |
| Larger | 1.25 | 9px | 12px | 76.3px | 67.4px |
| Largest | 1.5 | 10px | 12px | 86.7px | 79.3px |

- Row heights are computed from the rules (time over length, title over people). The 12px floor on AM/PM can add about 1px at the two smallest sizes. Match the prototype's rendered height at each size.
- Line heights: start time and length 1.25 (unchanged); title 1.25 (was 1.3); people 1.3 (was 1.4); song subtitle and other muted lines 1.35 (was 1.45); team note 1.35 (was 1.4); key badge 1.35 so it never makes the title line taller.
- Type sizes are unchanged: title and start 16px x scale, people and notes 15px x scale, muted 13px x scale with a 12px floor.
- Time column: 92px x scale on desktop (58px floor), 80px x scale on phones (56px floor).
- Chevron 20px in a 20px column (was 24px), centred on the title line.
- Expanded body: 4px top, 16px bottom, 12px between fields, indented to the activity column.
- "Manila time" strip: 36px minimum height (was 48px). The Earlier band (44px), disclosures (52px) and Add activity keep their sizes.
- Phone rows below Default are under 44px tall on purpose (approved call 2).

### 3.4 Wide row and its notes column

Grid: time column | activity `5fr` | notes `6fr` | 20px chevron, with the column gap above.

- **Activity:** title with key badge, people line, song subtitle (one line, ellipsis).
- **Notes, View = All:** MC talking points in ink at 13px x scale (12px floor), bullets joined with " · ", clamped to 2 lines; then one muted line "Notes for Audio, Lighting" naming, in fixed team order (Band, Screens, Broadcast, Lighting, Audio), the teams that have a note. Either part is omitted when empty.
- **Notes, a team View (Band, Screens, Broadcast, Lighting, Audio):** that team's note in ink at 15px x scale, clamped to 3 lines; an em dash in `--cmp-len-ink` when there is none (accessible name "No Band note").
- **Notes, View = Platform:** MC talking points, same treatment as a team View.
- **Stacked row (under 600px) with a team View:** the team note sits under the people and song lines, clamped to 4 lines (as shipped).
- **Sticky label row** above the list on wide rows only: "TIME", "ACTIVITY", and "NOTES" or the View's name ("BAND NOTES", "MC TALKING POINTS"). 12px bold capitals, 0.04em tracking, muted, 4px top and bottom padding, same grid as the rows, sticks to the top of the scrolling timeline, hidden from assistive tech.
- Expanded wide row: fields in two equal columns, 24px apart; Edit, Duplicate, Delete (36px buttons) span both, planners only.
- Hover `--sunk`; focus ring 3px `--focus` inset 2px; past rows muted on `--sunk` inside the collapsible Earlier band (unchanged).

### 3.5 Right column collapse (1180 and up)

- One control: the details toggle, last item in bar 2, directly above the column. 40px high, panel icon (Heroicons outline), pressed look (1px `--muted` border, `--sunk` ground) while the column is open.
- Collapsed: the column takes no width, the timeline fills it, and the toggle shows the label "Key roles **8 of 10**" (13px muted, count bold in ink) before the icon. Pressing it reopens the column.
- Name and tooltip: "Hide Key roles and Preacher notes" / "Show Key roles and Preacher notes"; `aria-pressed` follows the column.
- **Persistence:** the choice is remembered on the device across reloads and services, like the rail and text size. Default is open. (The prototype holds it in memory only; persistence is required.)
- No width animation. Not shown in compare, Bulk edit or while loading (the column is already hidden there).

### 3.6 Compare heading and the Edit icon

- Compare fills the content width on desktop: 132px label column (84px on phones), two equal service columns.
- Heading: the service time as a plain heading, Inter bold 18px/1.2. The bordered "Open" link box and the word "Open" are gone. Campus and day under it, 13px muted. The current service's column adds "This service" (12px muted) after the icon on desktop, hidden on phones.
- **Edit icon**, 4px after the time:

| Property | Value |
|---|---|
| Box | 32 x 32px, 6px radius, no border, no ground at rest |
| Icon | Heroicons outline PencilSquare, 18px, 1.5px stroke |
| Hit area | 44 x 44px (6px beyond the box on every side) |
| Colours | Rest: icon `--muted`. Hover: ground `--sunk`, icon `--ink`. Pressed: ground `--rule`, icon `--ink`. Focus: 3px `--focus` ring, 2px offset |
| Tooltip | "Edit 4PM" (short service name). 12px/1.3 on `--ink` ground with `--bg` text, 4px 8px padding, 4px radius, 6px below the icon. After 400ms of hover; at once on keyboard focus |
| Accessible name | "Edit 4PM service" |
| Element | A link to that service, so a modified click still opens a new tab, as today |
| Viewer (cannot edit) | Same box with Heroicons ArrowTopRightOnSquare, tooltip "Open 4PM", name "Open 4PM service". A viewer never sees a pencil |
| Phone | Same control, same sizes |

- Everything else in compare keeps its shipped behaviour and spacing (whole run, changed values highlighted only, times under each title, time links open that activity).

### 3.7 Back and history from compare

1. Leaving compare by a heading's Edit icon or by an activity's time is a real browser history step. The compare view it leaves is remembered with that entry: service, which services are toggled on, scroll position, and the activity whose time was pressed (if any).
2. In the service opened that way, the header's Back arrow goes back one history step. Its tooltip and accessible name read **"Back to compare"**.
3. **The browser's own Back does exactly the same thing.**
4. On return, compare is restored exactly: same service, same chips pressed, same scroll position.
5. **"You were here":** if an activity's time was pressed, that activity's band shows a 4px `--accent-text` bar on its left edge and the words "You were here" (12px bold, `--accent-text`) after its title, for 4 seconds, then both are removed. A polite live region says "Back in compare, 10AM with 4PM, at Fast Songs." (without the "at" part when the Edit icon was used). Nothing animates. Use `--accent-text`, not `--accent` (which fails 3:1 on this ground).
6. The current service's own column follows the same rule (approved call 3): its Edit icon or a time leaves compare for the timeline, at that activity where a time was pressed, and Back returns to compare. Today it clears compare in place with no history entry.
7. Opened any other way (Services, Home, a link, the Runsheet tab), Back keeps today's target and label: Services, or Home when opened from Home.
8. If the remembered entry is gone (new tab, reload after the session ended, deep link), Back falls back to today's target. It must never leave the app or dead-end.

### 3.8 Role and data states

- **Viewer:** no Saved status, no presence, "Table" in place of Bulk edit, no Add activity, no Edit/Duplicate/Delete in an open row, Preacher notes shows "Restricted to the preaching team.", Open icon in compare headings. Chips, View and Aa stay. Existing read-only rules are kept; nothing a viewer cannot do today becomes possible.
- **Loading:** skeleton rows in the final row shape (wide rows get a third bar for notes); the right column shows a skeleton block.
- **Empty:** "No activities yet" with Add activity for planners; "Nothing has been added to this runsheet yet." for viewers.

### 3.9 Accessibility

- Contrast pairs are listed in the prototype's Spec page, section 9; all text pairs are 5.4:1 or higher.
- Every new control is reachable by keyboard, shows the 3px focus ring, and keeps focus sensibly after it acts (toggle stays focused; Back to compare returns focus into the compare view).
- Reduced motion: nothing here animates except the existing skeleton pulse, which stops.

## 4. Where today's behaviour lives

Pointers to the code at `30ab914`, so nothing has to be rediscovered. They are not an architecture; engineers decide how to build it.

| Element | Today |
|---|---|
| Compare heading "Open" link | `src/v3/actions/CompareTable.tsx` about line 219 (`v3-cmp-open`, labels "Open 4PM to edit"); CSS `src/v3/actions/actions.css` about 1455 to 1497 |
| Leaving compare | `openService` in `src/v3/workspace/ServiceWorkspace.tsx` about line 966: own column calls `compare.clear()` with no history entry; another service navigates with `props.navigate(href)` |
| Back arrow | `BackLink` in `src/v3/workspace/states.tsx` line 34, a fixed link from `backTarget` in `src/v3/home/homeReturn.ts`; rendered at `ServiceWorkspace.tsx` about line 925 |
| History and scroll helpers already in the app | `markHistoryStep` (`src/v3/home/homeReturn.ts`), `src/v3/shell/scrollMemory.ts`, `src/v3/workspace/readingPosition.ts` |
| Compare state and chips | `src/v3/actions/useCompareSet.ts`, `src/v3/actions/CompareToggles.tsx` |
| Separate Compare services page | `src/v3/actions/CompareView.tsx`, opened from the More item "Compare with another service" in `src/v3/actions/ServiceActions.tsx` about lines 165 and 222; fixture list in `src/v3/workspace/fixtures/screens.tsx` line 33 |
| Desktop header (one row) | `ServiceWorkspace.tsx` header about lines 918 to 955; `src/v3/live-edit/WorkspaceBar.tsx` (chips, presence, Timeline and Bulk edit); CSS in `src/v3/workspace/workspace.css` |
| Share only from 1180 | `src/v3/actions/actions.css` lines 7 to 15 |
| Right column, 1180 rule, 400px | `workspace.css` about line 540; `--side: 400px` in `src/v3/styles/tokens.css` line 121; `src/v3/workspace/KeyRoles.tsx`, `PreacherNotes.tsx`, `Disclosure.tsx` |
| Row padding and 64px minimum | `.v3-act-h` in `src/v3/styles/v3.css` about line 731 (`padding: var(--s3) var(--s5)`, `min-height: var(--row-min)`); `--row-min: 64px` in `tokens.css` line 115; line heights `v3.css` about 745 to 790; row markup `src/v3/workspace/ActivityItem.tsx` |
| "Manila time" strip | `.v3-ws-now` in `workspace.css` about line 707 (`min-height: var(--s7)`) |
| Text size steps | `src/v3/type-controls/prefs.ts` (`SIZE_STEPS`, device storage and boot script) |
| Device preference pattern | `src/v3/shell/railPreference.ts` |
| View and Aa button positions | `.v3-ws-fab` in `workspace.css` about lines 510 to 560 |
| Existing compare tests | `src/v3/actions/__tests__/compareTable.test.tsx`, `src/v3/workspace/__tests__/inlineCompare.test.tsx`, `src/v3/live-edit/__tests__/workspaceBarCompare.test.tsx` |
| Fixture gallery for renders | `/dev/v3/[render]` (`src/app/dev/v3/[render]/page.tsx`) |

`--row-min` and `--side` are used elsewhere (for example `--bar-offset`, the editor drawer width). Check each use before changing a token; the unchanged surfaces must not move.

## 5. Engineering scope and constraints

- Engineers choose architecture, components, data, tests and performance within the repo's existing rules (`AGENTS.md`, `CLAUDE.md`, `docs/testing.md`). Do not copy the prototype's mock code; it is a picture of the target, not an implementation.
- Use the real `@heroicons/react` outline icons. The prototype's icons are hand-drawn stand-ins except the pencil and open-in paths.
- Keep every read-only and permission rule. No change to data, Rock, Supabase or sync behaviour is needed or authorised.
- Flush pending saves before leaving compare, as today.
- Removing the Compare services page includes its menu item, dead code, fixtures and tests that only served it.
- **Tests required for the history rule**, at minimum: compare > Edit > Back; compare > activity time > Back with the mark; own column > Back; browser Back equals the arrow; chips and scroll restored; opened from Services and from Home keeps today's target; missing entry falls back; viewer path.
- Tests for: the More menu no longer offering compare, the collapse choice persisting, the viewer variant of the icon, row padding per text size.
- Phone header, tab bar and everything in section 6 must render exactly as today.

## 6. Out of scope (unchanged, stubs in the prototype)

Bulk edit and Table, the activity editor, Share sheet, the remaining More actions, reordering and swipe, the running-service read-first bar, offline and error states, Home, Roster and Services pages, compare table row spacing, and how View filters compare.

## 7. Pixel-perfect rule

Reproduce the stamped target exactly at equivalent viewports, data and states. No aesthetic reinterpretation and no filling of design gaps.

If a real mismatch cannot be avoided (a technical limit, an accessibility conflict, a case this design does not cover): **stop that slice**, record the evidence (screenshots, the rule in conflict), and return it to the designer. A corrected design needs a new Gold Stamp from Rico before the target changes. Other independent slices continue.

Platform font rendering may differ by a pixel in text position; state such differences explicitly in the review. They are not a blanket waiver.

## 8. Verification

- **Independent review** by a reviewer or session other than the author: an engineering review (correctness, permissions, tests) and a visual review. Neither replaces Rico's acceptance.
- **Real rendered screenshots, side by side with the prototype**, same fixture-equivalent data:
  - Viewports 1440, 1280, 1024 and 390 wide: timeline (compare off), compare on, right column open and collapsed (1440, 1280).
  - Phone 390 at each of the 7 text sizes; desktop at Smallest, Default and Largest.
  - One team View and View = All on a wide row; viewer role; loading; empty; an expanded row.
  - Edit icon at rest, hover with tooltip, focus, pressed; details toggle open, collapsed, hover.
- **Journey, exercised in a real browser** at desktop and phone: compare > Edit 4PM > Back (arrow) > same compare and scroll; compare > an activity's time > browser Back > compare with "You were here" for 4 seconds; own column > Back; a service opened from Services > Back goes to Services.
- Measure row heights at each text size against the table in 3.3 and report the numbers.
- Record: commands and methods used, the reviewed commit, evidence, every discrepancy, and any check skipped with the reason.
- These are also the first rendered screenshots of the prototype itself. If the prototype shows a visible defect when rendered (overlap, clipping, a broken wrap), report it to the designer; do not copy the defect and do not fix the design yourself.

## 9. Stopping point

Open a pull request against `favorchurch/runsheet.favor.church` with the implementation, the tests, the committed prototype (section 2) and the review evidence. **Stop there.**

- Merge and deploy are separate approvals from Rico. This handoff grants neither.
- Final design acceptance of the built experience is Rico's alone, tied to the reviewed commit. No reviewer or agent can give it.
- Any material change after his acceptance needs his acceptance again.
