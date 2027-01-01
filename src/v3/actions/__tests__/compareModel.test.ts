import { alignOrder, alignServices, buildComparison, compactName, compactTime, timelineForm, type CompareCell, type CompareSlot, type OkCell } from '../compareModel';
import { diffBlocks, diffTokens, richTokens, textTokens, tokText } from '../richDiff';
import { diffServiceApi, diffSourcePlan, DIFF_SERVICES } from '../fixtures/compareDiff';
import { laterPlan, SERVICES, sourcePlan } from '../fixtures/data';
import type { SectionTiming } from '@/lib/v3/plan/sections';
import type { PlanActivity, ServicePlan } from '@/lib/v3/plan/types';

const svc = (channelId: number, time: string, campus = 'MNL', day = 'today') => ({ channelId, title: 'Sunday Service', time, day, campus });
// Read when a test runs, so this file still loads where that fixture module does not exist.
const sectionsComparePlan = (channelId: number): ServicePlan =>
  jest.requireActual<typeof import('@/v3/sections/compare/data')>('@/v3/sections/compare/data').sectionsComparePlan(channelId);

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

  it('compares stored and typed keys once without a title difference', () => {
    const plan = sourcePlan();
    const row = { ...plan.activities[0], section: undefined, title: 'Made-up song', titleText: 'Made-up song', songKeys: 'Bb-B' };
    const other = { ...row, title: 'Made-up song (Bb-B)', titleText: 'Made-up song (Bb-B)', songKeys: '' };
    const compare = (second: PlanActivity) => buildComparison([ready(svc(1, '9AM'), { ...plan, activities: [row] }), ready(svc(2, '11AM'), { ...plan, activities: [second] })], 'all', () => '');
    const same = compare(other).rows[0];
    expect(same.titleDiffers).toBe(false);
    expect(same.same.song).toBe(true);
    expect(same.present.map((cell) => cell.values.song)).toEqual(['Bb-B', 'Bb-B']);
    const changed = compare({ ...other, songKeys: 'E' }).rows[0];
    expect(changed.titleDiffers).toBe(false);
    expect(changed.same.song).toBe(false);
    expect(changed.present[1].values.song).toBe('E');
  });

  it('keeps ordinary activity titles intact when neither row is a song', () => {
    const plan = sourcePlan();
    const a = { ...plan.activities[0], section: undefined, title: 'Prayer (A)', titleText: 'Prayer (A)', songKeys: '', songItemId: null };
    const b = { ...a, title: 'Prayer', titleText: 'Prayer' };
    const row = buildComparison([ready(svc(1, '9AM'), { ...plan, activities: [a] }), ready(svc(2, '11AM'), { ...plan, activities: [b] })], 'all', () => '').rows[0];
    expect(row.titleDiffers).toBe(true);
    expect(row.present.map((cell) => cell.title)).toEqual(['Prayer (A)', 'Prayer']);
    expect(row.present.map((cell) => cell.values.song)).toEqual(['', '']);
  });

  it('reads a typed key when its paired row links a song', () => {
    const plan = sourcePlan();
    const unlinked = { ...plan.activities[0], section: undefined, title: 'Made-up song (E)', titleText: 'Made-up song (E)', songKeys: '', songItemId: null };
    const linked = { ...unlinked, title: 'Made-up song', titleText: 'Made-up song', songKeys: 'E', songItemId: 10 };
    const row = buildComparison([ready(svc(1, '9AM'), { ...plan, activities: [unlinked] }), ready(svc(2, '11AM'), { ...plan, activities: [linked] })], 'all', () => '').rows[0];
    expect(row.titleDiffers).toBe(false);
    expect(row.same.song).toBe(true);
    expect(row.present.map((cell) => cell.values.song)).toEqual(['E', 'E']);
    const three = buildComparison([ready(svc(1, '9AM'), { ...plan, activities: [unlinked] }), ready(svc(2, '11AM'), { ...plan, activities: [linked] }), ready(svc(3, '4PM'), { ...plan, activities: [unlinked] })], 'all', () => '').rows[0];
    expect(three.present.map((cell) => cell.title)).toEqual(['Made-up song', 'Made-up song', 'Made-up song']);
    expect(three.present.map((cell) => cell.values.song)).toEqual(['E', 'E', 'E']);
    expect(three.present[2].titleDiff?.changed).toBe(false);
    expect(three.present[2].differs.song).toBe(false);
    expect(three.same.song).toBe(true);
    expect(three.titleDiffers).toBe(false);
    expect(three.differs).toBe(false);
  });

  it('pairs a song by its name without the key only when that name is one of a kind in each service', () => {
    const plan = sourcePlan();
    const make = (id: number, titleText: string, songItemId: number | null = null) => ({ ...plan.activities[0], id, section: undefined, title: titleText, titleText, songKeys: '', songItemId });
    const rowsOf = (first: PlanActivity[], second: PlanActivity[]) =>
      buildComparison([ready(svc(1, '9AM'), { ...plan, activities: first }), ready(svc(2, '11AM'), { ...plan, activities: second })], 'all', (id) => `S${id}`).rows.map((row) => row.present.map((cell) => cell.values.song));
    // Moved past the message, so only the name without the key can pair it.
    const moved = rowsOf([make(1, 'Worship (G)', 7), make(2, 'Message')], [make(3, 'Message'), make(4, 'Worship', 7)]);
    expect(moved).toContainEqual(['S7 (G)', 'S7']);
    const twice = rowsOf([make(1, 'Worship (G)', 7), make(2, 'Message'), make(5, 'Worship (A)', 8)], [make(3, 'Message'), make(4, 'Worship', 8)]);
    expect(twice).toEqual(expect.arrayContaining([['S7 (G)'], ['S8 (A)', 'S8']]));
    const bothKeyed = rowsOf([make(1, 'Worship (G)', 7), make(2, 'Message')], [make(3, 'Message'), make(4, 'Worship (D)', 8)]);
    expect(bothKeyed).toEqual(expect.arrayContaining([['S7 (G)'], ['S8 (D)']]));
  });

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

describe('section headings in compare (issue 255)', () => {
  const made = (id: number, title: string, extra: Partial<PlanActivity> = {}): PlanActivity => ({
    ...sourcePlan().activities[0],
    id,
    title,
    titleText: title,
    durationMinutes: 5,
    detail: '',
    songItemId: null,
    people: [],
    teamNotes: [],
    ...extra,
  });
  const head = (id: number, title: string, section: SectionTiming = { kind: 'none' }) => made(id, title, { section, durationMinutes: 0 });
  const slot = (channelId: number, activities: PlanActivity[], serviceStartMinutes = 8 * 60): CompareSlot => ({
    service: svc(channelId, channelId + 'AM'),
    status: 'ready',
    plan: { ...sourcePlan(), serviceStartMinutes, activities },
  });
  const compare = (first: PlanActivity[], second: PlanActivity[], viewId: 'all' | 'platform' = 'all') => buildComparison([slot(1, first), slot(2, second)], viewId, () => '');
  /** Each row as "title" or "# title" for a heading, with the services that have it. */
  const shape = (result: ReturnType<typeof compare>) => result.rows.map((row) => (row.heading ? '# ' : '') + row.title + ' ' + row.present.map((cell) => cell.service.channelId).join(''));
  const byTitle = (result: ReturnType<typeof compare>, title: string) => result.rows.find((row) => row.title === title)!;
  const fixtures = () =>
    buildComparison(
      [
        { service: svc(2291, '9:00 AM'), status: 'ready', plan: sectionsComparePlan(2291) },
        { service: svc(2292, '11:00 AM'), status: 'ready', plan: sectionsComparePlan(2292) },
      ],
      'all',
      () => '',
    );

  it('does not count a heading, even one whose set time differs', () => {
    const result = fixtures();
    expect(result.rows.filter((row) => row.heading).map((row) => row.title)).toEqual(['Pre-service', 'Fast Songs', 'Welcome', 'Slow Songs', 'Message']);
    expect(result.rows.filter((row) => !row.heading)).toHaveLength(15);
    expect(byTitle(result, 'Slow Songs').differs).toBe(true);
    expect(result.differCount).toBe(3);
  });

  it('compares "Ends at" as minutes after each runsheet\'s own start, and marks a set time that differs', () => {
    const result = fixtures();
    const fast = byTitle(result, 'Fast Songs');
    // The 11AM service starts two hours later: other clock times, the same set time.
    expect(fast.present.map((cell) => cell.values.setTime)).toEqual(['Ends 9:15 AM', 'Ends 11:15 AM']);
    expect(fast.present.map((cell) => cell.differs.setTime)).toEqual([false, false]);
    expect([fast.same.setTime, fast.tags]).toEqual([true, []]);
    const slow = byTitle(result, 'Slow Songs');
    expect(slow.present.map((cell) => cell.values.setTime)).toEqual(['20 min', '25 min']);
    expect(slow.present.map((cell) => cell.differs.setTime)).toEqual([false, true]);
    expect([slow.same.setTime, slow.tags]).toEqual([false, ['Differs']]);
    expect(slow.fields.map((field) => field.key)).not.toContain('duration');
  });

  it('marks the same clock time reached by a different offset, and a set time only one service has', () => {
    const result = buildComparison(
      [slot(1, [head(1, 'Fast Songs', { kind: 'end', minutes: 75 }), head(2, 'Message')], 8 * 60), slot(2, [head(1, 'Fast Songs', { kind: 'end', minutes: 15 }), head(2, 'Message', { kind: 'length', minutes: 30 })], 9 * 60)],
      'all',
      () => '',
    );
    const fast = byTitle(result, 'Fast Songs');
    expect(fast.present.map((cell) => cell.values.setTime)).toEqual(['Ends 9:15 AM', 'Ends 9:15 AM']);
    expect(fast.present.map((cell) => cell.differs.setTime)).toEqual([false, true]);
    const message = byTitle(result, 'Message');
    expect(message.present.map((cell) => cell.values.setTime)).toEqual(['', '30 min']);
    expect(message.tags).toEqual(['Differs']);
    expect(result.differCount).toBe(0);
  });

  it('never pairs a section with an activity of the same or a nearly same title', () => {
    const result = compare([made(1, 'Welcome'), head(2, 'Fast Songs'), made(3, 'The Joy'), head(4, 'Slow Songs')], [made(1, 'Welcome'), made(2, 'Fast Songs'), made(3, 'The Joy'), made(4, 'Slow Songs Set')]);
    expect(shape(result)).toEqual(['Welcome 12', 'Fast Songs 2', '# Fast Songs 1', 'The Joy 12', 'Slow Songs Set 2', '# Slow Songs 1']);
    expect(result.rows.filter((row) => row.heading).map((row) => row.tags)).toEqual([['Only in 1AM'], ['Only in 1AM']]);
  });

  it('never pairs a later service\'s section with an activity of a nearly same title', () => {
    const result = compare([made(1, 'Welcome'), made(2, 'Slow Songs')], [made(1, 'Welcome'), head(3, 'Slow Songs Set')]);
    expect(shape(result)).toEqual(['Welcome 12', '# Slow Songs Set 2', 'Slow Songs 1']);
    expect([result.rows[1].tags, result.rows[2].tags]).toEqual([['Only in 2AM'], ['Only in 1AM']]);
  });

  it('pairs a section with a section of a nearly same title', () => {
    const result = compare([head(1, 'Slow Songs'), made(2, 'The Joy')], [head(1, 'Slow Songs Set'), made(2, 'The Joy')]);
    expect(shape(result)).toEqual(['# Slow Songs 12', 'The Joy 12']);
    expect([result.rows[0].titleDiffers, result.rows[0].tags]).toEqual([true, ['Differs']]);
  });

  it('keeps a repeated title apart by kind, so the second "Message" activity still pairs', () => {
    const result = compare([head(1, 'Message'), made(2, 'Message'), made(3, 'Message')], [made(2, 'Message'), made(3, 'Message')]);
    expect(shape(result)).toEqual(['# Message 1', 'Message 12', 'Message 12']);
    expect(result.differCount).toBe(0);
  });

  it('judges "Moved" by the activities alone: a heading placed elsewhere is the one that moved', () => {
    const [a, b, c] = [made(1, 'Alpha'), made(2, 'Bravo'), made(3, 'Charlie')];
    const result = compare([head(9, 'Part one'), a, b, c], [a, head(9, 'Part one'), b, c]);
    expect(result.rows.filter((row) => !row.heading).map((row) => row.tags)).toEqual([[], [], []]);
    expect(result.differCount).toBe(0);
    const part = byTitle(result, 'Part one');
    expect(part.tags).toEqual(['Moved']);
    expect(part.present[1].moved).toBe('Runs before Bravo');
  });

  it('marks a heading that a similarly titled activity has moved across', () => {
    const [welcome, offering] = [made(1, 'Welcome Video'), made(4, 'Offering')];
    const result = compare([welcome, head(2, 'Worship'), made(3, 'Manger Throne (B)'), offering], [welcome, made(3, 'Manger Throne (Bb)'), head(2, 'Worship'), offering]);
    const worship = byTitle(result, 'Worship');
    expect([worship.tags, worship.present[1].moved]).toEqual([['Moved'], 'Runs before Offering']);
    expect(byTitle(result, 'Manger Throne (B)').tags).toEqual(['Differs']);
  });

  it('marks headings out of order in runsheets that hold no activities', () => {
    const result = compare([head(1, 'Pre-service'), head(2, 'Message')], [head(2, 'Message'), head(1, 'Pre-service')]);
    const moved = result.rows.filter((row) => row.tags.includes('Moved'));
    expect(moved.map((row) => [row.title, row.present[1].moved])).toEqual([['Message', 'Runs before Pre-service']]);
    expect(result.differCount).toBe(0);
  });

  it('names an activity, not a heading, in a moved note', () => {
    const [a, b, c] = [made(1, 'Alpha'), made(2, 'Bravo'), made(3, 'Charlie')];
    const first = compare([a, b, c], [c, head(9, 'Part two'), a, b]);
    expect(byTitle(first, 'Charlie').present[1].moved).toBe('Runs before Alpha');
    const last = compare([a, b, c], [b, c, a, head(9, 'Part two')]);
    expect(byTitle(last, 'Alpha').present[1].moved).toBe('Runs after Charlie');
    const under = compare([a, b, c], [b, c, head(9, 'Part two'), a]);
    expect(byTitle(under, 'Alpha').present[1].moved).toBe('Runs after Charlie');
  });

  it('keeps a heading\'s people in a team view, without a duration', () => {
    const led = head(1, 'Fast Songs');
    const result = compare([{ ...led, people: [{ key: 'PLATFORM', label: 'Platform', names: ['Ana Lopez'] }] }], [{ ...led, people: [{ key: 'PLATFORM', label: 'Platform', names: ['Carlo Mendoza'] }] }], 'platform');
    expect(result.rows[0].fields.map((field) => field.key)).toEqual(['people']);
    expect(result.rows[0].tags).toEqual(['Differs']);
  });

  it('leaves a comparison with no sections with the model it had', () => {
    const result = buildComparison([slot(1, sourcePlan().activities), slot(2, laterPlan(2292, SERVICES[1].name).activities)], 'all', () => '');
    for (const row of result.rows) {
      expect(row).not.toHaveProperty('heading');
      expect(row.same).not.toHaveProperty('setTime');
      expect(row.fields[0].key).toBe('duration');
      for (const cell of row.present) expect(cell.values).not.toHaveProperty('setTime');
    }
  });
});
