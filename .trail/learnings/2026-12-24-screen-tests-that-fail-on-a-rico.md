---
title: "Screen tests that fail on a busy Mac: compare with main back to back before changing code"
author: Rico
date: 2026-12-24
branch: docs/learnings-leftovers-1220
cost: { minutes: 11, tokens: 21974 }
id: l-8a520dd1
scope: repo
status: active
src: agent
---

## Decided
A screen test that fails in the full run is compared with main before anyone changes code: the same file, one at a time, main then the branch, back to back, so both see the same load. Then ask jest which tests load the changed files. A test that also fails on main, or that loads none of the changed code, is not a fault of the branch. The failure still counts and the full check still has to pass, so wait for a quieter Mac.

## Tried and ruled out
- Running a failed file alone as proof. At load 77 to 135 four of five screen test files failed alone on main too.
- Fewer test workers alone. With 4 workers at load 87 to 138 the full run still hit the 60 minute limit, before the two slow suites and the build finished.
- Comparing failure counts. One run showed 8 failures on the branch and 1 on main in a file that loads none of the changed code.

## Watch out
- The failures do not all say "timeout". A focus check or a missing table can also be the page not being ready within the wait.
- One long timeout can make the later tests in the same file fail as well.
- The condensed shell output of jest's test list looks complete but shows far too few files. Write it to a file as JSON.

In the code: `JEST_MAX_WORKERS=4`; `node node_modules/jest/bin/jest.js --listTests --json --findRelatedTests <file> > out.json`; files seen failing on main: connectedHistory, backToCompare, bulkBarTools, cellMenu (and batchSheet, issue 481).
