---
title: "Load the Runsheet tab before the first tap, but not from an open service"
author: Rico
date: 2026-12-16
branch: perf/home-services-poll-reads
cost: { minutes: 45, tokens: 1001390 }
id: l-20d054b4
scope: repo
status: active
src: agent
touches:
  - next.config.js
  - src/v3/shell/AppShell.tsx
  - src/v3/shell/destinations.ts
  - src/server-actions/v3/store/awareness.ts
  - src/server-actions/v3/internal/channelAccess.ts
  - src/server-actions/v3/services/listServices.ts
  - src/v3/home/loadHome.ts
---

## Decided
- The Runsheet tab is loaded in full ahead of the first tap, from Home, Roster and Services only. A prefetched copy is used for at most 2 minutes.
- The reads an open service repeats every 5 seconds (who is here, what changed) go out as one server action, and its access check reads the channel name from the shared Rock cache. Only that timer read does. Opening a service, version history, Copy Changes and every edit check the live name, because the name decides campus access.
- The whole runsheet list is cached as one value, not page by page, so a cached list is always one consistent read. Access is still decided per person after the cache.
- Home reads revisions and seen markers for all its services in two store reads and trusts the access decision the services list just made in the same request. That function must never become a server action, because it would then skip the access check.

## Tried and ruled out
- Full prefetch from an open service too: every save clears the router cache and visible links prefetch again, so each save would have rendered the whole Runsheet tab.
- The cached name for every read of the change log: version history and Copy Changes use the same read, so a campus renamed in Rock could still have opened them. Caught in review.
- Leaving the prefetch setting undefined to turn it off: that is the framework's automatic prefetch. It has to be false.
- Caching each page of the runsheet list on its own: pages read at different moments could disagree.
- Treating the Runsheet tab's 0.2 s to 0.4 s as a slowdown from the tab-speed release: the old 0.2 s was measured to the loading screen, the 0.4 s to finished content. With the tab loaded ahead, finished content takes about 0.11 s on production (16 Dec 2026); from an open service, where it is off, about 0.5 s.

## Watch out
- A service renamed directly in Rock to another campus keeps its old campus access for live updates until the cache entry expires.
- Any save in the app clears the shared Rock cache, so the list cache helps least while people are editing.

- Page loads that take 15 or 30 seconds are Rock reads hitting the 15 second limit, once or twice. Look for timeout lines in the logs before blaming a release.
- When timing a tap to Runsheet from an open service, wait for the title "Runsheet ·": the service page's own title also starts with "Runsheet".

In the code:
- src/v3/shell/AppShell.tsx and destinations.ts (prefetch), next.config.js staleTimes.static
- v3PollChannel in src/server-actions/v3/store/awareness.ts, POLL_ACCESS in src/server-actions/v3/internal/channelAccess.ts
- fetchAllRunsheetChannels in src/server-actions/v3/services/listServices.ts
- readHomeChanges in src/v3/home/loadHome.ts
- Timing runs: .scratch/runsheet-mobile-tab-speed-1215/baseline-mobile_throttled.txt and after-prod.md. PR 238
