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

## One-off event runsheets

A campus editor can choose **Create New Runsheet → One-off event**, pick the
campus and date, then add one or more campus-local session times. Existing
runsheets for that campus and date can be opened directly. A repeated save
uses the existing exact-title check to reuse older sessions. Concurrent app
saves of the same canonical standalone title share a stable Rock channel GUID;
Rock's unique GUID index admits one insert. Scheduled-service and external
Rock writes are not covered by that standalone guarantee.

Each saved session is a normal runsheet with a **[One-off event]** title
marker. It does not create an RSVP event or Rock Schedule, and it does not
inherit a schedule's Rock roster by name.

Under **Rock schedule**, choose the campus's event category and a date.
Search confirmed Rock sessions by name, including completed sessions on that date. Select a session to prepare its
runsheet or open an existing match, including archived runsheets you can edit. Suggestions do not write to Rock schedules.
The Sunday picker is unchanged.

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
