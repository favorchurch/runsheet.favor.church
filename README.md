# Favor Runsheet Platform

A spreadsheet-style editor for Favor Church service runsheets, backed by Rock RMS.

A runsheet is a Rock **ContentChannel**; each segment is a **ContentChannelItem**.
The grid's columns are the channel's item attributes, so they are discovered at
runtime rather than hardcoded — a new attribute in Rock shows up as a new column.

## Getting started

```bash
pnpm install
pnpm dev            # http://localhost:3000
```

Required environment variables (`.env.local`):

| Variable | Purpose |
| --- | --- |
| `ROCK_API_URL` / `NEXT_PUBLIC_ROCK_API_URL` | Rock REST API base, e.g. `https://rock.favor.church/api` |
| `ROCK_API_KEY` | Rock API key. **Never commit this.** |
| `AUTH0_*` | Auth0 config — see `auth0.config.js` |
| `REDIS_URL` | Optional; the Rock object cache is skipped when unset |
| `REDIS_KEY_PREFIX` | Optional; put before every Redis key, locks too. Give each deployment on one Redis server its own |
| `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` | Server-only access to the shared-apps Supabase project that stores event suggestions. **Never commit the key or expose it as `NEXT_PUBLIC_`.** |
| `RSVP_LINK_ENABLED` | Off by default, and on only when it is exactly `true`. On, it shows **Check in team** (RSVP's team check-in) on the service page, Team grid and My roster. The link opens `rsvp.favor.church` only when `VERCEL_ENV` is exactly `production`, and `preview.rsvp.favor.church` otherwise. With the flag on, `/services?campus&date&time&type` also opens the matching runsheet. It is read on the server and never `NEXT_PUBLIC_`. Any change, including turning it off (the first rollback), takes effect only after a redeploy |
| `RUNSHEET_MCP_ENABLED` | Off by default, and on only when it is exactly `true`. On, `POST /mcp` answers AI assistants that send their own sign-in token with two read-only tools, and the sidebar and account sheet show **Connect AI**. Rock says who the caller is, and the app's own access rules decide each message. Item titles, starts and lengths are all it returns: never notes, columns or rosters. Off, such a `POST` answers 404. Any change takes effect only after a redeploy |
| `APP_MCP` | Off by default. `on` or `testers` mounts the app's own sign-in for assistants: its discovery, sign-in and consent addresses, and `POST /mcp` for the passes they give. `testers` gives passes only to the people in `APP_MCP_TESTERS`. Its tools (`src/mcp/tools`) only read, and give what the app shows the same person. Any change takes effect only after a redeploy |
| `APP_MCP_TESTERS` | Empty by default. Rock person ids, separated by commas, who may get a pass while `APP_MCP` is `testers` |
| `APP_MCP_STEPS` | Empty by default, so no pass is given. Numbers of the open steps, separated by commas. Step `1` opens read access, and any later step also lets a pass ask for write access |
| `SUPABASE_PREFIX` | Table prefix: `runsheet_` in production, `runsheet_preview_` on preview. Suggestions are disabled (fail closed) when it is unset or invalid |

```bash
pnpm build            # production build (lint + typecheck included)
pnpm typecheck        # tsc --noEmit on its own
pnpm test             # run full test suite (jest)
pnpm test:full        # run full test suite (jest)
pnpm test:unit        # run unit tests
pnpm test:integration # run integration tests
pnpm test:changed     # run tests for files changed since last commit
pnpm list:channels    # print the Rock channel ids that hold runsheets
```

See [docs/testing.md](docs/testing.md) for test tiers, commands, and environment variables (`JEST_MAX_WORKERS`, `JEST_VERBOSE`).

## Layout

```
src/
  app/                     Next.js App Router entry, root layout, global CSS
  components/runsheet/     The editor UI
    RunsheetManager        Channel picker and load/create flow
    RunsheetTableEditor    The grid: rows, merged time cells, drag reorder, save
    RichTextCell           Tiptap editor mounted on the cell being edited
    RichTextToolbar        One formatting bar, acting on the open cell
    RichTextContent        Read-only renderer for every other cell
    PeopleSearchDropdown   Picker for Rock Person-backed columns
  server-actions/          The only write boundary to Rock — see its README
  auth0-hooks/             Auth0 session plus Rock-backed authorization helpers
  lib/                     richText, sanitizeRichText, runsheetTime, logging
  constants/               client.ts (public), server.ts (secrets), runsheet config
  types/                   Shared shapes; Runsheet.ts covers the grid
  util-date/ util-rock/ util-connect/   Pure helpers
scripts/                   One-off operational scripts
tests/                     Jest setup and module mocks
public/                    Static assets served at /
```

## Cell formatting

Text cells are rich text. Click a cell to edit it and use the formatting bar
above the grid: bold, italic, underline, strikethrough, text and fill colour,
alignment, lists, and clear formatting. `Cmd/Ctrl+B`, `I` and `U` work as usual.
`Enter` saves the cell, `Shift+Enter` adds a line inside it, `Escape` closes it.

Values are stored as a small subset of HTML (`src/lib/richText.ts` defines the
allowlist). Cells written before this editor used `**bold**` / `~~italic~~`
markers, and those are converted on read, so old runsheets keep their formatting
without a migration. Rock's own `ContentChannelItem.Title` column is written as
plain text so Rock's admin screens stay readable; the formatted title lives in
the `ACTIVITYTITLE` attribute.

Person-backed columns (Rock field type 18, plus keys containing `PLATFORM`,
`ANCHOR` or `PREACHER`) stay a people picker rather than a rich-text cell — the
stored value has to remain a resolvable person name.

## Preacher Notes

Each runsheet supports attaching preacher notes (PDFs) uploaded to Rock RMS Asset Manager:
- **Where files live in Rock**: Stored in Rock Asset Manager (Local Content) directly under `PreacherNotes/<CAMPUS>/`, named `YYYY-MM-DD <Service Time> <original name>.pdf` from the runsheet title (Rock stores spaces as `_`, e.g. `2026-10-06_7PM_Sermon.pdf`). A name Rock already holds gets `_2`, `_3`, … Each file is referenced in the channel's `PreacherNotes` attribute.
- **Editors only**: Access is restricted to users with runsheet editor permissions for the given campus.
- **4.4 MB cap**: File sizes are validated on both client and server to strictly enforce the 4.4 MB maximum limit per PDF.
- **Unlink-only**: Removing a note removes its entry from the runsheet's attribute list, but the underlying file stays preserved in Rock's Asset Manager.

## Non-Sunday events

Runsheets are not only for Sunday services. A special event (a prayer night,
Good Friday, a conference) gets one runsheet per session, all named
`<CAMPUS> <Title> // <Month D, YYYY> // <time>` like any other runsheet.

- **Editors create** special events from the create page: a date, a title, one
  or more session times and an optional venue. The venue goes in the channel
  Description, never the name, so the duplicate check still matches.
- **Find before create.** While the title is typed, the form checks existing
  runsheets first, then the campus's scheduled Rock event occurrences, and
  lists matches so an editor opens the existing runsheet instead of making a
  duplicate. Rock is only read here; nothing is written to Rock calendars or
  RSVP.
- **Viewers suggest.** "Can't find an event? Suggest one" on the Services page runs
  the same check, then saves a suggestion for the campus editors. A pending
  suggestion for the same event is not duplicated.
- **Editors accept** suggestions for their own campus from the suggestions
  panel; accepting creates the runsheets through the normal create flow.
- Sessions of one special event on the same day are grouped as one card in the
  Services list. Sunday services are not grouped. Home shows every session of
  the next service day as its own card, since each has its own rundown.

Suggestions live in the shared-apps Supabase project, in
`<SUPABASE_PREFIX>event_suggestions` (DDL in `supabase/`). Row-level
security is on with no anon or authenticated access; only the server, with the
service-role key, reads or writes it.

## Assistants (`/mcp`)

`GET` and `HEAD` `/mcp` answer 405 whatever the switches say: there is no browser page there, and only `POST` follows the
switches. `scripts/mcp-role-proof.mjs` checks test people's passes against the preview; its header says how to run it.

There are two sets of tools. Those of the app's own sign-in are in `src/mcp/tools`, with their guides in `src/mcp/guides.ts`: each
calls the server actions the pages call, and `tools.proof.test.ts` compares its answers with the website for every made-up role.
They never reach Rock MCP: `relay.contract.test.ts` pins what that is answered.

For assistants that send their own sign-in token, `src/mcp/app.ts` holds the tools, `identity.ts` works out who is calling and `order.ts` decides what leaves the app. Each
message runs as that person (`runAsCaller`), so the same access rules apply as in the browser, and Rock writes are refused.

`src/connect-ai/` and `src/mcp/chat-app.*` are generated from a shared source. Do not edit them: a test compares their hash.

## Known gaps

- **The runsheet list is hardcoded.** `RunsheetManager` lists a fixed set of
  channel ids and calls `getRockContentChannelOptions()` without using the
  result. It should instead fetch the runsheet channels the signed-in user can
  actually see in Rock. `pnpm list:channels` is the stopgap for finding ids.
- **Section-scoped authorization is dormant.** `rockResolveAccess` only resolves
  `campusIds`, so the section helpers in `auth0-hooks/server/` always see empty
  lists. They are inherited from the Connect portal this app was split out of.
- **Saving is chatty.** `rockBulkSaveRunsheetItems` issues a handful of Rock
  requests per row, so saving a long runsheet takes a few seconds.
- **Concurrent special-event creates can duplicate.** Two editors creating the
  same new event at the same moment can both create a channel; Rock does not
  enforce unique names. Sequential re-submits are caught.
