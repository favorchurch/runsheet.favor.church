# Build notes against the Gold Stamped Rev 1 target (issue #330)

Branch `design/330-desktop-workspace` in favorchurch/runsheet.favor.church. Written by the engineer, 2026-12-20.

**No slice was stopped.** Nothing in the target hit a technical or accessibility conflict that forced a different design. The items below are places where the prototype does not model a real-app feature, or where the handoff leaves a gap. Each was settled the narrow way (keep today's behaviour, or the smallest reading of the handoff). They are listed so the designer and the visual reviewer can confirm or correct them. None needs a new stamp unless the designer disagrees.

## Settled by keeping today's behaviour (the prototype stubs or omits it)

1. **Viewers' "Updated 9:46 AM" chip stays in bar 1.** The prototype shows no status for viewers; handoff 3.2 says "Saved status (planners only)". Today viewers see a different chip ("Updated"), not Saved, so it was kept. Remove it only if the designer meant "no status at all for viewers".
2. **Expanded row controls are today's set: Edit, Add below, More actions** (Move up/down, Reorder, Add above, Duplicate, Delete). The prototype stubs "Edit, Duplicate, Delete". In the wide row they are 36px high, 13px text, as handoff 3.4 says; on phones and stacked rows they stay 44px.
3. **The title line is unchanged:** from 1180 the service time joins the title ("Sunday Service · 9:00 AM") and leaves the sub line, as today. The prototype puts the time in the sub line at every width; handoff 3.2 does not specify it.
4. **Stacked rows (under 900, and any timeline column under 600) keep today's one line under the title** (a team's note in a team view, else the songs, else a Detail preview). The prototype's stacked row omits the Detail preview; handoff 3.3 only tightens the stacked row.
5. **Empty runsheet:** the heading is "No activities yet" and the viewer line is "Nothing has been added to this runsheet yet." (handoff 3.8). The planner's second line keeps today's "Add the first activity, or start again from a template." (and "Turn on Edit to add the first activity." while reading a running service).
6. **Reordering rows keep their previous geometry** (time column, gap, line heights), since reordering is out of scope (handoff section 6).
7. **Compare table spacing is unchanged** (16px side gutters, 8px heading padding), since "compare table row spacing" is out of scope; only the heading's Edit icon, "This service" and the "You were here" mark are new.

## Gaps in the design, settled narrowly

8. **Panel icon.** Heroicons has no panel or sidebar icon. The details toggle uses `PanelRightIcon`, drawn like the app's existing `SidebarIcon` (Heroicons outline style, 24 grid, 1.5 stroke) with its rule on the right, as in the prototype. The pencil (PencilSquare) and open-in (ArrowTopRightOnSquare) icons are the real Heroicons.
9. **Details toggle while the activity editor is open (1180 and up):** not shown, because the editor holds the right column then (the same reason the handoff gives for compare, Bulk edit and loading). The editor keeps its own 400px width in that column at every desktop width.
10. **More than one compared service:** the return announcement lists them all: "Back in compare, 9AM with 11AM, 4PM and 6:30PM, at Sermon."
11. **Key roles count when a service has no key roles:** the collapsed toggle reads "Key roles" with no count.
12. **Wide rows start at 900:** the wide row is used when the timeline column is 600 or wider *and* the window is 900 or wider (the handoff's table keeps phones and tablets under 900 on the stacked row, even where the column is wider than 600).
13. **How "Back to compare" is remembered:** per tab, in session storage, keyed by a short id carried in the address (`?compare=<id>` on the compare entry, `?back=<id>` on the opened entry). An unknown id (new tab, copied link, ended session) is ignored and Back keeps today's target. A compare that is closed after it was restored drops its `?compare=` so a reload opens the timeline.

## Platform notes

14. **Tooltip delay under reduced motion.** The app's reduced-motion rule removes every transition, which also removes the 400ms hover delay: with reduced motion on, the Edit icon's tooltip shows at once on hover (keyboard focus is at once in both cases).
15. **Not rendered in a browser by the engineer.** No browser can be installed in this sandbox. Row heights were checked by computing them from the shipped CSS rules (a test asserts 37.5, 42, 48.6, 55.5, 60.4, 67.4 and 79.3px for the two-line row), not measured on screen. The rendered side-by-side screenshots and measurements in handoff section 8 are still to be done by the independent visual review.

## After the independent design review (2026-12-20, PR #350)

Fixed to match the target: the activity editor now sits under the two-bar header from 1180; an empty runsheet keeps the right column, the details toggle and (under 1180) the disclosures; the Runsheet tab title keeps the 24px gutter; the label row steps aside while reordering; the tooltip keeps its 400ms hover delay under reduced motion; the time-column override no longer depends on stylesheet order.

Recorded, kept as shipped (not in the stamped prototype):
16. **A planner's own-column time opens the activity editor over compare** (issue #342, merged to main after the design baseline; Rico's newer ask). Close returns to the same compare, so no history step is needed. Without an editor (viewers), the own column is still a history step and Back returns to compare (approved call 3).
17. **Viewers who can't see Preacher notes get no "Restricted" section**, as today. The prototype shows a placeholder; the app's permission display is unchanged.
18. **The Manila time strip and Earlier band stay inside the list and scale with text size**, as today (the strip marks now between earlier and current rows). Only the strip height changed to 36px.
19. **Two later owner asks, not in the prototype** (Rico, Dec 20): compare toggles stay available and editing stays on during a running service; "Editing is off during the service" and Finish editing are gone.
