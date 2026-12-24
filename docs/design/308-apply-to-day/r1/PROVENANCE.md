# R1 source provenance

Base: origin/main dbdc739d, in worktree .scratch/gold-stamp-four-1222/308 (branch design/308-apply-to-day, nothing committed). No claim that this equals deployed production.
Real components: ServiceWorkspace, BulkGrid, CompareView, Dialog, CheckRow, Toast, Note, fixtures and tokens of the app.

Mock edits, all in mock.patch:
- src/v3/apply/ApplyToDay.tsx, apply.css, scene.ts: new. The line, the sheet, made-up changes.
- src/v3/workspace/ServiceWorkspace.tsx: two optional props that place the line and the sheet.
- src/v3/workspace/workspace.css: the header height adds the line.
- src/v3/live-edit/fixtures/screens.tsx: scene wiring, saves collected as changes.
