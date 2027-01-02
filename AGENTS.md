Use semver to update versions

## Testing

This is the one canonical testing section for agents. Details (tiers, Jest env switches, mutation reports) live in [docs/testing.md](docs/testing.md).

- **Setup:** package root is the repo root (`package.json`, `pnpm-lock.yaml`). Node >=24 and pnpm 10 (`packageManager: pnpm@10.33.0`). Run `pnpm install --frozen-lockfile`. No Python or Deno toolchain applies here.
- **What matters:** unit tests for `src/lib/` business rules (access policy, runsheet date/match/propagate/diff, roster and schedule) and server actions, plus `tests/integration/` write paths. UI tests stay smoke-level.
- **Boundaries:** tests run only against mocked Rock and Auth0 boundaries. No test reads or writes production Rock, a database, or needs a privileged secret. Keep the `secret-scan.yml` gitleaks guard (blocked by Actions policy today, see CI) and the access-policy tests intact.
- **Commands:** `pnpm typecheck`, `pnpm exec next lint` (read-only lint), `pnpm test:unit` (cheap), `pnpm test` (full gate), `pnpm build` (before ready). `pnpm lint` runs `next lint --fix` and rewrites files, so it is not read-only.
- **Tier 1, changeset checks:** `pnpm test:changed` or `pnpm test:unit`, plus `pnpm typecheck`.
- **Tier 2, final-ready PR proof:** `pnpm typecheck && pnpm exec next lint && pnpm test && pnpm build`.
- **Tier 3, post-merge or deep runs:** `pnpm test:mutation` (StrykerJS, 20 to 50 minutes on a 16 GiB Mac). It is targeted and deep, never per-commit. Run it when a change touches an allowlisted business-rule module in `stryker.config.mjs`, or as pre-merge deep proof. Property and mutation tests are not routine checks. Technique approved in [runsheet#91](https://github.com/favorchurch/runsheet.favor.church/issues/91) and [rock-steward#156](https://github.com/favorchurch/rock-steward/issues/156).
- **Tier 4, real data or credentials:** none exist. Every Rock and Auth0 boundary is mocked.
- **CI:** the only GitHub workflow is `.github/workflows/secret-scan.yml`, so there is no CI test gate today. Vercel builds on every push. Actions permissions are `allowed_actions: local_only` (checked with `gh api repos/favorchurch/runsheet.favor.church/actions/permissions`), which allows only actions defined in repositories owned by this org or enterprise. `secret-scan.yml` uses the external `actions/checkout@v4`, so it cannot run today: every run ends in `startup_failure` (`gh run list --workflow secret-scan.yml`). Fixing that belongs to rock-steward#157.
- **Sign-in and assistant tests on a deployed site:** use only `https://preview.runsheet.favor.church` (assistants: `https://preview.runsheet.favor.church/mcp`). It runs the `preview` branch against preview Rock and opens without a Vercel login. Never use another `*.vercel.app` address or production for such a test. Do not read or change the project's deployment protection settings in Vercel, not even to look: the answer can contain secrets. Ask the owner instead.
- **Receipts:** if a PR has a GitHub Actions test run, inspect that run. Otherwise quote the local command output with its exit code in the PR or issue.
- **Ownership:** [rock-steward#157](https://github.com/favorchurch/rock-steward/issues/157) owns CI cadence, caching, runner and action permissions, required-check semantics and rollout. Do not add a second testing section here or in CLAUDE.md.

## Design

- Read [DESIGN.md](DESIGN.md) before you design or change any screen, and follow it.
- If Rico decides something that conflicts, follow Rico, and update DESIGN.md in the same pull request with the date and his words.
- A change to the look updates DESIGN.md in the same pull request. A gold-stamped design updates it when it is built, not before.
- Finished docs are listed in [docs/history.jsonl](docs/history.jsonl). Read one with `git show <last_commit>:<path>`.

<!-- favor-review-policy:start -->
## Recommended PR review

Favor Review (`/review`) is an optional, recommended code review service available to Favor Church contributors and agents. Use it when beneficial to improve code quality and identify potential issues.

Favor Review is not a merge gate. Neither requesting a review, receiving a completed review, nor obtaining an approval verdict is required to merge. Review verdicts are advisory.

Exercise engineering judgment, address genuine issues, and comply with existing repository safeguards and merge authorization.

To use it, post `/review` as the first line of a PR comment (`gh pr comment <n> --body "/review"`). Personal, local, subagent and other review mechanisms remain valid. Pending reviews, service failures and exhausted subscriptions do not by themselves block a merge. If someone explicitly asks for a particular review workflow for a task, follow that request for that task only.
<!-- favor-review-policy:end -->
