---
title: "Screen tests that time out on the shared Mac: check the process priority first, not the load"
author: Rico
date: 2026-12-24
branch: docs/learnings-leftovers-1220
cost: { minutes: 70, tokens: 284517 }
id: l-6fb2ccf0
scope: repo
status: active
replaces: l-8a520dd1
src: agent
touches:
  - ".scratch/marathon-1221/R-search/watch4.sh"
  - ".scratch/marathon-1221/R-search/diag.sh"
  - ".scratch/marathon-1221/R-search/prof.py"
  - ".scratch/marathon-1221/R-search/busy.js"
  - ".scratch/marathon-1221/R-search/prio.sh"
  - ".scratch/marathon-1221/R-search/norm.sh"
  - ".scratch/marathon-1221/R-search/busy2.sh"
  - ".scratch/marathon-1221/R-search/abprio.sh"
  - ".scratch/marathon-1221/R-search/mainprio.sh"
  - ".scratch/marathon-1221/R-search/issue-prio.md"
---

## Decided
When screen tests time out here, check the priority of the test process before blaming the tests, the branch or a busy Mac. On 2026-12-25 every agent session ran at macOS priority 20, a background class, inherited from the terminal server. Normal is 31. The same file on the same code took 199 s at 20 and 17.5 s at 31. All nine files that failed the full run passed at 31 with normal limits. A failure still counts until a full run passes.

## Tried and ruled out
- Fewer test workers and waiting for lower load: the third full run failed at load 30 to 65 too.
- Running a failed file alone as proof: from a session it is just as slow, on main as well.
- Longer time limits: they hide the cause.
- Disk waits, Node version, nice level, heat.

## Watch out
- Load and idle processor numbers mislead: the Mac was 35% idle while the tests got little processor time.
- The nice value was 0, so look at the priority column.
- Not proven yet: that starting the terminal server at normal priority fixes a full run.
- A test that waits on real time with the default 1 second limit breaks first. Step the delay with fake timers.

In the code: `ps -o pid,pri,nice,time,etime -p <pid>`; `/usr/bin/time -l` shows processor time and involuntary context switches; issue 488. To compare with main or see which tests load a file: `node node_modules/jest/bin/jest.js --listTests --json --findRelatedTests <file> > out.json` (the condensed shell output drops files).
