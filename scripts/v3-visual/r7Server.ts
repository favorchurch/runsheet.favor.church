/**
 * Which port and command the R7 Playwright config serves the fixture gallery with (tests/bulk-r7/playwright.config.ts).
 * It serves on 8000 as `pnpm dev` does, and takes a free port when something else holds 8000, so the checks never talk to
 * another checkout's server.
 */
export const R7_PREFERRED_PORT = 8000;

/** process.env, or any environment: R7_PORT and R7_REUSE_SERVER are the ones read. */
export type PortEnv = Record<string, string | undefined>;

/** R7_PORT as a port number, or an error that names it. */
export function parsePort(value: string): number {
  const port = Number(value);
  if (!/^\d+$/.test(value.trim()) || port < 1 || port > 65535) throw new Error('R7_PORT must be a port number from 1 to 65535, got "' + value + '"');
  return port;
}

/**
 * R7_PORT when it is set. Reusing a server (R7_REUSE_SERVER=1) without one means the one on 8000, which is where `pnpm dev`
 * puts it, and is not probed. Otherwise 8000 if it is free, else the first free port `probe` finds.
 */
export function choosePort(env: PortEnv, probe: (preferred: number) => number): number {
  if (env.R7_PORT) return parsePort(env.R7_PORT);
  if (env.R7_REUSE_SERVER === '1') return R7_PREFERRED_PORT;
  return probe(R7_PREFERRED_PORT);
}

/**
 * The dev server's command. On 8000 it is `pnpm dev` (which clears .next first). On another port it does not touch .next: a
 * server of this checkout may be using it, and next refuses to start a second one in the same folder rather than break it.
 */
export function devServerCommand(port: number): string {
  return port === R7_PREFERRED_PORT ? 'pnpm dev' : 'pnpm exec next dev --turbopack -p ' + port;
}
