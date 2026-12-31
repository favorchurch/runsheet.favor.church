/**
 * Drafts of the services a person switched away from (issue 670). A draft lives in its controller: its changes,
 * its Undo and a Save on its way. Here that controller outlives the screen, so a service of the same day opened
 * again goes on where it was. The leave guard still asks about these changes on the way out of the day.
 */
import { useSyncExternalStore } from 'react';
import { dayOf, serviceOf, switchesTo } from '@/v3/service-day/day';
import { nothingLeft, register, screenChanged, type LeaveScreen } from './leave/guard';
import { draftCount } from './model';
import type { DraftController } from './useRunsheetDraft';

// The controller's plan type does not matter here: nothing reads the plan.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Controller = DraftController<any>;

interface Kept {
  channelId: number;
  controller: Controller;
  end: () => void;
}

const kept = new Map<string, Kept>();
const markListeners = new Set<() => void>();
const settledListeners = new Set<() => void>();
/** The ids of kept services with unsaved changes, in one string so that React sees when it changes. */
let marks = '';

function remark() {
  const next = [...kept.values()]
    .filter(({ controller }) => unsaved(controller))
    .map(({ channelId }) => channelId)
    .sort((a, b) => a - b)
    .join(',');
  if (next === marks) return;
  marks = next;
  markListeners.forEach((listener) => listener());
}

const unsaved = (controller: Controller) => draftCount(controller.getSnapshot().draft) > 0;

/** Something of it would be lost with the screen. */
function worthKeeping(controller: Controller): boolean {
  const { draft, saving, moved } = controller.getSnapshot();
  return unsaved(controller) || saving || moved || draft.past.length > 0 || draft.future.length > 0;
}

/** The kept draft of a runsheet. It stays kept until `unkeep`: a render may be thrown away. */
export function keptDraft(key: string): Controller | undefined {
  return kept.get(key)?.controller;
}

/** The draft is on screen again. */
export function unkeep(key: string): void {
  const entry = kept.get(key);
  if (!entry) return;
  kept.delete(key);
  entry.end();
  remark();
}

/** The person's draft is no longer theirs to go on with: it is let go, as with its screen before issue 670. */
export function forgetKept(): void {
  for (const key of [...kept.keys()]) unkeep(key);
}

/** Its screen is going: the draft stays while the day has other services to be on. */
export function keep(key: string, channelId: number, controller: Controller): void {
  unkeep(key);
  const name = dayOf(channelId).find((service) => service.channelId === channelId)?.text;
  if (name === undefined || !worthKeeping(controller)) return;
  const screen: LeaveScreen = {
    dirty: () => unsaved(controller),
    save: async () => {
      await controller.save();
      return !unsaved(controller);
    },
    discard: () => {
      controller.drop();
      return controller.written();
    },
    released: false,
    keeps: (href) => serviceOf(href) === channelId || switchesTo(channelId, href),
    kept: { channelId, name, count: () => draftCount(controller.getSnapshot().draft) },
  };
  let saving = controller.getSnapshot().saving;
  const stopHearing = controller.listen();
  const unregister = register(screen);
  const unsubscribe = controller.subscribe(() => {
    const now = controller.getSnapshot().saving;
    const settled = saving && !now;
    saving = now;
    remark();
    screenChanged();
    nothingLeft(screen);
    if (settled) settledListeners.forEach((listener) => listener());
  });
  kept.set(key, {
    channelId,
    controller,
    end: () => {
      unsubscribe();
      unregister();
      stopHearing();
    },
  });
  remark();
}

/** Runs `listener` when a Save of a kept draft has ended: what was read of that service before is old now. */
export function onKeptSettled(listener: () => void): () => void {
  settledListeners.add(listener);
  return () => void settledListeners.delete(listener);
}

function subscribe(listener: () => void) {
  markListeners.add(listener);
  return () => void markListeners.delete(listener);
}

/** The services of the day switched away from with unsaved changes. */
export function useKeptMarks(): ReadonlySet<number> {
  const ids = useSyncExternalStore(subscribe, () => marks, () => '');
  return new Set(ids ? ids.split(',').map(Number) : []);
}
