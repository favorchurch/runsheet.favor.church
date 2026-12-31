# R3 source provenance

Base: origin/main 3180844c, in worktree .scratch/song-manager-1231/wt (branch design/669-song-manager, nothing committed). No claim that this equals deployed production.
Real components: AppShell, PageHeader, Dialog, Menu, Button, fields, Note, Tag, Toast, MiniLoading, OfflineStrip, LeaveDialog, ConflictChoice, SongSheet, the Services filter line styles, the Home, Roster, Services and service workspace fixtures, and the app's tokens.

Mock edits, all in mock.patch:
- src/v3/songs/*: new. The Songs screens, their styles and the made-up songs, services and people.
- src/v3/shell/destinations.ts: the Songs destination.
- src/v3/shell/shell.css: four tabs in the phone bar, five with Runsheet.
- src/v3/actions/SongSheet.tsx: "Open in Songs" and the Archived mark.
- src/v3/live-edit/fixtures/screens.tsx (R3): the fixture of an open service can name its service to the shell (option `selected`), as the real service route does through useShellLiveNavScope. The shell itself is untouched, so the Runsheet tab is the app's own.

Not the grilling sketch: no file or picture of the exploratory grilling was opened or reused.
Studio: gold-stamp/studio, a small Next app that aliases @/ to this worktree's src. It needs the repo's node_modules and public folder.
Rebuild: in gold-stamp/studio, `DIST=.next-r1 <repo>/node_modules/.bin/next build`, then `DIST=.next-r1 <repo>/node_modules/.bin/next start -p 8669 -H 127.0.0.1`.
Evidence: `node tools/shot.mjs evidence tools/full.json`, `node tools/checks.mjs`, `ENGINE=webkit node tools/checks.mjs`.
