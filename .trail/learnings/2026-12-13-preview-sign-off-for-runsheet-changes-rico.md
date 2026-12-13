---
title: Preview sign-off for runsheet changes goes through the preview branch and relayed ZZ Test sign-in codes
author: Rico
date: 2026-12-13
branch: docs/149-non-sunday-events
cost: { minutes: 1, tokens: 3045 }
id: l-a33f734e
scope: repo
status: active
src: agent
---

## Decided
To show unmerged work on preview.runsheet.favor.church for sign-off, merge the reviewed commit into the `preview` branch with a normal push. Never force-push `preview`: it carries preview-only commits. `vercel inspect preview.runsheet.favor.church --scope favor-church` tells you which deployment the preview host serves.

## Tried and ruled out
Office's own visual gate cannot capture this app: every page needs an Auth0 sign-in and the run checkout has no env, so the preview start exits before readiness. Rico waives it and signs off preview screenshots himself.
Signing in as ezerbot@favor.church on preview does not work: it is not a preview user, and Auth0 shows a "Sign up" form. Do not submit it.

## Watch out
Test sign-ins use the ZZ Test aliases (shared+rs100-mnl, shared+rs100-mnledit). Their codes land in the shared mailbox, which needs Rico's OK to read, so someone relays them. Auth0 passwordless codes expire within minutes: press Resend right when the relay is ready, or the relayed code fails with "Code is invalid".
A leftover Auth0 session can drop you into another user's sign-up prompt. Clear it with the tenant's /v2/logout before signing in.
ego-browser's page.screenshot() returns a temp-file path, not image bytes. Copy that file; writing the return value saves a 76-byte text file.

In the code: deploy flow only, no code paths. Preview Auth0 tenant favorchurch-preview, client "Favor Church Apps (Preview)", RS256.
