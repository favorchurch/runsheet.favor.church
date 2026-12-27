/**
 * The tabs of one browser that have the same draft open (runsheet 542). One tab holds a draft: it is the one that
 * writes and sends it. The others hear when it is taken, written or gone.
 */
import { newOpId } from '@/v3/offline/draft';

export type DraftNotice = 'taken' | 'written' | 'removed';

export interface DraftTabs {
  /** This page's name among the tabs. */
  id: string;
  /** Tells the other tabs about one draft. */
  post(key: string, what: DraftNotice): void;
  /** Hears the other tabs about one draft. Returns the way to stop. */
  listen(key: string, hear: (what: DraftNotice) => void): () => void;
  /** Runs `work` while no other tab runs work of the same name. */
  alone<T>(name: string, work: () => Promise<T>): Promise<T>;
}

export type TabChannel = Pick<BroadcastChannel, 'postMessage' | 'addEventListener' | 'removeEventListener'>;
export type TabLocks = { request<T>(name: string, work: () => Promise<T>): Promise<T> };

const CHANNEL = 'runsheet-v3-drafts';

/** `locks` unset (an older browser): work runs at once, and the device's holder still refuses the other tab. */
export function createDraftTabs(channel: TabChannel, locks?: TabLocks, id: string = newOpId()): DraftTabs {
  return {
    id,
    post: (key, what) => channel.postMessage({ key, tab: id, what }),
    listen(key, hear) {
      const onMessage = (event: Event) => {
        const data = (event as MessageEvent<{ key?: string; tab?: string; what?: DraftNotice } | null>).data;
        if (data?.key === key && data.tab !== id && data.what) hear(data.what);
      };
      channel.addEventListener('message', onMessage);
      return () => channel.removeEventListener('message', onMessage);
    },
    alone: (name, work) => (locks ? locks.request(`${CHANNEL}|${name}`, work) : work()),
  };
}

let shared: DraftTabs | null | undefined;

/** This page's link to the other tabs, or null where the browser has none. */
export function getDraftTabs(): DraftTabs | null {
  if (shared === undefined) {
    shared = typeof BroadcastChannel === 'function' ? createDraftTabs(new BroadcastChannel(CHANNEL), globalThis.navigator?.locks as TabLocks | undefined) : null;
  }
  return shared;
}
