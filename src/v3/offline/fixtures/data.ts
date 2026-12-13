import type { ApplyOfflineBatchResult, OfflineOp, ServicePlan } from '@/lib/v3/plan/types';
import { ACT, fixtureActions } from '@/v3/workspace/fixtures/data';
import type { OfflineServer } from '../OfflineWorkspace';
import { toCachedServicePlan } from '../store';
import type { OfflineDraft, OfflineReview } from '../types';

/** Fixture data for the offline and reconciliation renders (M24 to M28). All names are fictional. */

export const FIXTURE_IDENTITY = { personId: 4021, campus: 'MNL' };

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
// 9:50, 9:52 and 9:54 AM in Manila.
const AT = (minute: number) => `2026-12-13T01:${String(minute).padStart(2, '0')}:00.000Z`;

export type FixtureServerMode = 'ok' | 'access' | 'offline';

/** In-memory server: every write succeeds, or the gate refuses them all, or the network is gone. */
export function fixtureServer(plan: ServicePlan, mode: FixtureServerMode = 'ok'): OfflineServer {
  const applyBatch = (ops: OfflineOp[]): Promise<ApplyOfflineBatchResult> => {
    if (mode === 'offline') return Promise.reject(new Error('Network unavailable'));
    if (mode === 'access') {
      const refused = {
        status: 'failed' as const,
        reason: 'unauthorized' as const,
        error: 'You do not have permission to edit this runsheet.',
      };
      return Promise.resolve({
        success: false,
        error: refused.error,
        results: ops.map((op) => ({ opId: op.opId, result: refused })),
      });
    }
    return Promise.resolve({
      success: true,
      results: ops.map((op) => ({
        opId: op.opId,
        result: { status: 'saved' as const, itemId: 1, history: HISTORY },
      })),
    });
  };
  return {
    saveField: (request) =>
      Promise.resolve({
        status: 'saved',
        itemId: request.itemId,
        field: request.field,
        value: request.value,
        history: HISTORY,
      }),
    actions: fixtureActions(plan),
    applyBatch,
    restore: () => Promise.resolve({ status: 'saved', itemId: 2001, history: HISTORY }),
    loadPlan: () => Promise.resolve(plan),
  };
}

function draft(plan: ServicePlan, patch: Partial<OfflineDraft>): OfflineDraft {
  return {
    version: 1,
    personId: FIXTURE_IDENTITY.personId,
    campus: FIXTURE_IDENTITY.campus,
    channelId: plan.channelId,
    base: toCachedServicePlan(plan),
    fields: [],
    moves: [],
    status: 'local',
    updatedAt: '2026-12-13T01:56:00.000Z',
    ...patch,
  };
}

/** M24: three activities changed offline, waiting on this device. */
export function offlineDraft(plan: ServicePlan): OfflineDraft {
  return draft(plan, {
    fields: [
      {
        opId: 'fx-mc2',
        key: `${ACT.mc2}|DESCRIPTION`,
        itemId: ACT.mc2,
        field: 'DESCRIPTION',
        base: '',
        value:
          '<p>Pray out of worship</p><ul><li>Tithes and offerings</li><li>New people welcome</li><li><strong>Next steps:</strong> Grow Class starts 10 January</li></ul>',
      },
      {
        opId: 'fx-jam',
        key: `${ACT.justAMinute}|AUDIO`,
        itemId: ACT.justAMinute,
        field: 'AUDIO',
        base: 'Video playback',
        value: 'Video playback, duck walk-in music',
      },
      {
        opId: 'fx-sermon',
        key: `${ACT.sermon}|LIGHTING`,
        itemId: ACT.sermon,
        field: 'LIGHTING',
        base: 'Preach look',
        value: 'Preach look, haze off',
      },
    ],
  });
}

/** M25 to M27: three synced, four by others added, three need a decision. */
export function reviewState(decisions: OfflineReview['decisions'] = {}): OfflineReview {
  return {
    synced: 3,
    others: 4,
    othersBy: ['Paolo Reyes', 'Hannah Lim'],
    decisions,
    applied: [],
    cards: [
      {
        id: 'c1',
        kind: 'field',
        itemId: ACT.sermon,
        title: 'Sermon',
        field: 'LIGHTING',
        fieldLabel: 'Lighting',
        mine: 'Preach look, haze off',
        theirs: 'Preach look, side light at 60%',
        by: { name: 'Paolo Reyes', at: AT(52) },
      },
      {
        id: 'c2',
        kind: 'deleted',
        itemId: ACT.justAMinute,
        title: 'Just A Minute',
        changes: [
          {
            field: 'AUDIO',
            label: 'Audio',
            value: 'Video playback, duck walk-in music',
          },
        ],
        durationMinutes: 1,
        restore: {
          title: 'Just A Minute',
          durationMinutes: 1,
          songItemId: null,
          attributeValues: { AUDIO: 'Video playback' },
          position: 9,
          afterIds: [ACT.mc2, ACT.slowSongs],
        },
        by: { name: 'Paolo Reyes', at: AT(54) },
      },
      {
        id: 'c3',
        kind: 'moved',
        itemId: ACT.mc2,
        title: 'MC2',
        afterIds: [ACT.justAMinute, ACT.slowSongs],
        mineOrder: ['Slow Songs', 'Just A Minute', 'MC2', 'Sermon'],
        theirsOrder: ['MC1', 'MC2', 'Slow Songs', 'Just A Minute'],
        by: { name: 'Hannah Lim', at: AT(50) },
      },
    ],
  };
}

export function reviewDraft(plan: ServicePlan, decisions: OfflineReview['decisions'] = {}): OfflineDraft {
  return draft(plan, { status: 'review', review: reviewState(decisions) });
}

/** M27: applying the decisions failed; every choice is kept. */
export function failedDraft(plan: ServicePlan): OfflineDraft {
  return draft(plan, {
    status: 'failed',
    failedStage: 'apply',
    review: reviewState({ c1: 'mine', c2: 'mine', c3: 'theirs' }),
  });
}

/** M28: edit access changed while offline; the three changes were not sent. */
export function accessDraft(plan: ServicePlan): OfflineDraft {
  return { ...offlineDraft(plan), status: 'access' };
}
