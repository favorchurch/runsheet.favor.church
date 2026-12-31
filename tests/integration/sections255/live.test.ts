/** The live mark when songs run over, through every reader this task owns (runsheet 255). */
import { describe, expect, it } from '@jest/globals';
import { orderAnswer } from '@/mcp/order';
import { buildServicePlan } from '@/lib/v3/plan/planModel';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { RunsheetDetails } from '@/types/Runsheet';
import { earlierSummary, elapsedCount } from '@/v3/live-edit/timeline';
import { retime } from '@/v3/workspace/model';

type Seed = [title: string, minutes: number, section?: string];

/** A runsheet that starts at 10:00 on 16 August. */
function details(rows: Seed[]): RunsheetDetails {
  return {
    channelId: 20,
    name: 'MNL Sunday Service // August 16, 2026 // 11AM',
    contentChannelTypeId: 13,
    columns: [],
    items: rows.map(([title, minutes, section], index) => ({
      id: index + 1,
      title,
      order: index + 1,
      duration: minutes,
      attributeValues: { ACTIVITYTITLE: title, ...(section ? { SECTION: section } : {}) },
    })),
  };
}

const START = 600;
const OVERRUN: Seed[] = [['Fast Songs', 0, 'end:15'], ['First song', 8], ['Second song', 10], ['Welcome', 0, 'none'], ['MC1', 4]];
/** 10:16 Manila: the second song is planned to 10:18, and MC1 started at 10:15. */
const AT_16 = new Date('2026-08-16T02:16:00Z');

type Timed = PlanActivity & { liveEndMinutes?: number };
const plan = (rows: Seed[]) => buildServicePlan({ details: details(rows), canEdit: true, roster: null });

describe('songs that run over', () => {
  it('carry the time the mark leaves them on the plan', () => {
    const second = plan(OVERRUN).activities[2] as Timed;
    expect([second.plannedStartMinutes, second.plannedEndMinutes, second.liveEndMinutes]).toEqual([START + 8, START + 18, START + 15]);
  });

  it('are not "now" in the chat answer once the next activity has started', () => {
    const segments = orderAnswer(details(OVERRUN), undefined, AT_16, undefined).data.segments as Array<{ title: string; now?: boolean }>;
    expect(segments.filter((s) => s.now).map((s) => s.title)).toEqual(['MC1']);
  });

  it('are elapsed for the Earlier line once the next activity has started', () => {
    const { activities } = plan(OVERRUN);
    expect(elapsedCount(activities, 'd', { dateKey: 'd', minutes: START + 16 })).toBe(3);
    expect(earlierSummary(activities.slice(0, 3))).toBe('2 activities, 10:00 AM to 10:15 AM');
  });

  it('get their live end again on every re-walk, and lose it once the set end covers them', () => {
    const { activities } = plan(OVERRUN);
    expect((retime(activities, START)[2] as Timed).liveEndMinutes).toBe(START + 15);
    const longer = activities.map((a) => (a.id === 1 ? ({ ...a, section: { kind: 'end', minutes: 30 } } as unknown as PlanActivity) : a));
    expect(retime(longer, START)[2]).not.toHaveProperty('liveEndMinutes');
  });

  it('never start the Earlier line after it ends', () => {
    // The second section starts past its own set end, so its row is cut off before it begins.
    const { activities } = plan([['Long', 30], ['Songs', 0, 'end:20'], ['Late song', 5], ['Next', 0, 'none'], ['MC', 4]]);
    expect(earlierSummary(activities.slice(2, 3))).toBe('1 activity, 10:30 AM to 10:30 AM');
  });

  it('leave the last row of the runsheet at its last set end', () => {
    const [, song] = plan([['Songs', 0, 'end:30'], ['One song', 45]]).activities as Timed[];
    expect(song.liveEndMinutes).toBe(START + 30);
  });
});

describe('a selected heading in the chat answer', () => {
  it('is named as a section, has no position and is followed by the next activity', () => {
    const answer = orderAnswer(details(OVERRUN), 4, AT_16, undefined);
    expect(answer.text).toContain('Selected: section Welcome. Next: MC1 at 10:15 AM, 4 min.');
    expect(answer.data.selected).not.toHaveProperty('position');
    expect(answer.data.next).toMatchObject({ segmentId: 5, position: 3 });
  });
});
