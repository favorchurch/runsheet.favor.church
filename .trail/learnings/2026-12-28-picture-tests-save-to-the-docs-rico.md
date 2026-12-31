---
title: "Picture tests save to the docs only on request and must prove the look, and the services filter follows the address"
author: Rico
date: 2026-12-28
branch: feat/543-filter-services
id: l-8c2f3032
scope: repo
status: active
src: agent
touches:
  - tests/four-additions-543-filter/filter.pw.ts
  - src/v3/services/filter/FilterLine.tsx
---

## Decided
- Picture tests write into the committed docs folder only when asked. An ordinary run writes to scratch, so checks leave the tree clean.
- A picture of the Classic look is taken by saving the look as the Aa sheet does and reloading, and the test checks the page colour before each picture.
- The services filter lives in the address and also reads it again when the router's query changes.

## Tried and ruled out
- Setting the look attribute on the page from the test: the look script puts the saved choice back, so 33 pictures named Classic showed the green look and nobody noticed until someone looked at them.
- Rewriting the committed pictures on every run: a few bytes differ each time, and Office then calls passed checks stale because the tree changed.
- Listening only for Back and Forward: pressing the Services link on a filtered page changes the address without either, so the old filter stayed on.
- A fixture that returns a promise which never resolves on the server: the page never finishes loading and the browser test hangs.

## Watch out
- Next's own keys must be left out of the history state when the filter writes the address, or a later refresh writes the filter out again.

In the code: FILTER_SAVE_SHOTS=1 with tests/four-additions-543-filter/filter.pw.ts; useFilterAddressSync and ownState in src/v3/services/filter/FilterLine.tsx; LOOK_KEY in src/v3/type-controls/look.
