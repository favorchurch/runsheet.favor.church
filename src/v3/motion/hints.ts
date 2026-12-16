import type { MotionMode } from './mode';

/**
 * First-use hints (SPEC 14.8). Shown once per person and per context, 0.7 s after arriving,
 * only on touch-sized layouts, never while a sheet or editor is open, never during a running
 * service, never to roles without the gesture. Reduced motion shows the tip line only.
 */
export type HintContext = 'assignments' | 'activities';

export const HINT_DELAY_MS = 700;
export const HINT_STORAGE_KEY = 'rs-motion-hints';

export const HINT_TIPS: Record<HintContext, string> = {
  assignments: 'Swipe right to accept. Swipe left to decline.',
  activities: 'Swipe a row for Edit, Duplicate and Delete. Hold a row to reorder.',
};

type HintStorage = Pick<Storage, 'getItem' | 'setItem'>;

export interface HintStore {
  hasSeen(context: HintContext): boolean;
  /**
   * Atomically take the one showing: true the first time for this person and context, false after.
   * The flag is written before the hint plays, so a reload mid-hint does not repeat it.
   */
  claim(context: HintContext): boolean;
  /** Forget everything (the prototype control "Show gesture hints again"). */
  reset(): void;
}

function defaultStorage(): HintStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

/**
 * Hints live in one localStorage entry per person. Unreadable, corrupt or unavailable storage
 * degrades to memory for the session: the hint may repeat after a reload but never throws.
 */
export function createHintStore(options: { personId?: string; storage?: HintStorage } = {}): HintStore {
  const storage = options.storage ?? defaultStorage();
  const key = options.personId ? `${HINT_STORAGE_KEY}:${options.personId}` : HINT_STORAGE_KEY;
  const memory: Partial<Record<HintContext, true>> = {};

  function load(): Partial<Record<HintContext, true>> {
    try {
      const parsed: unknown = JSON.parse(storage?.getItem(key) ?? '{}');
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        const seen = parsed as Record<string, unknown>;
        return { ...(seen.assignments === true && { assignments: true as const }), ...(seen.activities === true && { activities: true as const }) };
      }
    } catch {
      /* unreadable storage: fall through to memory */
    }
    return {};
  }

  const seen = (context: HintContext) => memory[context] === true || load()[context] === true;

  return {
    hasSeen: seen,
    claim(context) {
      if (seen(context)) return false;
      memory[context] = true;
      try {
        storage?.setItem(key, JSON.stringify({ ...load(), ...memory }));
      } catch {
        /* quota or private mode: the in-memory flag still holds for this session */
      }
      return true;
    },
    reset() {
      for (const context of Object.keys(memory) as HintContext[]) delete memory[context];
      try {
        storage?.setItem(key, '{}');
      } catch {
        /* nothing to clear */
      }
    },
  };
}

export interface HintEnvironment {
  context: HintContext;
  /** Touch-sized layout: under 900 px wide or a coarse pointer. */
  touchLayout: boolean;
  /** Any sheet, popover or the editor is open. */
  overlayOpen: boolean;
  /** Reordering state is on. */
  reordering: boolean;
  /** The workspace's service is running (always false on Home and Roster). */
  serviceRunning: boolean;
  /** The role has this gesture: planner with editing allowed for activities, an assignee for assignments. */
  roleHasGesture: boolean;
  /** An eligible row exists in the list. */
  hasEligibleRow: boolean;
  mode: MotionMode;
}

export interface HintPlan {
  /** Show the tip line above the list. */
  tip: boolean;
  /** Also peek the first eligible row (slide to show each action). False under reduced motion. */
  peek: boolean;
}

export interface ScheduleHintOptions {
  store: HintStore;
  /** Read the live environment. It is read when scheduling and again when the delay ends. */
  getEnvironment(): HintEnvironment;
  /** Show the hint. Runs only after the once-only claim succeeded. */
  show(plan: HintPlan, context: HintContext): void;
  delayMs?: number;
}

/**
 * Show a hint once, 0.7 s after arriving, if it is still allowed then. The claim is taken at
 * show time, so a hint that was never shown (desktop layout, running service, screen left)
 * does not use up the person's one showing. Returns a cancel for leaving the screen.
 */
export function scheduleHint({ store, getEnvironment, show, delayMs = HINT_DELAY_MS }: ScheduleHintOptions): () => void {
  const first = getEnvironment();
  if (!planHint(first) || store.hasSeen(first.context)) return () => undefined;
  const timer = setTimeout(() => {
    const now = getEnvironment();
    const plan = now.context === first.context ? planHint(now) : null;
    if (plan && store.claim(now.context)) show(plan, now.context);
  }, delayMs);
  return () => clearTimeout(timer);
}

/** What to show for a context in an environment, before the once-only claim. null: show nothing. */
export function planHint(env: HintEnvironment): HintPlan | null {
  if (!env.touchLayout || env.overlayOpen || env.reordering || env.serviceRunning || env.mode === 'calm' || !env.roleHasGesture || !env.hasEligibleRow) return null;
  return { tip: true, peek: env.mode === 'expressive' };
}
