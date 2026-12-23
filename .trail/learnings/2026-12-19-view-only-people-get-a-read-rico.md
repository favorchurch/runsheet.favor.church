---
title: "View-only people get a read-only table in the new Runsheet, and the workspace forces read-only on any grid it renders for them"
author: Rico
date: 2026-12-19
branch: fix/runsheet-305-viewer-table
cost: { minutes: 2, tokens: 2734 }
id: l-aabb540b
scope: repo
status: active
src: agent
touches:
  - src/v3/offline/OfflineWorkspace.tsx
  - src/v3/editor/useActivityEditing.tsx
  - src/v3/offline/__tests__/bulk.test.tsx
---

## Decided
View-only people may switch to a read-only table, as in the old view. Rico chose it on 2026-12-20. It widens #148, which kept the table (Bulk edit) for editors only. Editors are unchanged. The workspace itself tells every grid it renders to be read-only for a viewer, and does not trust whichever grid it is handed. A forced layout or a wrong prop then still cannot give a viewer inputs.
Anything that changes what view-only people see in a service has to be added to the offline-capable workspace as well as the live editing hook. On /services/[id], every signed-in person with a Rock contact and a campus gets the offline-capable workspace, which is nearly everyone. The live editing hook only serves the Runsheet tab.

## Tried and ruled out
Leaving viewers with no bar at all: crews lost the side-by-side team columns the old view gave them on a Sunday. The J8 "viewer gets no bar" tests were changed by decision. They now expect the viewer bar, which has the switch and no Edit.
Wiring the viewer table only into the live editing hook. Tests passed, but on prod it did nothing, because the route test mocks a user with no contact id and so never reaches the offline path.

## Watch out
A viewer on an empty runsheet keeps the empty state, not an empty table. Saves still depend on the server's own edit-right check; the read-only grid is UI only. On phones the viewer header gets the switch row.

In the code:
- ServiceWorkspace: `viewer = !plan.canEdit`, barState 'view', `renderBulk(rows, { addActivity, busy, readOnly: viewer })`
- useActivityEditing: viewers get `{ layout, onLayoutChange, renderBulk: <BulkGrid readOnly /> }`
- BulkGrid `readOnly`: plain cells, table named "Runsheet table", no Add activity
- WorkspaceBar 'view': "Table" label in place of "Bulk edit"
- Fixtures: /dev/v3/viewer-timeline, /dev/v3/viewer-table
- PR 320, issue 305
The offline workspace builds its own editing props, with separate branches for editors, editors who lost access, and viewers. A test of the route with an empty user does not exercise the offline branch. Test the offline workspace directly with canEdit false.

- src/v3/offline/OfflineWorkspace.tsx: editingProps, the final branch for plan.canEdit false
- src/v3/editor/useActivityEditing.tsx: the !plan.canEdit early return
- src/v3/offline/__tests__/bulk.test.tsx: 'gives a view-only person a read-only table on the service route (#305)'
