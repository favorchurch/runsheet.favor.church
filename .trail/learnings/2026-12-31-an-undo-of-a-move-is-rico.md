---
title: "An undo of a move is one write, and a lost answer is settled from Rock's order"
author: Rico
date: 2026-12-31
branch: fix/undo-move-467
cost: { minutes: 1, tokens: 8373 }
id: l-9eae3b5c
scope: repo
status: active
replaces: l-93db44d6
src: agent
---

## Decided
Undo and Redo of a move past several places send one write that goes past all of them. It is still checked on screen and against Rock's order first. When Rock stores only part of it, the old order is put back.
Why: with one write a place, someone else's reorder between two of them left the activity between its old and new place.
After no answer the step waits for the reload. The order then says whether the move was stored, so it counts as done, is sent again, or is dropped because the order changed.
As before, when Rock answers that its order changed, the older steps wait until the plan reloads.

In the code: rowCommands.ts (moveStep, stands), moveActivity with whole, outdatedRows in ServiceWorkspace.tsx.

## Tried and ruled out
Judging the step straight after a lost answer. The rows on screen are the old ones then, so Rock answers that the order changed and the step is lost although the move was stored.
Letting the walk carry on after a refusal. Both moves of one activity were lost on a single press.

## Watch out
Rock has no call that stores several orders at once: each row is its own request inside the one write, so a part can still fail. Putting the old order back is a second write that can fail too.
