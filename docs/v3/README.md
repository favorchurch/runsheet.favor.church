# Runsheet Studio V3

Runsheet Studio (`package.json` `2.0.0`) replaces the legacy single-page editor at `/` with a multi-screen Next.js App Router application under `src/app/(v3)/`, backed by Rock RMS and a Supabase V3 store for revisions, change logs, version snapshots, seen markers, and live presence.

## Architecture

### Routes (`src/app/`)

| Route | File | Purpose |
| --- | --- | --- |
| `/` | `src/app/(v3)/page.tsx` | Home (serving assignments, upcoming services you plan, recent changes) |
| `/roster` | `src/app/(v3)/roster/page.tsx` | Volunteer calendar and accept/decline assignment responses |
| `/services` | `src/app/(v3)/(list)/services/page.tsx` | Campus services list, New service / batch create, and Templates. Its own route group, so a tap on a runsheet never shows the list's loading shapes (issue 644) |
| `/services/[channelId]` | `src/app/(v3)/services/[channelId]/page.tsx` | Unified service workspace (read-first while live, Cards view, Table view, Activity editor, Version history) |
| `/runsheet` | `src/app/(v3)/runsheet/page.tsx` | Runsheet tab: opens the running service (or next/last service today) in the same workspace |
| `/offline` | `src/app/(v3)/offline/page.tsx` | Offline fallback shell served by the service worker at `/v3-sw.js` (`src/app/v3-sw.js/route.ts`, source in `src/v3/offline/serviceWorkerSource.ts`) |
| `/signin` | `src/app/signin/page.tsx` | Sign-in and Rock access-gate screen (`signedOut`, `failed`, `ineligible`) |
| `/[channelId]` | `src/app/legacy-link/[channelId]/page.tsx` | Legacy link redirect to `/services/[channelId]` after `requireServerSession()`. The middleware rewrites one-part channel-id addresses here, because a root `[channelId]` route would catch every unknown one-part address. |
| `/create` | `src/app/create/page.tsx` | Old bookmark redirect to `/services?new=1` after `requireServerSession()` |
| `/dev/v3/[render]` | `src/app/dev/v3/[render]/page.tsx` | Local-only fixture gallery for visual parity review (guarded) |

### View buttons: Cards and Table

The service workspace has two views, Cards and Table (`?view=bulk`), chosen with two buttons that show their names.

**Exception: rule C3 of the stamped R7 design (issue 351).** The view buttons are hidden while a text cell is open under 900 px, and this stays. They are back as soon as the cell closes.

`src/app/(v3)/layout.tsx` (`force-dynamic`) enforces `resolveV3Gate()` per request, redirects signed-out visitors to `/signin`, renders `SignInScreen` in place for `failed`/`ineligible` states, mounts `AppShell` (`src/v3/shell/AppShell.tsx`) with `RAIL_COOKIE` preference, and mounts `OfflineSupport` (`src/v3/offline/OfflineSupport.tsx`) scoped to the signed-in `personId`.

`src/middleware.ts` forwards `REQUEST_PATH_HEADER` for `/signin` `returnTo` redirects and checks `APP_MAJOR_VERSION_COOKIE` (`src/lib/appVersionCookie.ts`; bumping `package.json` to `2.0.0` rotates the major version cookie from `1` to `2`).

### Feature and Domain Modules

- **UI & Design Tokens (`src/v3/`)**: `styles/tokens.css` (Green Room palette, spacing, radii, typography scales), `styles/fonts.ts` (`Favor Sans` 400/700 and `Favorvetica Bold` from `public/fonts/favor/`), `styles/v3.css`, `ui/` primitives, `shell/` navigation rail and mobile tab bar, `signin/`, `home/`, `roster/`, `services/`, `batch/`, `templates/`, `workspace/`, `editor/`, `bulk/`, `cell-bar/`, `live-edit/`, `runsheet-tab/`, `actions/`, `awareness/`, `history/`, `sync/`, `offline/`, and `fixtures/`.
- **Domain & Rock/Store Clients (`src/lib/v3/` & `src/server-actions/v3/`)**: `plan/`, `roster/`, `services/`, `batch/`, `schedule/`, `templates/`, and `store/`.
- **V3 Store (`db/v3/001_v3_store.sql`)**: Five prefix-scoped tables (`<prefix>channel_revisions`, `<prefix>change_log`, `<prefix>version_snapshots`, `<prefix>seen_markers`, `<prefix>presence`) and the atomic `<prefix>append_changes` PL/pgSQL RPC. All tables enable RLS with no `anon` or `authenticated` policies (`service_role` only). Preacher Notes field values are redacted both in app code and inside `<prefix>append_changes`.

## One-time welcome (issue 521)

A dialog, "Look and text size", asks each device once for the look (Rosemary, stored as `green`, or Classic) and the runsheet text size (`src/v3/welcome/`). It can open only on Home, Services and Roster, once the shell knows no service is running for the campus it watches. It does not open on an arrival where the person is offline or has already pressed, typed or scrolled, where the decision takes over 4 seconds, or where another dialog is open. Closing it writes `runsheet.welcome.v1 = "1"` in localStorage, and it never opens again on that device. It never opens when storage is blocked.

**Browser tests:** a test that lands on the real Home, Services or Roster must set `runsheet.welcome.v1` first, or the dialog and its focus trap are in the way.

## Fixture Gallery Guard (`/dev/v3/[render]`)

`src/app/dev/v3/[render]/page.tsx` (`force-dynamic`) checks `isFixtureGalleryEnabled()` (`src/v3/fixtures/gallery/guard.ts`) on every request and calls `notFound()` unless **all** of the following hold:

- `V3_FIXTURE_GALLERY` is strictly `'1'`
- `NODE_ENV` is not `'production'`
- Neither `VERCEL` nor `VERCEL_ENV` is set

All gallery screens render from static fixture data in `src/v3/fixtures/registry.ts` and never call Rock or server actions.

## Environment Variables

In addition to the Rock, Auth0, and optional Redis variables documented in the root [README.md](../../README.md), V3 uses:

| Variable | Required | Notes |
| --- | --- | --- |
| `RUNSHEET_V3_STORE_TABLE_PREFIX` | **Required in every environment** | **No default.** Must be lowercase letters, digits, or underscores starting with a letter (max 29 chars including trailing `_`, normalized in `src/lib/v3/store/config.ts`). If unset or empty, the V3 store degrades to unavailable and logs a warning once. The production prefix `runsheet_v3_` is refused outside `VERCEL_ENV=production`. |
| `SUPABASE_URL` | Required for V3 store | Supabase project URL (`https://...`, no query string or hash). Can be overridden by `RUNSHEET_V3_STORE_URL`. |
| `SUPABASE_SERVICE_ROLE_KEY` | Required for V3 store | Server-only service role key. **Never commit or expose as `NEXT_PUBLIC_`.** Can be overridden by `RUNSHEET_V3_STORE_SERVICE_ROLE_KEY`. |
| `V3_FIXTURE_GALLERY` | Local design review only | Set to `'1'` locally to enable `/dev/v3/[render]`; never set in production or Vercel environments. |

## Migration Runbook

### 1. Supabase V3 Store DDL

1. Verify `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and `RUNSHEET_V3_STORE_TABLE_PREFIX` are configured in the target environment (e.g. `runsheet_v3_` only when `VERCEL_ENV=production`, a dedicated preview/staging prefix otherwise).
2. Apply `db/v3/001_v3_store.sql` in production (for non-production prefixes, generate the matching prefix-scoped DDL with `buildV3StoreDdl(prefix)` from `src/lib/v3/store/ddl.ts`). The SQL is idempotent (`CREATE TABLE IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`, `REVOKE ALL ... FROM PUBLIC, anon, authenticated`, `GRANT ... TO service_role`).
3. Verify the five tables, indexes, and `<prefix>append_changes` function exist and RLS is enabled on all five tables.

### 2. Rock Template Migration

`scripts/v3-migrate-templates.ts` promotes each campus's legacy `<CAMPUS> // Runsheet Master Template` channel into the V3 named-template model as that campus's default Sunday template. `scripts/v3-restore-templates.ts` reverses it from the JSON backup written before any write.

Both scripts read `ROCK_API_URL` and `ROCK_API_KEY` from `.env.local` / environment, refuse writes when `--env` (`preview` or `prod`) does not match the hostname in `ROCK_API_URL` (`rock-preview.favor.church` vs `rock.favor.church`), default to a read-only dry run unless `--apply` is passed, and read back + diff Rock after writing (exit `0` ok, `1` failed/mismatch, `2` refused).

```bash
# 1. Dry run against preview (writes backup JSON under .scratch/v3-template-migration/ and makes 0 Rock writes)
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-migrate-templates.ts --env preview

# 2. Apply against preview
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-migrate-templates.ts --env preview --apply

# 3. Production dry run, then apply
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-migrate-templates.ts --env prod
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-migrate-templates.ts --env prod --apply

# Rollback using the pre-migration backup file (dry run first, then --apply)
TS_NODE_ESM=false pnpm exec ts-node --compiler-options '{"module":"CommonJS","moduleResolution":"node"}' \
  scripts/v3-restore-templates.ts --env prod --backup <backup-file.json> --apply
```

## Rebasing `#149` (Non-Sunday Events & Suggestions)

V3 (T2) deleted the legacy root page `src/app/page.tsx` and moved `/` to `src/app/(v3)/page.tsx`. When rebasing or merging PR `#149`:

1. **Conflict**: Git will report a modify/delete conflict on `src/app/page.tsx` (deleted in V3, modified in `#149`).
2. **Resolution**: **Keep the deletion of `src/app/page.tsx`** (`git rm src/app/page.tsx`), and **re-home `#149`'s landing UI** (event discovery / `"Can't find an event? Suggest one"` flow and suggestions panel) **into V3 Services** (`src/v3/services/` and `src/app/(v3)/services/`).
