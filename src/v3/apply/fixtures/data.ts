import type { ApplyFit, ApplyTarget, ReadApplyTargetInput } from '@/lib/v3/apply/types';
import type { ActivitySnapshot, PlanActivity } from '@/lib/v3/plan/types';
import { ACT } from '@/v3/workspace/fixtures/data';
import { retime } from '@/v3/workspace/model';
import type { ApplyClient, TargetPhase } from '../client';

/** Issue 308 renders: the made-up changes of the stamped design, and what the other services hold. */

export type SceneId =
  | 'timeline'
  | 'bulk-edit'
  | 'compare'
  | 'live'
  | 'one-change'
  | 'other-day'
  | 'all-ticked'
  | 'unticked'
  | 'nothing-ticked'
  | 'long'
  | 'phases'
  | 'none-fit'
  | 'loading'
  | 'error'
  | 'applying'
  | 'applied'
  | 'failed'
  | 'dismissed'
  | 'offline'
  | 'viewer';

export type SceneChange =
  | { itemId: number; field: string; from: string; to: string }
  | { itemId: number; delete: { title: string } };

const FOUR: SceneChange[] = [
  { itemId: ACT.fastSongs, field: 'LIGHTING', from: 'High energy looks, haze on', to: 'Slow build, haze on' },
  { itemId: ACT.mc2, field: 'ACTIVITYTITLE', from: 'MC2', to: 'MC2 and Offering' },
  { itemId: ACT.justAMinute, delete: { title: 'Just A Minute' } },
  { itemId: ACT.sermon, field: 'DURATION', from: '45', to: '50' },
];

const HUDDLE = 'Vision, prayer and reminders. Everyone in the main auditorium';

const LONG: SceneChange[] = [
  { itemId: 2, field: 'DESCRIPTION', from: `${HUDDLE}.`, to: `${HUDDLE}, phones away. Paolo closes with the run order and the Christmas Eve call times.` },
  { itemId: ACT.preRoll, field: 'LIGHTING', from: 'House to 30% at 1:00', to: 'House to 20% at 1:00' },
  FOUR[0],
  { itemId: ACT.mc1, field: 'PLATFORM', from: 'Liza Ramos', to: 'Bea Villanueva' },
  { itemId: ACT.mc1, field: 'OVERLAYBROADCAST', from: 'Name super: Liza Ramos', to: 'Name super: Bea Villanueva' },
  FOUR[1],
  { itemId: ACT.mc2, field: 'LED WALL', from: 'Giving slide, then Next Steps slide', to: '' },
  FOUR[2],
  FOUR[3],
  { itemId: ACT.ministry, field: 'ACTIVITYTITLE', from: 'Ministry Time and Salvation Altar Call', to: 'Ministry Time' },
  { itemId: ACT.wrapUp, field: 'AUDIO', from: '', to: 'Handheld 1' },
];

export function sceneChanges(scene: SceneId): SceneChange[] {
  if (scene === 'one-change') return [FOUR[0]];
  if (scene === 'long') return LONG;
  if (scene === 'none-fit') return [FOUR[2]];
  return FOUR;
}

/** The snapshot a fixture delete hands back. */
export function snapshotOf(title: string): ActivitySnapshot {
  return { title, durationMinutes: 1, songItemId: null, attributeValues: {}, afterItemId: null, position: 0 };
}

/** The activities as they read after the scene's saves. */
export function afterSaves(rows: PlanActivity[], changes: readonly SceneChange[], start: number): PlanActivity[] {
  const next = changes.reduce((list, change) => {
    if ('delete' in change) return list.filter((activity) => activity.id !== change.itemId);
    return list.map((activity) => {
      if (activity.id !== change.itemId) return activity;
      const { field, to } = change;
      if (field === 'ACTIVITYTITLE') return { ...activity, title: to, titleText: to };
      if (field === 'DURATION') return { ...activity, durationMinutes: Number(to) };
      if (field === 'DESCRIPTION') return { ...activity, detail: to };
      if (field === 'PLATFORM') return { ...activity, people: activity.people.map((cell) => (cell.key === field ? { ...cell, names: [to] } : cell)) };
      return { ...activity, teamNotes: activity.teamNotes.map((note) => (note.key === field ? { ...note, value: to } : note)) };
    });
  }, rows);
  return retime(next, start);
}

const service = (channelId: number, time: string): ApplyTarget => ({ channelId, name: `MNL Sunday Service // December 13, 2026 // ${time}`, time });
const AT_9 = service(2291, '9AM');
const AT_11 = service(2292, '11AM');
const AT_4 = service(2293, '4PM');

export function sceneTargets(scene: SceneId): ApplyTarget[] {
  if (scene === 'one-change') return [AT_4];
  if (scene === 'phases') return [AT_9, AT_11];
  return [AT_11, AT_4];
}

type Held = { fit: 'missing' | 'same' } | { fit: 'replace'; current: string };

/** Where a service differs, by `itemId:field` then service. Everything else is ready to take the change. */
const HELD: Record<string, Record<number, Held>> = {
  [`${ACT.fastSongs}:LIGHTING`]: { [AT_4.channelId]: { fit: 'replace', current: 'Blue wash, no haze' } },
  [`${ACT.justAMinute}:`]: { [AT_4.channelId]: { fit: 'missing' } },
  [`${ACT.mc1}:PLATFORM`]: { [AT_11.channelId]: { fit: 'replace', current: 'Migs Fernandez' } },
  [`${ACT.preRoll}:LIGHTING`]: { [AT_11.channelId]: { fit: 'same' }, [AT_4.channelId]: { fit: 'same' } },
};

export function fixtureFits(scene: SceneId, { targetChannelId, changes }: ReadApplyTargetInput): ApplyFit[] {
  return changes.map((change) => {
    const none = scene === 'none-fit';
    const held = none ? { fit: 'missing' as const } : scene === 'phases' ? undefined : HELD[change.id]?.[targetChannelId];
    if (held?.fit === 'missing') return { id: change.id, fit: 'missing' };
    const seen = change.kind === 'field' ? change.before : change.title;
    const at = { id: change.id, targetItemId: change.itemId, seen };
    if (held?.fit === 'replace') return { ...at, fit: 'replace', current: held.current };
    return { ...at, fit: held?.fit === 'same' ? 'same' : 'ready' };
  });
}

const PHASES: Record<number, TargetPhase> = { [AT_9.channelId]: 'Ended', [AT_11.channelId]: 'Live' };

const never = () => new Promise<never>(() => undefined);

/** The server as the scene needs it: it answers, never answers, or refuses. Nothing leaves the browser. */
export function fixtureClient(scene: SceneId): ApplyClient {
  return {
    list: async () => ({ success: true, targets: sceneTargets(scene) }),
    read: async (input) => {
      if (scene === 'loading') return never();
      if (scene === 'error') return { success: false, error: 'Failed to read.' };
      return { success: true, fits: fixtureFits(scene, input) };
    },
    apply: async ({ targetChannelId, selected }) => {
      if (scene === 'applying') return never();
      return {
        success: true,
        outcomes: selected.map(({ id }) =>
          scene === 'failed' && targetChannelId === AT_4.channelId && id === `${ACT.fastSongs}:LIGHTING`
            ? { id, status: 'left', reason: 'Paolo Reyes is editing this in 4PM. Not applied.' }
            : { id, status: 'saved' },
        ),
      };
    },
    phase: async (target) => (scene === 'phases' ? PHASES[target.channelId] ?? null : null),
  };
}
