---
title: Home looped server actions because the middleware set the version cookie on every response
author: Rico
date: 2026-12-16
branch: fix/home-request-loop
cost: { minutes: 36, tokens: 219065 }
id: l-aed0d96c
scope: repo
status: active
src: agent
touches:
  - package.json
  - src/app/create/layout.tsx
  - src/app/layout.tsx
  - src/components/providers/AppToaster.tsx
  - src/components/providers/ReactQueryProvider.tsx
  - src/components/providers/__tests__/providers.test.tsx
  - src/v3/shell/__tests__/routes.test.tsx
  - src/middleware.ts
  - src/server-actions/eventSuggestions.ts
  - src/v3/events/EventEntries.tsx
---

## Decided
The major version cookie is set by the middleware only when the browser lacks the current value, never on every response. A Set-Cookie on every response makes Next treat every server action as one that changed cookies. The action answer then carries a full render of the page and the client drops its router cache. On Home that remounted the screen (its key is the load time) and re-ran its mount effect, which called the actions again: a loop of about 3 actions and 6 link prefetches every 2 seconds. The same flag made every other server action (Services, the runsheet poll) re-render its page on the server.

Home's pending-suggestions link now makes one count request for all campuses the person reviews, not one per campus.

## Tried and ruled out
PR 220 (roster lookups) as the cause: it touches only access resolution and roster lookups. The cookie write dates from July and the Home effect from the V3 merge.

## Watch out
Any server action that sets a cookie, or middleware that adds a Set-Cookie to action requests, causes the same re-render and cache drop. Check the x-action-revalidated response header: its third value must be 0 for a read-only action.

In the code: src/middleware.ts, src/v3/events/EventEntries.tsx (PendingSuggestionsLink), src/server-actions/eventSuggestions.ts (countPendingEventSuggestions), src/middleware.test.ts.
EOF 2>&1 | tail -5
