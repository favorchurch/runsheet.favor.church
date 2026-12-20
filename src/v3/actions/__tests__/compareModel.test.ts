import { alignOrder, alignServices, buildComparison, compactName, compactTime, timelineForm, type CompareCell, type CompareSlot, type OkCell } from '../compareModel';
import { diffBlocks, diffTokens, richTokens, textTokens, tokText } from '../richDiff';
import { diffServiceApi, diffSourcePlan, DIFF_SERVICES } from '../fixtures/compareDiff';
import { laterPlan, SERVICES, sourcePlan } from '../fixtures/data';
import type { ServicePlan } from '@/lib/v3/plan/types';

const svc = (channelId: number, time: string, campus = 'MNL', day = 'today') => ({ channelId, title: 'Sunday Service', time, day, campus });

describe('alignOrder (design E6)', () => {
  it('keeps the first order and puts an activity the first lacks after the one it follows', () => {
    expect(alignOrder([[{ key: 'a' }, { key: 'b' }, { key: 'c' }], [{ key: 'a' }, { key: 'b' }, { key: 'x' }, { key: 'c' }]])).toEqual(['a', 'b', 'x', 'c']);
  });
});

describe('word diff over rich text (issue 323 C2)', () => {
  it('marks only the changed key of a title, not the brackets', () => {
    const d = diffTokens(textTokens('Manger Throne (B)'), textTokens('Manger Throne (Bb)'));
    expect(d.changed).toBe(true);
    expect(d.ops.filter((o) => o.op !== 'same').map((o) => o.op + ':' + o.k.t)).toEqual(['del:B', 'ins:Bb']);
    const [block] = diffBlocks(d);
    expect(block.runs.map((r) => r.kind)).toEqual(['same', 'del', 'ins', 'same']);
    expect(block.runs[2].arrow).toBe(true);
  });

  it('keeps formatting, and a formatting-only change is not a difference', () => {
    const a = richTokens('Lower third: Ptr. Noel Aquino');
    const b = richTokens('<b>Lower third:</b> Ptr. Noel Aquino');
    expect(b[0].f).toEqual([{ tag: 'strong' }]);
    expect(diffTokens(a, b).changed).toBe(false);
  });

  it('reads list items as their own blocks, so a removed item is its own struck bullet', () => {
    const a = richTokens('<ul><li>Pray</li><li>Next steps: <strong>Grow Class</strong></li></ul>');
    const b = richTokens('<ul><li>Pray</li></ul>');
    const blocks = diffBlocks(diffTokens(a, b));
    expect(blocks).toHaveLength(2);
    expect(blocks[1].li).toBe('ul');
    expect(blocks[1].runs.map((r) => r.kind)).toEqual(['del']);
  });

  it('keeps a changed word in its own list item when the next item is removed (review M1)', () => {
    const blocks = diffBlocks(diffTokens(richTokens('<ul><li>one two</li><li>three</li></ul>'), richTokens('<ul><li>one 2</li></ul>')));
    expect(blocks).toHaveLength(2);
    expect(blocks[0].runs.map((r) => r.kind)).toEqual(['same', 'del', 'ins']);
    expect(blocks[0].runs[2].arrow).toBe(true);
    expect(blocks[1].runs.map((r) => r.kind)).toEqual(['del']);
  });

  it('keeps the other service order when an item is added in front (review M2)', () => {
    const order = (a: string, b: string) => diffBlocks(diffTokens(richTokens(a), richTokens(b))).map((blk) => blk.runs.map((r) => r.kind + ':' + tokText(r.toks)).join(' '));
    expect(order('<ul><li>x a b</li><li>c</li></ul>', '<ul><li>new</li><li>a b</li><li>c</li></ul>')).toEqual(['ins:new', 'del:x same:a b', 'same:c']);
    expect(order('<p>x a</p>', '<p>new</p><p>a</p>')).toEqual(['ins:new', 'del:x same:a']);
    expect(order('<ul><li>a</li><li>gone</li><li>b</li></ul>', '<ul><li>a</li><li>b</li></ul>')).toEqual(['same:a', 'del:gone', 'same:b']);
  });

  it('survives out-of-range entities and a bare less-than sign', () => {
    expect(tokText(richTokens('a &#99999999; b < c'))).toBe('a b < c');
  });

  it('decodes entities and drops unsafe colours', () => {
    const toks = richTokens('<span style="color: url(x)">Tom &amp; Jerry</span> <mark data-color="#ffe680">hi</mark>');
    expect(tokText(toks)).toBe('Tom & Jerry hi');
    expect(toks[0].f).toEqual([]);
    expect(toks[3].f).toEqual([{ tag: 'mark', color: '#ffe680' }]);
  });
});

describe('compact names (R2, AC24, AC25)', () => {
  it('drops :00 and the space before the meridian, and names another campus or day', () => {
    expect(compactTime('11:00 AM')).toBe('11AM');
    expect(compactTime('6:30 PM')).toBe('6:30PM');
    const ref = svc(1, '9:00 AM');
    expect(compactName(svc(2, '9:00 AM', 'BNE'), ref)).toBe('BNE 9AM');
    expect(compactName(svc(3, '9:00 AM', 'MNL', 'Sun 6 Dec'), ref)).toBe('9AM Sun 6 Dec');
  });
});

describe('pairing near-same activities (issue 323 C1)', () => {
  const plans = (ids: number[]) => ids.map((id) => ({ channelId: id, plan: id === 3301 ? diffSourcePlan() : null }));
  const load = async (id: number) => {
    const result = await diffServiceApi('').loadPlan(id);
    if (!result.success) throw new Error('fixture');
    return result.plan;
  };
  const ready = (service: ReturnType<typeof svc>, plan: ServicePlan): CompareSlot => ({ service, status: 'ready', plan });

  it('pairs Manger Throne (B) with (Bb), pairs Kids by place as likely, and tags moved, added and removed', async () => {
    void plans;
    const result = buildComparison([ready(svc(3301, '9:00 AM'), diffSourcePlan()), ready(svc(3302, '11:00 AM'), await load(3302))], 'all', () => '');
    const titles = result.rows.map((r) => r.title);
    expect(titles.filter((t) => t.startsWith('Manger Throne'))).toEqual(['Manger Throne (B)']);
    const manger = result.rows.find((r) => r.title === 'Manger Throne (B)')!;
    expect(manger.tags).toEqual(['Differs']);
    expect(manger.uncertain).toBe(false);
    const kids = result.rows.find((r) => r.title === 'Kids Christmas Item')!;
    expect(kids.tags).toEqual(['Likely the same']);
    expect(kids.uncertain).toBe(true);
    expect(result.rows.find((r) => r.title === 'Child Dedication')!.tags).toEqual(['Only in 11AM']);
    expect(result.rows.find((r) => r.title === 'Baptism Video')!.tags).toEqual(['Only in 9AM']);
    const ann = result.rows.find((r) => r.title === 'Announcements')!;
    expect(ann.tags).toEqual(['Moved']);
    expect((ann.cells[1] as OkCell).moved).toBe('Runs before Offering');
    expect(titles.indexOf('Announcements')).toBeGreaterThan(titles.indexOf('Offering'));
    // Sermon: a duration change and a formatting-only overlay change; only the duration and lighting count.
    const sermon = result.rows.find((r) => r.title === 'Sermon')!;
    expect(sermon.same.duration).toBe(false);
    expect(sermon.same['note:OVERLAYBROADCAST']).toBe(true);
    expect(sermon.same['note:LIGHTING']).toBe(false);
    expect(result.differCount).toBe(9);
    expect(result.rows).toHaveLength(22);
  });

  it('keeps two different activities apart: MC1 and MC2 never pair', () => {
    const rows = alignServices([
      { channelId: 1, activities: diffSourcePlan().activities.filter((a) => a.titleText !== 'MC2') },
      { channelId: 2, activities: diffSourcePlan().activities.filter((a) => a.titleText !== 'MC1') },
    ]);
    const mc = rows.filter((r) => [...r.entries.values()].some((e) => e.activity.titleText.startsWith('MC')));
    expect(mc).toHaveLength(2);
    expect(mc.every((r) => r.entries.size === 1)).toBe(true);
  });

  it('counts no difference when the services match', async () => {
    const same = await diffServiceApi('same').loadPlan(3302);
    if (!same.success) throw new Error('fixture');
    const result = buildComparison([ready(svc(3301, '9:00 AM'), diffSourcePlan()), ready(svc(3302, '11:00 AM'), same.plan)], 'all', () => '');
    expect(result.differCount).toBe(0);
    expect(DIFF_SERVICES).toHaveLength(6);
  });
});

describe('buildComparison', () => {
  const ready = (channelId: number, time: string, plan = sourcePlan()): CompareSlot => ({ service: svc(channelId, time), status: 'ready', plan });

  it('diffs values against the first service and tags the activity', () => {
    const result = buildComparison([ready(2291, '9:00 AM'), ready(2292, '11:00 AM', laterPlan(2292, SERVICES[1].name))], 'all', () => '');
    expect(result.differCount).toBe(3);
    const sermon = result.rows.find((row) => row.title === 'Sermon')!;
    expect(sermon.tags).toEqual(['Differs']);
    const [first, second] = sermon.cells as OkCell[];
    expect(first.differs.duration).toBe(false);
    expect(second.differs.duration).toBe(true);
  });

  it('says which service an activity is only in, or not in', () => {
    const plan = sourcePlan();
    const fewer = { ...plan, activities: plan.activities.slice(1) };
    const only = buildComparison([ready(2291, '9:00 AM'), ready(2292, '11:00 AM', fewer)], 'all', () => '');
    expect(only.rows[0].tags).toEqual(['Only in 9AM']);
    const three = buildComparison([ready(2291, '9:00 AM'), ready(2292, '11:00 AM'), ready(2293, '4:00 PM', fewer)], 'all', () => '');
    expect(three.rows[0].tags).toEqual(['Not in 4PM']);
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

describe('buildComparison with three other services (Rico: more than two services a day)', () => {
  const load = async (id: number) => {
    const result = await diffServiceApi('').loadPlan(id);
    if (!result.success) throw new Error('fixture');
    return result.plan;
  };
  const four = async () => {
    const slots: CompareSlot[] = [{ service: svc(3301, '9:00 AM'), status: 'ready', plan: diffSourcePlan() }];
    for (const [id, time] of [
      [3302, '11:00 AM'],
      [3303, '4:00 PM'],
      [3304, '6:30 PM'],
    ] as const) {
      slots.push({ service: svc(id, time), status: 'ready', plan: await load(id) });
    }
    return buildComparison(slots, 'all', () => '');
  };
  const differing = (cell: CompareCell) => (cell.status === 'ok' ? Object.keys(cell.differs).filter((key) => cell.differs[key]) : cell.status);

  it('lines up every activity across four services and counts each differing activity once', async () => {
    const result = await four();
    expect(result.ready.map((s) => s.channelId)).toEqual([3301, 3302, 3303, 3304]);
    expect(result.rows).toHaveLength(22);
    expect(result.rows.every((row) => row.cells.length === 4)).toBe(true);
    expect(result.differCount).toBe(10);
  });

  it('marks each column against this service, so only the service that changed a value is highlighted', async () => {
    const result = await four();
    const silent = result.rows.find((r) => r.title === 'Silent Night (A)')!;
    expect(silent.cells.map(differing)).toEqual([[], [], ['note:BAND'], []]);
    expect(silent.cells.map((cell) => (cell as OkCell).titleDiff?.changed ?? false)).toEqual([false, false, true, false]);
    const mc1 = result.rows.find((r) => r.title === 'MC1')!;
    expect(mc1.cells.map(differing)).toEqual([[], ['people'], [], []]);
    // 6:30PM is the same as 9AM throughout.
    expect(result.rows.every((row) => differing(row.cells[3]) === 'missing' || (differing(row.cells[3]) as string[]).length === 0)).toBe(true);
  });

  it('says Only in and Not in with several services, named as their toggles are', async () => {
    const result = await four();
    const tags = (title: string) => result.rows.find((r) => r.title === title)!.tags;
    expect(tags('Child Dedication')).toEqual(['Only in 11AM']);
    expect(tags('Baptism Video')).toEqual(['Not in 11AM']);
    const plan = diffSourcePlan();
    const without = (k: string) => ({ ...plan, activities: plan.activities.filter((a) => a.titleText !== k) });
    const two = buildComparison(
      [
        { service: svc(3301, '9:00 AM'), status: 'ready', plan },
        { service: svc(3302, '11:00 AM'), status: 'ready', plan: without('Team Debrief') },
        { service: svc(3303, '4:00 PM'), status: 'ready', plan: without('Team Debrief') },
        { service: svc(3304, '6:30 PM'), status: 'ready', plan },
      ],
      'all',
      () => '',
    );
    expect(two.rows.find((r) => r.title === 'Team Debrief')!.tags).toEqual(['Not in 11AM, 4PM']);
    expect(two.rows.find((r) => r.title === 'Team Debrief')!.cells.map((c) => c.status)).toEqual(['ok', 'missing', 'missing', 'ok']);
  });

  it('carries each service its own activity id, for links that open the activity there', async () => {
    const result = await four();
    const sermon = result.rows.find((r) => r.title === 'Sermon')!;
    const plans = await Promise.all([3302, 3303, 3304].map(load));
    const ids = [diffSourcePlan(), ...plans].map((p) => p.activities.find((a) => a.titleText === 'Sermon')!.id);
    expect(sermon.cells.map((cell) => (cell as OkCell).activityId)).toEqual(ids);
  });
});

describe('timelineForm (issue 323 responsive rules)', () => {
  it('stacks under 720', () => {
    expect(timelineForm(390)).toBe('stacked');
    expect(timelineForm(719)).toBe('stacked');
    expect(timelineForm(720)).toBe('columns');
  });
});
