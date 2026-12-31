# R1 source provenance

Base: origin/main dbdc739d, in worktree .scratch/gold-stamp-four-1222/255 (branch design/255-sections, nothing committed). No claim that this equals deployed production.
Real components: ServiceWorkspace, ActivityItem, ActivityBody, BulkGrid, CellMenu, CompareTable, ActivityEditor, ServicesScreen, Dialog, Menu, fixtures and tokens of the app.

Mock edits, all in mock.patch:
- src/v3/sections/*: new. The timing model, the sheet, styles, made-up rows.
- src/v3/workspace, src/v3/bulk, src/v3/actions, src/v3/editor, src/v3/live-edit/timeline.ts: a section row in each surface.
- src/lib/v3/plan/types.ts: one optional field for the mock.
- fixtures in src/v3/live-edit and src/v3/services: scene wiring and one more template.
