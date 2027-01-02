import { OutdatedCodeError, reportActionError } from './appUpdate';

const CHECK_MS = 5000;

/** True when the server answers that the file does not exist. No answer is not that: the connection may be down. */
async function isGone(file: string): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), CHECK_MS);
  });
  const asked = fetch(file, { method: 'HEAD', cache: 'no-store' }).then(
    (answer) => answer.status === 404,
    () => false,
  );
  return Promise.race([asked, late]).finally(() => clearTimeout(timer));
}

/**
 * Loads server actions on first use. After a deploy the files of an older tab are gone, so the load fails before
 * any call is made. That is told apart from a lost connection, so the app asks for a reload (see appUpdate).
 */
export async function loadActions<T>(load: () => Promise<T>): Promise<T> {
  try {
    return await load();
  } catch (error) {
    const { name, request } = (error ?? {}) as { name?: unknown; request?: unknown };
    if (name === 'ChunkLoadError' && typeof request === 'string' && (await isGone(request))) {
      const outdated = new OutdatedCodeError();
      // Told here too: some callers only say that it did not work.
      reportActionError(outdated);
      throw outdated;
    }
    throw error;
  }
}
