# Provenance: issue 543 R1

The prototype is the real app from origin/main 897896f2, run in a small Next app, with a patch on the files in prototype/mock.patch and new mock files in prototype/proto543. Nothing in src/ on this branch is changed.

## Rebuild
1. `git archive 897896f2 src public | tar -x -C <work>/reference`
2. `cd <work>/reference && patch -p1 < docs/v3/543-four-additions/prototype/mock.patch`, and copy `prototype/proto543` to `reference/src/v3/proto543`.
3. Copy `prototype/app` and its four config files to `<work>/studio`, copy `reference/public` to `studio/public`, then `next dev -p 8543 -H 127.0.0.1`. <work> was .scratch/543/r1 in the worktree, so packages come from the repo.
4. Index page: http://127.0.0.1:8543/. `&look=classic` sets the look, `&size=-3..3` the text size.
5. `node tools/shot.mjs <out>` and `node tools/checks.mjs <out.json>`, with `ENGINE=webkit` for Safari's engine. Both read `../studio/app/scenes.json`.

MANIFEST.sha256 lists the hash of every file in this folder. All names in the screens are made up.
