---
title: "The service tabs in the Table never move, so Undo goes after them on a phone"
author: Rico
date: 2027-01-01
branch: office/6d9d25d9/T1
id: l-6f8eb537
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/v3/live-edit/WorkspaceBar.tsx
  - src/v3/workspace/BulkBarTools.tsx
  - src/v3/workspace/ServiceWorkspace.tsx
  - src/v3/workspace/workspace.css
---

## Decided
The service tabs in the Runsheet Table never move sideways, whatever else shows in the bar. Rico wants the hand to find 10AM and 4PM without looking, also while a cell is open. From 600 wide the order is Undo, Redo, tabs, format tools, and Undo and Redo stay in the bar, grey, when there is nothing to undo. On a phone the tabs lead and Undo and Redo follow them, because reserving their room there would push the third tab out of view.
The unsaved dot stands in the tab's own side room, so it does not widen the tab and move the ones after it.

## Tried and ruled out
Fading the end of the format tools with a CSS mask: the colour picker is drawn inside that row and would be cut off. A sticky shade at the row's end does it.

## Watch out
In a Table browser test Escape gives up what was typed. Press Tab and then Escape to keep it. Do not open the MC2 Detail cell in WebKit: it crashes the page on main too (#742).

In the code: src/v3/workspace/BulkBarTools.tsx (part, keepRoom, usePhoneBar), src/v3/live-edit/WorkspaceBar.tsx (formatTools, tabsFirst), tests/service-tabs-670/stay-put.pw.ts.
