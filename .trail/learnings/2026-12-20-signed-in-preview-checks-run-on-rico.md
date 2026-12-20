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
---

## Decided
Signed-in checks of a Runsheet branch can run on that branch's own Vercel deployment URL. You don't need the shared preview.runsheet.favor.church host, which tracks the preview branch and often serves a different build. Sign-in through the Auth0 preview tenant comes back to the same deployment, and Rock reads go to rock-preview. This was verified on 2026-12-20 for PR 291, at head 82ee0ab6.

It works for two reasons:
- AUTH0_BASE_URL is set in Vercel only for the git branch "preview". Every other preview build falls back to VERCEL_URL, which is the deployment's own hash URL.
- The rock-auth0 post-login action maps any host ending in "-favor-church.vercel.app" to rock-preview.

To prove which build you are on after sign-in, fetch /v3-sw.js. Its VERSION line is "<package version>-<first 12 chars of the commit sha>".

## Tried and ruled out
- Assuming hash URLs cannot sign in. Older notes say so, but the host-suffix mapping now covers them.
- A full-screen screenshot to show the address bar. It captures whatever is on the user's screen, not the test browser. Draw a banner in the page with location.href and the version, then take a page screenshot.

## Watch out
- Home marks "You're serving" only on runsheets for the campus's next service day. Preview has no recent runsheets, so a Home check needs a test runsheet for the fixture date: a content channel of type 13 named "MNL <venue> // <Month D, YYYY> // <time>".
- A test person with an email on rock-preview and a Ministry Teams (group type 23) membership passes the sign-in gate as a volunteer.
- "vercel link" in a fresh worktree writes .env.local and adds ".env*" to .gitignore. Revert the .gitignore change, and delete .env.local afterwards.

In the code:
- next.config.js: AUTH0_BASE_URL falls back to https://${VERCEL_URL}.
- src/app/v3-sw.js/route.ts: release = version + VERCEL_GIT_COMMIT_SHA.
- src/v3/home/loadHomeDay.ts and src/lib/v3/home/nextServiceDay.ts: servingOn.
- rock-auth0 actions/post-login/code.js: SOURCE_CONFIG_BY_HOST_SUFFIX.
