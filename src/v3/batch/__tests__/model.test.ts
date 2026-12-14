import { planBatchOptions } from '@/lib/v3/batch/batchPlan';
import {
  availableModes,
  buildPreview,
  createLabel,
  failureNote,
  findExisting,
  optionHint,
  parseCount,
  previewSummary,
  resultBody,
  startNote,
  resultTitle,
  rowText,
  serviceName,
  type RunRow,
} from '../model';
import { FIXTURE_KNOWN, growOptions, sundayOptions } from '../fixtures/data';

const row = (over: Partial<RunRow>): RunRow => ({
  key: '501:2026-12-27',
  scheduleId: 501,
  date: '2026-12-27',
  time: '9AM',
  title: 'MNL Sunday Service // December 27, 2026 // 9AM',
  state: 'wait',
  channelId: null,
  ...over,
});

describe('batch view model', () => {
  it('marks a row that the Services list already has, by title or by prefix, date and start', () => {
    const r = row({});
    expect(findExisting(r, [{ id: 1, title: r.title.toUpperCase(), date: null, time: '' }])?.id).toBe(1);
    expect(findExisting(r, [{ id: 2, title: 'MNL Sunday Service // 2026-12-27', date: '2026-12-27', time: '9:00 AM' }])?.id).toBe(2);
    // Same date, other start or other service: not the same runsheet.
    expect(findExisting(r, [{ id: 3, title: 'MNL Sunday Service // x', date: '2026-12-27', time: '11AM' }])).toBeUndefined();
    expect(findExisting(r, [{ id: 4, title: 'MNL Youth Night // x', date: '2026-12-27', time: '9AM' }])).toBeUndefined();
  });

  it('builds the preview with duplicates marked and counted', () => {
    const p20 = buildPreview(sundayOptions('2026-12-20'), 'sessions', 0, FIXTURE_KNOWN)!;
    expect(p20.rows.map((r) => [rowText(r, 'sessions'), r.existingId])).toEqual([
      ['9:00 AM · Sun 20 Dec', 106],
      ['11:00 AM · Sun 20 Dec', 107],
      ['4:00 PM · Sun 20 Dec', null],
    ]);
    expect(previewSummary(p20)).toEqual({
      bold: '1 runsheet will be created.',
      muted: '2 already have a runsheet and are left as they are.',
    });
    const up = buildPreview(sundayOptions('2026-12-20'), 'upcoming', 4, FIXTURE_KNOWN)!;
    expect(up.rows.map((r) => rowText(r, 'upcoming'))).toEqual([
      'Sun 20 Dec · 9:00 AM',
      'Sun 27 Dec · 9:00 AM',
      'Sun 3 Jan · 9:00 AM',
      'Sun 10 Jan · 9:00 AM',
    ]);
    expect(previewSummary(up).muted).toBe('1 already has a runsheet and is left as it is.');
    const none = buildPreview(sundayOptions('2026-12-13'), 'sessions', 0, FIXTURE_KNOWN)!;
    expect(previewSummary(none)).toEqual({ bold: 'Nothing to create.', muted: 'All 3 already have a runsheet.' });
    expect(buildPreview(sundayOptions('2026-12-20'), 'one', 4, FIXTURE_KNOWN)).toBeNull();
  });

  it('labels the primary by the count of new runsheets', () => {
    expect(createLabel(3)).toBe('Create 3 runsheets');
    expect(createLabel(1)).toBe('Create 1 runsheet');
    expect(createLabel(0)).toBe('Create runsheets');
  });

  it('writes the option hints from the SPEC table, and Needs a connection offline', () => {
    const ctx = { options: sundayOptions('2026-12-27'), schedule: 'Sunday Service · 9:00 AM', scheduleName: 'Sunday Service', date: '2026-12-27', online: true };
    expect(optionHint('one', ctx)).toBe('Sunday Service · 9:00 AM, Sun 27 Dec');
    expect(optionHint('sessions', ctx)).toBe('3 Sunday Service sessions on Sun 27 Dec: 9:00 AM, 11:00 AM, 4:00 PM');
    expect(optionHint('upcoming', ctx)).toBe('This date and the ones after it for Sunday Service · 9:00 AM');
    expect(optionHint('course', { ...ctx, options: growOptions() })).toBe('4 sessions, Sat 19 Dec to Sat 23 Jan');
    expect(optionHint('sessions', { ...ctx, online: false })).toBe('Needs a connection.');
    expect(optionHint('one', { ...ctx, online: false })).toBe('Sunday Service · 9:00 AM, Sun 27 Dec');
    expect(serviceName('Sunday Service 9AM')).toBe('Sunday Service');
  });

  it('offers Grow courses All remaining sessions instead of Upcoming dates, and nothing for a one-time event', () => {
    expect(availableModes(sundayOptions('2026-12-27'))).toEqual(['sessions', 'upcoming']);
    expect(availableModes(growOptions())).toEqual(['course']);
    const single = planBatchOptions({
      campus: 'MNL',
      type: 'events',
      date: '2026-12-24',
      scheduleId: 510,
      onDate: [{ id: 510, name: 'Christmas Eve Candlelight Service', time: '6PM' }],
      occurrences: [{ date: '2026-12-24', time: '6PM' }],
    });
    expect(availableModes(single)).toEqual([]);
    expect(availableModes(null)).toEqual([]);
  });

  it('accepts only whole numbers from 2 to the maximum', () => {
    expect(parseCount('4', 8)).toBe(4);
    expect(parseCount(' 8 ', 8)).toBe(8);
    for (const bad of ['1', '9', '12', '', '4.5', '-3', 'four']) expect(parseCount(bad, 8)).toBeNull();
  });

  it('says when Rock created runsheets without the template', () => {
    const all = [row({ state: 'done', startApplied: false }), row({ state: 'done', startApplied: false })];
    expect(resultBody(all, true)).toEqual({ text: "Each one starts with Rock's default content, not the template, and is visible to people with access.", muted: '' });
    expect(startNote(all, true)).toEqual({
      title: 'The template was not applied to 2 runsheets.',
      body: "They have Rock's default content. Open each one to add the starting activities.",
    });
    const mixed = [row({ state: 'done', startApplied: true }), row({ state: 'done', startApplied: false }), row({ state: 'skip' })];
    expect(resultBody(mixed, true)).toEqual({
      text: "1 starts from the template and 1 with Rock's default content. All are visible to people with access.",
      muted: '1 skipped because it already has a runsheet.',
    });
    expect(startNote(mixed, true)?.title).toBe('The template was not applied to 1 runsheet.');
    // A failed run still warns about the created rows without the template.
    expect(startNote([row({ state: 'done', startApplied: false }), row({ state: 'fail' })], true)).not.toBeNull();
    // An empty start Rock did not apply is warned about too.
    expect(startNote(all, false)).toEqual({
      title: 'The empty start was not applied to 2 runsheets.',
      body: "They have Rock's default content. Open each one to clear it.",
    });
    expect(resultBody(all, false)?.text).toBe("Each one starts with Rock's default content, not empty, and is visible to people with access.");
    expect(resultBody(mixed, false)?.text).toBe("1 starts empty and 1 with Rock's default content. All are visible to people with access.");
    expect(resultBody([row({ state: 'done', startApplied: true })], false)?.text).toBe('Each one starts empty and is visible to people with access.');
    expect(startNote([row({ state: 'done', startApplied: true })], true)).toBeNull();
  });

  it('titles and explains each result', () => {
    const created = [row({ state: 'done' }), row({ state: 'done' }), row({ state: 'skip' })];
    expect(resultTitle(created)).toBe('2 runsheets created');
    expect(resultBody(created, true)).toEqual({
      text: 'Each one starts from the template and is visible to people with access.',
      muted: '1 skipped because it already has a runsheet.',
    });
    const partial = [row({ state: 'done' }), row({ state: 'done' }), row({ state: 'fail' })];
    expect(resultTitle(partial)).toBe('2 created, 1 not created');
    expect(failureNote(partial)).toEqual({
      title: 'Rock did not accept 1 runsheet.',
      body: 'The ones marked Created are saved. Try again for the rest.',
    });
    expect(resultBody(partial, true)).toBeNull();
    const failed = [row({ state: 'fail' }), row({ state: 'fail' }), row({ state: 'fail' })];
    expect(resultTitle(failed)).toBe('Nothing was created');
    expect(failureNote(failed)).toEqual({
      title: 'Rock did not accept 3 runsheets.',
      body: 'Nothing was changed. Your choices are kept if you close this.',
    });
    expect(resultTitle([row({ state: 'done' })])).toBe('1 runsheet created');
  });
});
