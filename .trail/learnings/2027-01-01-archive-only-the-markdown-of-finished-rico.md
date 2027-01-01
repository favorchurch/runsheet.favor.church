---
title: "Archive only the Markdown of finished docs, keep their pictures and manifests, and split long review checklists"
author: Rico
date: 2027-01-01
branch: docs/design-system
cost: { minutes: 26, tokens: 333759 }
id: l-ac0732ac
scope: repo
status: active
src: agent
touches:
  - DESIGN.md
  - docs/history.jsonl
  - AGENTS.md
---

## Decided
When finished docs are archived into the history index, only the Markdown files go. Pictures, prototype apps and checksum manifests beside a stamped design stay in place, because some are read by scripts and tests, and a manifest line for an archived file still resolves through git history. A doc stays when an open issue names its folder, when a test or script comment cites it and the change may not edit code, or when it holds access, privacy or accepted-risk rules.

The design file at the top of the repo describes the look on main and is checked by a throwaway script that matches every value in its top block to the token stylesheet. Rules that came from a built feature design moved into it before that design was archived.

## Tried and ruled out
Asking one Codex Luna high reviewer, in a read-only sandbox, to prove 45 to 65 design claims line by line in one pass. In three rounds it stopped after about five commands and returned "review incomplete" with no finding. Its first, unprompted pass did finish, but only ran the author's script, validated the index and searched references. A long evidence checklist needs to be split into small batches across several runs, or given to a reviewer that can hold a long pass.

## Watch out
The pull request that archives docs must be merged with a merge commit. The index records the commit that removed the files, and a squash or rebase drops it.
Activity times in the workspace are written "8:00 AM" while Roster and Global write "8AM". The design file lists this as a known difference, not as the rule.

In the code:
- DESIGN.md, AGENTS.md (Design section), docs/history.jsonl
- archive_doc.py add, then commit, then seal and validate, then commit again
- src/v3/workspace/model.ts formatClock, src/lib/v3/global/time.ts
- codex exec --sandbox read-only -m gpt-6-luna -c model_reasoning_effort="high"
