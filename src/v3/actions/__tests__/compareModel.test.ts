import { alignOrder, buildComparison, timelineForm, type CompareSlot } from '../compareModel';
import { laterPlan, SERVICES, sourcePlan } from '../fixtures/data';

const svc = (channelId: number, time: string) => ({ channelId, title: 'Sunday Service', time, day: 'today' });

describe('alignOrder (design E6)', () => {
  it('keeps the first order and puts an activity the first lacks after the one it follows', () => {
    expect(alignOrder([[{ key: 'a' }, { key: 'b' }, { key: 'c' }], [{ key: 'a' }, { key: 'b' }, { key: 'x' }, { key: 'c' }]])).toEqual(['a', 'b', 'x', 'c']);
    expect(alignOrder([[{ key: 'a' }, { key: 'c' }], [{ key: 'z' }, { key: 'a' }]])).toEqual(['z', 'a', 'c']);
  });
});

describe('buildComparison', () => {
  const ready = (channelId: number, time: string, plan = sourcePlan()): CompareSlot => ({ service: svc(channelId, time), status: 'ready', plan });

  it('marks values that differ from the first service and tags the activity', () => {
    const result = buildComparison([ready(2291, '9:00 AM'), ready(2292, '11:00 AM', laterPlan(2292, SERVICES[1].name))], 'all', () => '');
    expect(result.differCount).toBe(3);
    const sermon = result.rows.find((row) => row.title === 'Sermon')!;
    expect(sermon.tag).toBe('Differs');
    const [first, second] = sermon.cells;
    expect(first.status === 'ok' && first.differs.duration).toBe(false);
    expect(second.status === 'ok' && second.differs.duration).toBe(true);
  });

  it('says which service an activity is only in, or not in', () => {
    const plan = sourcePlan();
    const fewer = { ...plan, activities: plan.activities.slice(1) };
    const only = buildComparison([ready(2291, '9:00 AM'), ready(2292, '11:00 AM', fewer)], 'all', () => '');
    expect(only.rows[0].tag).toBe('Only in 9:00 AM today');
    const three = buildComparison([ready(2291, '9:00 AM'), ready(2292, '11:00 AM'), ready(2293, '4:00 PM', fewer)], 'all', () => '');
    expect(three.rows[0].tag).toBe('Not in 4:00 PM today');
  });

  it('leaves a loading or failed service out of the marks', () => {
    const result = buildComparison([ready(2291, '9:00 AM'), { service: svc(2292, '11:00 AM'), status: 'failed' }], 'all', () => '');
    expect(result.differCount).toBe(0);
    expect(result.rows[0].cells[1].status).toBe('failed');
  });

  it('compares only duration and the team note in a team view', () => {
    const result = buildComparison([ready(2291, '9:00 AM'), ready(2292, '11:00 AM', laterPlan(2292, SERVICES[1].name))], 'lighting', () => '');
    expect(result.rows[0].fields.map((field) => field.key)).toEqual(['duration', 'team']);
    expect(result.differCount).toBe(1);
  });
});

describe('timelineForm (design E10)', () => {
  it('stacks under 600 or below 240 per service', () => {
    expect(timelineForm(390, 2)).toBe('stacked');
    expect(timelineForm(600, 2)).toBe('columns');
    expect(timelineForm(720, 3)).toBe('columns');
    expect(timelineForm(900, 4)).toBe('stacked');
    expect(timelineForm(960, 4)).toBe('columns');
  });
});
