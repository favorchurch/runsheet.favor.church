---
title: Preview sign-in needs the shared preview Auth0 client to sign ID tokens with RS256
author: Rico
date: 2026-12-13
branch: main
cost: { minutes: 1, tokens: 1144 }
id: l-bedfe1cf
scope: repo
status: active
src: agent
touches:
  - src/auth0-hooks/server/getServerSession.ts
---

## Decided
Runsheet preview sign-in uses the shared Auth0 client "Favor Church Apps (Preview)" on the favorchurch-preview tenant. Its ID token signing algorithm must be RS256, because @auth0/nextjs-auth0 expects RS256. It had no algorithm set, so Auth0 defaulted to HS256 and preview sign-in failed. Fixed 2026-12-13 on the preview tenant only.

## Tried and ruled out
Changing the app to accept HS256: rejected. The fix belongs in tenant config, and other preview apps on the same client expect RS256 too.

## Watch out
The same client serves the bible, famcard, forms, next, rsvp and runsheet previews plus localhost, so changing it affects all of them. The Management API rejects jwt_configuration.secret_encoded in a PATCH body, so send only alg and lifetime_in_seconds.

In the code:
- auth0 api patch clients/<client id> --data '{"jwt_configuration":{"alg":"RS256","lifetime_in_seconds":36000}}'
- The CLI here needs HTTPS_PROXY=http://127.0.0.1:18080.
- App side: src/app/api/auth/[auth0]/route.ts and src/auth0-hooks/server/getServerSession.ts (nextjs-auth0, RS256 expected).
