---
title: "The Classic look needs a layout effect as well as the boot script, because the browser builds some pages itself"
author: Rico
date: 2026-12-22
cost: { minutes: 411, tokens: 1403400 }
id: l-be7bdfd9
scope: repo
status: active
src: agent
touches:
  - src/v3/workspace/ServiceWorkspace.tsx
  - src/v3/workspace/__tests__/backToCompare.test.tsx
  - src/v3/workspace/useViewParam.ts
  - package.json
  - src/v3/actions/__tests__/useCompareSet.test.tsx
  - src/v3/actions/useCompareSet.ts
  - src/v3/workspace/__tests__/useViewParam.test.tsx
  - src/v3/workspace/__tests__/viewParam.test.ts
  - src/v3/actions/__tests__/compareScrollBox.test.ts
  - src/v3/workspace/viewParam.ts
---

## Decided
The saved Green or Classic look is put on the page twice: by the small inline script before first paint, and again by a layout effect in the app and in the crash page. The effect is what makes error pages keep the look.

## Tried and ruled out
Relying on the inline boot script alone. React clears attributes it did not render from the html element when hydration fails, so a server error dropped the saved Classic look. A page React builds in the browser (the crash page after a server error, a cold Page not found) also never runs an inline script it inserts.

## Watch out
A cold visit to a missing page still shows Green. That is issue 433. Local checks on 127.0.0.1 cannot hydrate in the dev server, so they look like this bug: use localhost.

In the code: src/app/layout.tsx, src/app/global-error.tsx, src/v3/type-controls/look.ts, localStorage key runsheet.look.v1.
