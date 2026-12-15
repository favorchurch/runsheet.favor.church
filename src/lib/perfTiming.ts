/**
 * Opt-in server render timing.
 *
 * `timed(label, fn)` runs `fn` and, only when `RUNSHEET_PERF_LOG=1`, logs
 * `[perf] <label> <n>ms`. The line carries the label and the duration and nothing
 * else: callers pass a fixed label, never a name, email, id or URL. With the flag
 * unset it is a plain call to `fn`. The flag is read per call, so it can be
 * flipped without a rebuild.
 */
export function isPerfLogEnabled(): boolean {
  return process.env.RUNSHEET_PERF_LOG === '1';
}

export async function timed<T>(label: string, fn: () => Promise<T>): Promise<T> {
  if (!isPerfLogEnabled()) return fn();

  const start = performance.now();
  try {
    return await fn();
  } finally {
    console.info(`[perf] ${label} ${Math.round(performance.now() - start)}ms`);
  }
}
