import { ACT } from '@/v3/workspace/fixtures/data';
import { comparePlans } from '../compare';
import { duplicateName, isoDateOf, longDate, timeInputOf, timeLabel } from '../duplicate';
import { base64ToBytes, safeFilename } from '../download';
import { copyTargets, compareTargets, formatServiceTime, serviceLabel, serviceParts } from '../services';
import { displayShareUrl, serviceShareUrl } from '../shareLink';
import { wordDiff } from '../wordDiff';
import { FIXTURE_NOW, SERVICES, laterPlan, sourcePlan } from '../fixtures/data';

describe('share link', () => {
  it('is the short channel link the design shows', () => {
    expect(serviceShareUrl(2291, 'https://runsheet.favor.church')).toBe('https://runsheet.favor.church/2291');
    expect(serviceShareUrl(2291, 'https://runsheet.favor.church/')).toBe('https://runsheet.favor.church/2291');
    expect(displayShareUrl('https://runsheet.favor.church/2291')).toBe('runsheet.favor.church/2291');
  });

  it.each([0, -3, 1.5, NaN])('rejects channel id %s', (id) => {
    expect(() => serviceShareUrl(id, 'https://x.example')).toThrow(RangeError);
  });
});

describe('wordDiff', () => {
  const text = (parts: ReturnType<typeof wordDiff>, kind: string) => parts.filter((p) => p.kind === kind).map((p) => p.text).join('|');

  it('marks only the added words', () => {
    const parts = wordDiff('Pray out of worship', 'Pray out of worship Next steps: Grow Class');
    expect(text(parts, 'del')).toBe('');
    expect(text(parts, 'ins')).toBe(' Next steps: Grow Class');
  });

  it('puts removed words before added words and joins back to both texts', () => {
    const parts = wordDiff('call Migs at nine', 'call Liza at ten');
    expect(parts.map((p) => p.kind)).toEqual(['same', 'del', 'ins', 'same', 'del', 'ins']);
    expect(parts.filter((p) => p.kind !== 'ins').map((p) => p.text).join('')).toBe('call Migs at nine');
    expect(parts.filter((p) => p.kind !== 'del').map((p) => p.text).join('')).toBe('call Liza at ten');
  });

  it('is empty for two empty texts and all-insert from nothing', () => {
    expect(wordDiff('', '')).toEqual([]);
    expect(wordDiff('', 'new')).toEqual([{ kind: 'ins', text: 'new' }]);
  });
});

describe('comparePlans (D11)', () => {
  const here = sourcePlan();
  const there = laterPlan(2292, SERVICES[1].name);

  it('finds the three differences of the design and counts the rest as the same', () => {
    const result = comparePlans(here, there);
    expect(result.differenceCount).toBe(3);
    expect(result.sameCount).toBe(here.activities.length - 3);
    expect(result.differences.map((d) => [d.title, d.fields.map((f) => f.label)])).toEqual([
      ['MC1', ['People']],
      ['MC2', ['Detail']],
      ['Sermon', ['Duration']],
    ]);
  });

  it('reads from the other service (red) to this plan (green)', () => {
    const result = comparePlans(here, there);
    const duration = result.differences.find((d) => d.title === 'Sermon')!.fields[0];
    expect(duration.parts).toEqual([
      { kind: 'del', text: '42 min' },
      { kind: 'ins', text: '45 min' },
    ]);
    const people = result.differences.find((d) => d.title === 'MC1')!.fields[0];
    expect(people.parts).toEqual([
      { kind: 'del', text: 'Migs Fernandez' },
      { kind: 'ins', text: 'Liza Ramos' },
    ]);
    const detail = result.differences.find((d) => d.title === 'MC2')!.fields[0];
    expect(detail.parts.every((p) => p.kind !== 'del')).toBe(true);
    expect(detail.parts.find((p) => p.kind === 'ins')!.text).toContain('Next steps');
  });

  it('reports no differences for identical plans', () => {
    expect(comparePlans(here, { ...here, channelId: 9 })).toEqual({ differences: [], differenceCount: 0, sameCount: here.activities.length });
  });

  it('reports activities that exist on one side only', () => {
    const fewer = { ...there, activities: there.activities.filter((a) => a.id !== ACT.sermon) };
    const result = comparePlans(here, fewer);
    expect(result.differences.find((d) => d.title === 'Sermon')).toEqual({ title: 'Sermon', kind: 'only-here', fields: [] });
    const reverse = comparePlans(fewer, here);
    expect(reverse.differences.find((d) => d.title === 'Sermon')?.kind).toBe('only-there');
  });

  it('reports a populated column that only the other service has', () => {
    const extra = { key: 'OTHER_ONLY_NOTES', name: 'Lights', kind: 'richText' as const };
    const sermon = there.activities.find((a) => a.id === ACT.sermon)!;
    const withColumn = {
      ...there,
      columns: [...there.columns, extra],
      activities: there.activities.map((a) => (a.id === sermon.id ? { ...a, teamNotes: [...a.teamNotes, { key: extra.key, label: extra.name, value: '<p>Blackout at the altar call</p>' }], fields: { ...a.fields, [extra.key]: '<p>Blackout at the altar call</p>' } } : a)),
    };
    const result = comparePlans(here, withColumn);
    const field = result.differences.find((d) => d.title === 'Sermon')!.fields.find((f) => f.key === extra.key)!;
    expect(field).toMatchObject({ label: 'Lights', before: 'Blackout at the altar call', after: '' });
    expect(field.parts).toEqual([{ kind: 'del', text: 'Blackout at the altar call' }]);
    expect(result.differenceCount).toBe(comparePlans(here, there).differenceCount + 1);
    // An empty column on the other service is not a difference.
    const empty = { ...withColumn, activities: there.activities.map((a) => ({ ...a, teamNotes: [...a.teamNotes, { key: extra.key, label: extra.name, value: '' }] })) };
    expect(comparePlans(here, empty).differenceCount).toBe(comparePlans(here, there).differenceCount);
  });

  it('reports activities linked to different songs, or to a song on one side only', () => {
    const withSong = (plan: typeof there, id: number | null) => ({
      ...plan,
      activities: plan.activities.map((a) => (a.id === ACT.sermon ? { ...a, songItemId: id, fields: { ...a.fields, SONGITEMID: id ? String(id) : '' } } : a)),
    });
    const baseline = comparePlans(here, there).differenceCount;
    const different = comparePlans(withSong(here, 41), withSong(there, 42));
    const field = different.differences.find((d) => d.title === 'Sermon')!.fields.find((f) => f.key === 'SONGITEMID')!;
    expect(field).toMatchObject({ label: 'Song', before: 'Song #42', after: 'Song #41' });
    expect(field.parts).toEqual([
      { kind: 'del', text: 'Song #42' },
      { kind: 'ins', text: 'Song #41' },
    ]);
    expect(different.differenceCount).toBe(baseline + 1);
    const oneSide = comparePlans(withSong(here, 41), withSong(there, null)).differences.find((d) => d.title === 'Sermon')!.fields.find((f) => f.key === 'SONGITEMID')!;
    expect(oneSide.parts).toEqual([{ kind: 'ins', text: 'Song #41' }]);
    // The same song on both sides is not a difference, however the id is stored.
    expect(comparePlans(withSong(here, 41), withSong(there, 41)).differenceCount).toBe(baseline);
    const unstored = { ...withSong(there, 41), activities: withSong(there, 41).activities.map((a) => ({ ...a, fields: Object.fromEntries(Object.entries(a.fields).filter(([key]) => key !== 'SONGITEMID')) })) };
    expect(comparePlans(withSong(here, 41), unstored).differenceCount).toBe(baseline);
  });

  it('pairs repeated titles in order', () => {
    const twice = { ...here, activities: [...here.activities.filter((a) => a.id === ACT.sermon), ...here.activities.filter((a) => a.id === ACT.sermon).map((a) => ({ ...a, id: 99, durationMinutes: 5, fields: { ...a.fields, DURATION: '5' } }))] };
    const other = { ...twice, channelId: 3, activities: twice.activities.map((a, i) => (i === 1 ? { ...a, durationMinutes: 6, fields: { ...a.fields, DURATION: '6' } } : a)) };
    const result = comparePlans(twice, other);
    expect(result.differenceCount).toBe(1);
    expect(result.differences[0].fields[0].parts).toEqual([
      { kind: 'del', text: '6 min' },
      { kind: 'ins', text: '5 min' },
    ]);
  });
});

describe('service labels and targets', () => {
  it('labels services the way the pickers read', () => {
    expect(serviceLabel(SERVICES[1], FIXTURE_NOW)).toBe('Sunday Service · 11:00 AM · today');
    expect(serviceLabel(SERVICES[3], FIXTURE_NOW)).toBe('Sunday Service · 9:00 AM · Sun 6 Dec');
  });

  it('keeps the campus in the title when asked (compare rows)', () => {
    const service = { name: 'MNL Sunday Service // December 20, 2026 // 10AM', time: '10AM' };
    expect(serviceParts(service, FIXTURE_NOW).title).toBe('Sunday Service');
    expect(serviceParts(service, FIXTURE_NOW, { keepCampus: true }).title).toBe('MNL Sunday Service');
  });

  it('formats start times', () => {
    expect(formatServiceTime('11AM')).toBe('11:00 AM');
    expect(formatServiceTime('9:30 pm')).toBe('9:30 PM');
    expect(formatServiceTime('Noon')).toBe('Noon');
  });

  it('copies to same-campus, same-date siblings only, and compares with nearby services first (issue 300)', () => {
    const source = SERVICES[0];
    expect(copyTargets(source, SERVICES).map((s) => s.channelId)).toEqual([2292, 2293]);
    expect(compareTargets(source, SERVICES).map((s) => s.channelId)).toEqual([2292, 2293, 2290]);
    const otherCampus = { channelId: 5, name: 'BNE Sunday Service // December 13, 2026 // 9AM', time: '9AM' };
    const farOtherCampus = { channelId: 6, name: 'BNE Sunday Service // November 1, 2026 // 9AM', time: '9AM' };
    expect(copyTargets(source, [...SERVICES, otherCampus])).not.toContainEqual(otherCampus);
    // Same weekend on another campus comes before last week on this campus.
    expect(compareTargets(source, [...SERVICES, farOtherCampus, otherCampus]).map((s) => s.channelId)).toEqual([2292, 2293, 5, 2290, 6]);
  });
});

describe('duplicate naming', () => {
  it('builds the name the rest of the app reads', () => {
    expect(duplicateName('MNL Sunday Service // December 13, 2026 // 9AM', '2026-12-20', '09:00')).toBe('MNL Sunday Service // December 20, 2026 // 9AM');
    expect(duplicateName('MNL Crowne // August 9, 2026 // 10AM', '2026-08-16', '13:30')).toBe('MNL Crowne // August 16, 2026 // 1:30PM');
  });

  it('rejects impossible dates and times', () => {
    expect(longDate('2026-02-30')).toBeNull();
    expect(longDate('')).toBeNull();
    expect(timeLabel('24:00')).toBeNull();
    expect(timeLabel('')).toBeNull();
    expect(duplicateName('MNL X // a // b', '', '09:00')).toBeNull();
    expect(duplicateName('MNL X // a // b', '2026-12-20', '')).toBeNull();
  });

  it('round-trips a name into the date and time inputs', () => {
    expect(isoDateOf('MNL Sunday Service // December 13, 2026 // 9AM')).toBe('2026-12-13');
    expect(timeInputOf('9AM')).toBe('09:00');
    expect(timeInputOf('11:30AM')).toBe('11:30');
    expect(timeInputOf('12PM')).toBe('12:00');
    expect(timeInputOf('12AM')).toBe('00:00');
    expect(timeInputOf('later')).toBe('');
  });
});

describe('download helpers', () => {
  it('decodes base64 and keeps only the last path segment of a file name', () => {
    expect(Array.from(base64ToBytes('JVBERg=='))).toEqual([0x25, 0x50, 0x44, 0x46]);
    expect(safeFilename('../../etc/x.pdf', 'a.pdf')).toBe('x.pdf');
    expect(safeFilename('', 'a.pdf')).toBe('a.pdf');
  });
});
