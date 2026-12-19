---
title: "Patch third-party packages with pnpm patch, with the config in a tracked pnpm-workspace.yaml"
author: Rico
date: 2026-12-19
branch: docs/learning-pnpm-patch-config
cost: { minutes: 172, tokens: 1474412 }
id: l-636a61d6
scope: repo
status: active
src: agent
touches:
  - next.config.js
  - package.json
  - src/v3/offline/draftSync.ts
  - src/v3/sync/__tests__/fieldSync.test.ts
  - src/v3/sync/__tests__/useFieldSync.strict.test.tsx
  - src/v3/sync/fieldSync.ts
  - src/v3/sync/useFieldSync.ts
  - tests/unit/config/contentSecurityPolicy.test.ts
  - src/server-actions/internal/rockResolveAccess.test.ts
  - src/server-actions/internal/rockResolveAccess.ts
---

## Decided
Patch a third-party package with pnpm patch and keep the patch config in pnpm-workspace.yaml, which is tracked in git. We patched openid-client 5.7.1 this way instead of migrating to Auth0 v4 (F16, PR #297).

## Tried and ruled out
- The "pnpm" field in package.json: pnpm 10 ignores it and prints a warning. Locally the install still looks fine because node_modules is already patched, which hides the problem.
- Leaving pnpm-workspace.yaml in .gitignore (it was ignored before #297): a clean frozen install, as on Vercel, then fails with ERR_PNPM_LOCKFILE_CONFIG_MISMATCH, because the lockfile records the patch and the config doesn't.

## Watch out
- Vercel builds with the pnpm version in package.json packageManager (10.33.0). Its install log says "Done in ~1s" from cache even when a patch changed. Confirm the patch at runtime, not from the build log.
- Test a clean install in a scratch copy (package.json, pnpm-lock.yaml, pnpm-workspace.yaml, patches/) with pnpm install --frozen-lockfile before pushing a patch.
- A patched package that is only a transitive dependency has no types for tsc. Tests require() it with an eslint-disable for no-var-requires.
- The patch matches the exact version (openid-client@5.7.1). If @auth0/nextjs-auth0 moves to another openid-client version, the patch stops applying. tests/unit/config/openidClientUrlParse.test.ts fails when that happens.

In the code: patches/openid-client@5.7.1.patch, pnpm-workspace.yaml (patchedDependencies), .gitignore, tests/unit/config/openidClientUrlParse.test.ts.
