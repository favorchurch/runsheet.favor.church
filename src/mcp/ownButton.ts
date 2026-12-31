import 'server-only';

import { REDIS_TIMEOUT_MS } from '@/constants/server';
import { appMcpOpen } from './enabled';

async function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Whether the signed-in person should see the app's own Connect AI button (1.3.0).
 * Never throws or hangs past the Redis timeout so the layout always renders.
 */
export async function ownButtonOpen(): Promise<boolean> {
  if (!appMcpOpen()) return false;
  try {
    const [{ createOpenScopes }, { runsheetPorts }] = await Promise.all([
      import('./kernel/app-mcp'),
      import('./ports'),
    ]);
    const ports = runsheetPorts();
    const person = await ports.browserPerson();
    if (!person) return false;
    const result = await withTimeout(createOpenScopes(ports)(person), REDIS_TIMEOUT_MS);
    return result.ok === true;
  } catch {
    return false;
  }
}
