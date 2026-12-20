---
title: "Signed-in preview checks run on the branch's own Vercel deployment URL, not the shared preview host"
author: Rico
date: 2026-12-20
branch: raji/246-hide-inactive-roster
id: l-96558fdd
scope: repo
status: active
src: agent
touches:
  - next.config.js
  - src/app/v3-sw.js/route.ts
  - src/v3/home/loadHomeDay.ts
  - src/lib/v3/home/nextServiceDay.ts
  - src/server-actions/internal/rockResolveAccess.ts
---

## Decided
Signed-in checks of a Runsheet branch can run on that branch's own Vercel deployment URL. You don't need the shared preview.runsheet.favor.church host, which tracks the preview branch and often serves a different build. Sign-in through the Auth0 preview tenant comes back to the same deployment, and Rock reads go to rock-preview. This was verified on 2026-12-20 for PR 291, at head 82ee0ab6.

It works for two reasons:
- AUTH0_BASE_URL is set in Vercel only for the git branch "preview". Every other preview build falls back to VERCEL_URL, which is the deployment's own hash URL.
- The rock-auth0 post-login action maps any host ending in "-favor-church.vercel.app" to rock-preview.

To prove which build you are on after sign-in, fetch /v3-sw.js. Its VERSION line is "<package version>-<first 12 chars of the commit sha>".
A service Rock cancels (inactive schedule, outside its effective window, or an EXDATE on that day) must drop out of the session's rostered access keys too, not only out of My Roster. Home's "You're serving" and the Services list badge fall back to those keys when the roster has no matching row, so filtering only the roster left cancelled services marked as served.

## Tried and ruled out
- Assuming hash URLs cannot sign in. Older notes say so, but the host-suffix mapping now covers them.
- A full-screen screenshot to show the address bar. It captures whatever is on the user's screen, not the test browser. Draw a banner in the page with location.href and the version, then take a page screenshot.
Making Home trust only the roster and ignore the key fallback: it touches no access code, but it leaves the Services list badge wrong and drops "You're serving" for assignments that don't match a runsheet by slot.

## Watch out
- Home marks "You're serving" only on runsheets for the campus's next service day. Preview has no recent runsheets, so a Home check needs a test runsheet for the fixture date: a content channel of type 13 named "MNL <venue> // <Month D, YYYY> // <time>".
- A test person with an email on rock-preview and a Ministry Teams (group type 23) membership passes the sign-in gate as a volunteer.
- "vercel link" in a fresh worktree writes .env.local and adds ".env*" to .gitignore. Revert the .gitignore change, and delete .env.local afterwards.

In the code:
- next.config.js: AUTH0_BASE_URL falls back to https://${VERCEL_URL}.
- src/app/v3-sw.js/route.ts: release = version + VERCEL_GIT_COMMIT_SHA.
- src/v3/home/loadHomeDay.ts and src/lib/v3/home/nextServiceDay.ts: servingOn.
- rock-auth0 actions/post-login/code.js: SOURCE_CONFIG_BY_HOST_SUFFIX.
Session access is cached per person (Redis). A fresh sign-in reuses the cached keys, so verifying a key change on a preview needs a logout first (logout invalidates the cache), then a new sign-in. Past occurrences keep their keys on purpose.

In the code: fetchRosteredOccurrences in src/server-actions/internal/rockResolveAccess.ts applies scheduleAllowsRosterDate to occurrences on or after campusToday and reads /Schedules with noCache. servingOn in src/lib/v3/home/nextServiceDay.ts is the fallback. PR 291, head f5f315ea.
