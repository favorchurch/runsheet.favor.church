# Testing Guide

This document describes the testing tiers, commands, configuration, and environment controls for the Favor Runsheet Platform.

## Test Commands

The repository provides explicit npm scripts for running tests:

| Command | Description | Scope / Tier |
| --- | --- | --- |
| `pnpm test` | Runs the complete test suite in two jest runs (see below) | Full gate (unit + integration) |
| `pnpm test:full` | Runs the complete test suite | Full gate (unit + integration; alias for `pnpm test`) |
| `pnpm test:unit` | Runs unit tests | All tests outside `tests/integration/` |
| `pnpm test:integration` | Runs integration tests | Tests located in `tests/integration/` |
| `pnpm test:changed` | Runs tests related to changed files | Git working tree diff (`jest --onlyChanged`) |

`pnpm test` runs `scripts/jest-gate.mjs`. It runs every suite except those in `jest.slow-suites.json`, then runs those slow suites in a second jest run with one worker, and fails if either run fails. The slow suites timed out under host load when they shared workers with the rest. Passing any argument (`pnpm test path/to/file`) skips the split and runs plain jest with it.

Which tier to run when (changeset checks, final-ready PR proof, deep runs) is defined once in the testing section of [AGENTS.md](../AGENTS.md).

## Test Tiers

The test suite is divided into explicit tiers:

1. **Unit Tests (`pnpm test:unit`)**:
   - Covers pure helpers, UI components, date/runsheet utilities, and server action business logic with in-memory doubles or mocked dependencies.
   - Located across `src/**/*.test.ts(x)`, `tests/unit/**`, and `tests/config/**`.
   - Fast, deterministic, and isolated.

2. **Integration Tests (`pnpm test:integration`)**:
   - Covers multi-step workflows, write paths, and failure isolation (such as runsheet propagation across multiple targets) with mocked external Rock boundaries.
   - Located in `tests/integration/`.

3. **Current Tiers and Non-Existent Tiers**:
   - **No performance tier exists today**: There are currently no benchmark, load, or stress test suites.
   - **No live / E2E tier exists today**: There are currently no end-to-end tests executed against a live Rock RMS or Auth0 instance. All tests execute against hermetic local mocks and fixtures.

The file lists for `test:unit` and `test:integration` are disjoint, and their union equals the full `test` suite.

## Environment Switches and Resource-Aware Configuration

Jest workers and verbosity are dynamically resolved via `jest.workers.ts` and loaded by `jest.config.ts`.

### `JEST_MAX_WORKERS`

Controls the number of worker processes spawned by Jest.

- **Default**: When unset, Jest uses `50%` of available CPU cores.
- **Valid values**:
  - Positive integers (e.g., `JEST_MAX_WORKERS=2` or `JEST_MAX_WORKERS=4`).
  - Valid percentages between 1% and 100% (e.g., `JEST_MAX_WORKERS=25%` or `JEST_MAX_WORKERS=50%`).
- **Invalid-value fallback**:
  - Invalid values—including `0`, negative numbers (`-1`), non-numeric strings (`abc`), out-of-range percentages (`0%`, `150%`), and empty strings (`""`)—automatically fall back to `50%`.
  - When an invalid value is encountered, a single warning is emitted to `stderr` identifying the bad value (e.g., `Invalid JEST_MAX_WORKERS value "0". Falling back to 50%.`).

### `JEST_VERBOSE`

Controls verbose reporting during test execution.

- **Default**: `false` (verbose output disabled).
- Setting `JEST_VERBOSE=true` enables verbose test logging.
- Any other value (e.g., `false`, `0`, `1`, `abc`, empty string) or leaving it unset leaves verbose disabled (`false`).

## Performance Benchmarks

Detailed empirical benchmark comparisons between `origin/main` (BASE) and the resource-aware configuration (After), including cold vs. warm cache metrics, CPU utilization, peak RSS, and test parity proofs, are documented in [docs/testing-benchmark.md](testing-benchmark.md).

## Mutation Testing

`pnpm test:mutation` runs StrykerJS over the business-rule allowlist in `stryker.config.mjs`. Reports are written to `reports/mutation/` (gitignored). Scores and surviving-mutant notes are in [docs/mutation/baseline.md](mutation/baseline.md) and [docs/mutation/after.md](mutation/after.md). When to run it is set in AGENTS.md.
