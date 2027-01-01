import { toServicePlanExport } from '@/lib/v3/plan/exportPayload';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { sourcePlan } from '../fixtures/data';
import { buildExportPayload } from '../exportPayload';
import { payloadToExportModel } from '../exportModel';
import { inflateSync } from 'zlib';
import { sectionPlan } from '@/v3/sections/fixtures/rows';

const plan = sourcePlan();
const PREACHER_FILE = 'Rooted-part-3-deep-water-notes.pdf';

describe('export payload (never preacher notes)', () => {
  it('has no preacher notes, by name or by content, in any view', () => {
    expect(plan.preacherNotes?.[0].name).toBe(PREACHER_FILE);
    for (const view of ['all', 'platform', 'band', 'screens', 'broadcast', 'lighting', 'audio'] as const) {
      const json = JSON.stringify(buildExportPayload(plan, { view, includeKeyRoles: true }));
      expect(json).not.toContain('preacherNotes');
      expect(json).not.toContain(PREACHER_FILE);
      expect(json).not.toContain('fixture/rooted-3.pdf');
    }
  });

  it('drops a column whose key is a restricted preacher note field', () => {
    const leaky: ServicePlan = {
      ...plan,
      columns: [...plan.columns, { key: 'PREACHERNOTES', name: 'Preacher notes', kind: 'richText' }],
      activities: plan.activities.map((a) => ({
        ...a,
        teamNotes: [...a.teamNotes, { key: 'PREACHERNOTES', label: 'Preacher notes', value: 'SECRET SERMON' }],
        fields: { ...a.fields, PREACHERNOTES: 'SECRET SERMON' },
      })),
    };
    const payload = buildExportPayload(leaky, { view: 'all', includeKeyRoles: true });
    expect(JSON.stringify(payload)).not.toContain('SECRET SERMON');
    expect(JSON.stringify(payload)).not.toContain('PREACHERNOTES');
    expect(JSON.stringify(payloadToExportModel(payload))).not.toContain('SECRET SERMON');
  });

  it('is built from the field by field export, so a field added to the plan later is not exported', () => {
    const withExtra = { ...plan, secretFutureField: 'x' } as ServicePlan;
    expect(JSON.stringify(buildExportPayload(withExtra, { view: 'all', includeKeyRoles: true }))).not.toContain('secretFutureField');
    expect(Object.keys(toServicePlanExport(plan))).not.toContain('preacherNotes');
  });

  it('includes the key roles only when asked', () => {
    expect(buildExportPayload(plan, { view: 'all', includeKeyRoles: true }).plan.keyRoles).toHaveLength(10);
    const without = buildExportPayload(plan, { view: 'all', includeKeyRoles: false });
    expect(without.plan.keyRoles).toEqual([]);
    expect(payloadToExportModel(without).roster).toBeNull();
    expect(payloadToExportModel(buildExportPayload(plan, { view: 'all', includeKeyRoles: true })).roster?.serviceRoles).toHaveLength(10);
  });

  it('cuts the page to the selected team view', () => {
    const lighting = buildExportPayload(plan, { view: 'lighting', includeKeyRoles: false });
    expect(lighting.view).toEqual({ id: 'lighting', label: 'Lighting' });
    expect(lighting.plan.columns.map((c) => c.key)).toEqual(['LIGHTING']);
    for (const activity of lighting.plan.activities) {
      expect(activity.teamNotes.map((n) => n.key)).toEqual(['LIGHTING']);
      expect(activity.people).toEqual([]);
      expect(activity.detail).toBe('');
      expect(Object.keys(activity.fields).sort()).toEqual(['ACTIVITYTITLE', 'DURATION', 'LIGHTING', 'SONGITEMID']);
    }
    const model = payloadToExportModel(lighting);
    expect(model.columns.map((c) => c.name)).toEqual(['Lighting']);
    expect(model.rows.find((r) => r.activityTitle === 'Fast Songs')!.values.LIGHTING).toBe('High energy looks, haze on');
    expect(JSON.stringify(model)).not.toContain('Full band mix');

    const platform = buildExportPayload(plan, { view: 'platform', includeKeyRoles: false });
    expect(platform.plan.columns.map((c) => c.key)).toEqual(['PLATFORM', 'DESCRIPTION']);
  });

  it('keeps every column in the All view', () => {
    const all = buildExportPayload(plan, { view: 'all', includeKeyRoles: true });
    expect(all.plan.columns).toHaveLength(plan.columns.length);
    expect(all.plan.activities).toHaveLength(plan.activities.length);
  });

  it('keeps the legacy Screens column and does not report it missing', () => {
    const legacy = { ...plan, columns: [{ key: 'LEDLIVESCREENS', name: 'Screens', kind: 'richText' as const }] };
    const payload = buildExportPayload(legacy, { view: 'screens', includeKeyRoles: false });
    expect(payload.plan.columns.map((column) => column.key)).toEqual(['LEDLIVESCREENS']);
    const model = payloadToExportModel(payload);
    expect(model.columns.map((column) => column.name)).toEqual(['Screens']);
    expect(model.scope).toBe('Service: MNL Sunday Service 9AM (Screens view)');
  });
});

describe('export model', () => {
  it('prints the stored key once, ahead of a key typed in the title', () => {
    for (const title of ['Made up song', 'Made up song (E)']) {
      const activity = { ...plan.activities[0], section: undefined, title, titleText: title, songKeys: 'Bb-B' };
      const model = payloadToExportModel(buildExportPayload({ ...plan, activities: [activity] }, { view: 'all', includeKeyRoles: false }));
      expect(model.rows[0].activityTitle).toBe('Made up song (Bb-B)');
    }
  });
  it('preserves the typed key style when no key is stored', () => {
    const title = 'Made-up song - Key C#';
    const activity = { ...plan.activities[0], section: undefined, title, titleText: title, songKeys: '' };
    const model = payloadToExportModel(buildExportPayload({ ...plan, activities: [activity] }, { view: 'all', includeKeyRoles: false }));
    expect(model.rows[0].title).toBe(title);
  });
  it('keeps the typed song keys in the PDF row without appending a library key', () => {
    const title = "I've Got Joy (Bb-B)";
    // Song metadata belongs to the library, not the plan export contract.
    const activity = { ...plan.activities[0], title, titleText: title, songItemId: 123, song: { title: 'Made up song', key: 'Ab' } };
    const model = payloadToExportModel(buildExportPayload({ ...plan, activities: [activity] }, { view: 'all', includeKeyRoles: false }));
    expect(model.rows[0].activityTitle).toBe(title);
    expect(JSON.stringify(model.rows[0])).not.toContain('Key Ab');
  });
  it('carries the title, date, time, scope, rows and clock the PDF reads', () => {
    const model = payloadToExportModel(buildExportPayload(plan, { view: 'all', includeKeyRoles: true }));
    expect(model).toMatchObject({ channelId: 2291, title: 'MNL Sunday Service // December 13, 2026 // 9AM', campus: 'MNL', time: '9AM', totalDuration: '166 min' });
    expect(model.scope).toBe('Service: MNL Sunday Service 9AM');
    expect(model.rows).toHaveLength(plan.activities.length);
    expect(model.rows[0]).toMatchObject({ activityTitle: 'Runsheet Huddle', start: '8:00 AM', duration: '10 min' });
    expect(model.rows[0].values.PLATFORM).toBe('Mara Santos');
  });

  it('fills the platform roles block the old PDF printed, even when the view hides the people columns', () => {
    const expected = [
      { label: 'Runsheet Huddle', value: 'Mara Santos' },
      { label: 'Huddle Hype', value: 'Paolo Reyes' },
      { label: 'MC 1', value: 'Liza Ramos' },
    ];
    for (const view of ['all', 'lighting'] as const) {
      const roles = payloadToExportModel(buildExportPayload(plan, { view, includeKeyRoles: true })).roster?.platformRoles ?? [];
      expect(roles.map((role) => role.label)).toEqual(['Runsheet Huddle', 'Huddle Hype', 'MC 1', 'MC 2', 'Preacher', 'Wrap/Up Announcements']);
      expect(roles.slice(0, 3)).toEqual(expected);
      expect(roles.find((role) => role.label === 'Preacher')?.value).toBe('Ptr. Noel Aquino');
      expect(roles.find((role) => role.label === 'Wrap/Up Announcements')?.value).toBe('Christmas Eve service times. Dismiss.');
      expect(roles.find((role) => role.label === 'MC 2')?.value).not.toBe('');
    }
  });

  it('names the view in the scope line', () => {
    const model = payloadToExportModel(buildExportPayload(plan, { view: 'audio', includeKeyRoles: false }));
    expect(model.scope).toBe('Service: MNL Sunday Service 9AM (Audio view)');
  });

  it('renders a PDF', async () => {
    const { renderRunsheetPdf } = await import('@/lib/runsheetExport');
    const pdf = await renderRunsheetPdf(payloadToExportModel(buildExportPayload(plan, { view: 'lighting', includeKeyRoles: true })));
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    expect(pdf.length).toBeGreaterThan(1000);
  });

  it('renders a missing team column with a full-width three-column table and an explanation', async () => {
    const withoutLighting = { ...plan, columns: plan.columns.filter((column) => column.key !== 'LIGHTING') };
    const payload = buildExportPayload(withoutLighting, { view: 'lighting', includeKeyRoles: false });
    expect(payload.plan.columns).toEqual([]);
    expect(payload.plan.activities.every((activity) => activity.teamNotes.length === 0)).toBe(true);
    const model = payloadToExportModel(payload);
    expect(model.columns).toEqual([]);
    expect(model.scope).toContain('(Lighting view: this service has no Lighting column)');
    const { renderRunsheetPdf } = await import('@/lib/runsheetExport');
    const pdf = await renderRunsheetPdf(model);
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-');
    const streams = [...pdf.toString('latin1').matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)]
      .flatMap((match) => {
        try { return [inflateSync(Buffer.from(match[1], 'latin1')).toString('latin1')]; } catch { return []; }
      });
    // The third header cell's right border reaches the page's usable width, leaving no blank column.
    expect(streams.some((stream) => /793\.\d+ 1 m\n793\.\d+ [\d.]+ l/.test(stream))).toBe(true);
  });
});

describe('export of a runsheet with section headings (runsheet 255)', () => {
  const views = ['all', 'platform', 'band', 'screens', 'broadcast', 'lighting', 'audio'] as const;
  const model = (scene: 'sections' | 'over' | 'free', view: (typeof views)[number]) =>
    payloadToExportModel(buildExportPayload(sectionPlan(scene, { canEdit: true }), { view, includeKeyRoles: false }));

  it.each(views)('%s view: a heading has its set time and no start or duration', (view) => {
    const headings = model('sections', view).rows.filter((row) => row.section);
    expect(headings.map((row) => [row.activityTitle, row.section!.setTime, row.start, row.duration])).toEqual([
      ['Pre-service', '', '', ''],
      ['Fast Songs', 'Ends 9:15 AM', '', ''],
      ['Welcome', '', '', ''],
      ['Slow Songs', '20 min', '', ''],
      ['Message', '', '', ''],
    ]);
    expect(headings[1].values).toMatchObject({ start: '', duration: '' });
  });

  it('prints songs with their own start and duration, counts them once, and says nothing about over or free', () => {
    const over = model('over', 'band');
    const songs = over.rows.filter((row) => ['Angels Medley', 'The Joy'].includes(row.activityTitle));
    expect(songs.map((row) => row.duration)).toEqual(['8 min', '10 min']);
    expect(songs[0].start).not.toBe(songs[1].start);
    expect(songs.every((row) => row.start && !row.section)).toBe(true);
    const minutes = sectionPlan('over', { canEdit: true }).activities.filter((a) => !a.section);
    expect(over.totalDuration).toBe(`${minutes.reduce((sum, a) => sum + a.durationMinutes, 0)} min`);
    expect(JSON.stringify(over.rows)).not.toMatch(/\b(over|free)\b/i);
  });
});
