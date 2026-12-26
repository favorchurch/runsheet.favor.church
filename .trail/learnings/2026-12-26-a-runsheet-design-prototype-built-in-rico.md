---
title: "A Runsheet design prototype built in its own worktree needs the main checkout's packages linked in, and marks on the real Table are painted on from outside"
author: Rico
date: 2026-12-26
branch: design/542-save-cancel
id: l-0943ebff
scope: repo
status: active
src: agent
---

## Decided
A Gold Stamp prototype built in a separate git worktree needs the app's packages made reachable by hand. The worktree has no node_modules, so the snapshot of main under the scratch folder cannot find heroicons, tiptap and the rest. Linking the main checkout's node_modules into the prototype's work folder (the parent of reference/ and studio/) fixes it, and the studio's own next, react and react-dom can be copied from an earlier prototype's studio instead of installed.

Marks on the real Table grid (changed cells, new, moved and deleted rows) were painted on from outside React after the grid rendered, and the save bar, dialogs and toasts sit in a layer beside the real screen. Only the editor foot, the reorder bar and one fixture were patched in the snapshot.

## Tried and ruled out
Mounting the bar and toast on document.body: they fell outside the app's root element and lost the app fonts, showing serif text. They mount inside the .v3 root instead.
Setting text in a grid cell through its view element: title and duration cells are inputs, so the value has to be set on the input and on the duration sizer's data-v.

## Watch out
From 900 wide the Table foot (Add activity, the text and eye buttons) is pinned, so a bar placed at the bottom of the grid frame covers it. Place it on top of the foot. Under 900 the two floating buttons have to ride above the bar.
Painted marks are lost if React re-renders the grid, so scenes that carry them are for looking and for the bar's buttons, not for typing in cells.

In the code: docs/v3/542-save-cancel (PROVENANCE.md, studio/app/Layer.tsx, studio/app/prototype.css, mock.patch); work folder .scratch/542/r1 with node_modules linked to the main checkout; node_modules for the studio copied from .scratch/521/r1/studio.
