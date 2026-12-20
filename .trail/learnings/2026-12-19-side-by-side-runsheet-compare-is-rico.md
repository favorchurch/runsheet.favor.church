---
title: "Side-by-side runsheet compare is read only, open to every reader, stacked on phone timelines"
author: Rico
date: 2026-12-19
branch: feat/runsheet-compare-300
id: l-8bdd173a
scope: repo
status: active
src: agent
touches:
  - src/v3/actions/CompareSheet.tsx
  - src/v3/actions/ServiceActions.tsx
  - src/v3/actions/fieldModel.ts
  - src/components/runsheet/RunsheetCompareView.tsx
---

## Decided
Rico settled the side-by-side compare (issue 300, from Tali's feedback) on 2026-12-20: a full-screen view of 2 to 4 runsheets, one column per service, activities lined up by name, differences highlighted, a Differences only switch. It is read only. To change something, open that service. Anyone who can read the runsheets may open it, not only planners with Edit on. The server already checks view access on the service list and on each plan read, so showing the entry to readers widens nothing. It opens on the Table layout, the old Runsheet Comparison matrix of field rows by service columns with whole values (Rico rejected the word-level red/green diff dialog on 2026-12-20 and asked for the old view). Timeline is a toggle: on a phone it stacks each service's value under its time. Planners also get Compare as a third segment beside Timeline and Bulk edit. The picker lists the same campus and date first, then every readable service by how close its date is, other campuses included.

## Tried and ruled out
Editing inside compare, as the old view did: dropped so it could ship before Sunday services. Planner-only access, exactly two services, and a two-column toggle inside the old differences dialog were all rejected. The word-level inline diff dialog (red strikethrough, green inserts) was removed: long team notes became unreadable.

## Watch out
The old app's Compare button was editor-only too, so reader access is new behaviour, not a restored one.

In the code: src/v3/actions/CompareView.tsx (the full-screen view; CompareSheet.tsx, the word-diff dialog, is deleted), src/v3/actions/compareModel.ts (alignment and marks), src/v3/actions/services.ts compareTargets (picker order), src/v3/live-edit/WorkspaceBar.tsx (Compare segment), src/v3/actions/ServiceActions.tsx (menu entry for every reader). Old view: src/components/runsheet/RunsheetCompareView.tsx. Designer mission: issue 303. Stamped design: .scratch/runsheet-300/prototype R1 (sha256 d235af7f).
