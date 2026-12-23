import { describe, expect, it } from '@jest/globals';
import type { RunsheetDetails } from '@/types/Runsheet';
import { toServicePlanExport } from './exportPayload';
import { buildServicePlan, type PlanRosterSource } from './planModel';
import type { KeyRoleState } from './types';

const details: RunsheetDetails = {
  channelId: 42,
  name: 'MNL Service // August 16, 2026 // 10AM',
  subtitle: 'Sunday',
  startTime: '8:30:00 AM',
  contentChannelTypeId: 13,
  columns: [
    { id: 1, key: 'ACTIVITYTITLE', name: 'Activity' },
    { id: 2, key: 'PLATFORM', name: 'Anchor / Preacher', fieldTypeId: 18 },
    { id: 3, key: 'DESCRIPTION', name: 'Detail' },
    { id: 4, key: 'AUDIO', name: 'Audio' },
  ],
  items: [
    { id: 11, title: '<p>Sermon</p>', order: 3, duration: 30, attributeValues: { ACTIVITYTITLE: '<p>Sermon</p>', PLATFORM: 'Pastor P', DESCRIPTION: '<p>d</p>', AUDIO: '' } },
    { id: 10, title: '<p>Welcome</p>', order: 1, duration: 10, songItemId: 7, attributeValues: { ACTIVITYTITLE: '<p>Welcome</p>', PLATFORM: 'A, B (guest)', AUDIO: '<p>mics</p>' } },
    { id: 12, title: 'Roster: Service Director', order: 9, duration: 0, attributeValues: { PLATFORM: 'Stored Director' } },
  ],
};

const notes = [{ name: 'Notes.pdf', path: 'BinaryFile/0b9c3f5e-0000-4000-8000-0000000000aa' }];
const linkedRoster: PlanRosterSource = {
  success: true,
  rockManaged: true,
  linked: true,
  roles: [{ roleTitle: 'Roster: Music Director', people: [{ name: 'Mo Music' }] }],
};

describe('buildServicePlan', () => {
  const plan = buildServicePlan({ details, canEdit: true, preacherNotes: notes, roster: linkedRoster, now: new Date('2026-08-16T00:00:00Z') });

  it('orders activities, drops Roster rows and computes planned times from the stored start', () => {
    expect(plan.serviceStart).toBe('8:30:00 AM');
    expect(plan.activities.map((a) => [a.id, a.plannedStartMinutes, a.plannedEndMinutes])).toEqual([
      [10, 510, 520],
      [11, 520, 550],
    ]);
    expect(plan.plannedEndMinutes).toBe(550);
  });

  it('splits people, detail and team notes and keeps base values for saveField', () => {
    expect(plan.activities[0]).toMatchObject({
      titleText: 'Welcome',
      songItemId: 7,
      people: [{ key: 'PLATFORM', label: 'Anchor / Preacher', names: ['A', 'B'] }],
      teamNotes: [{ key: 'AUDIO', label: 'Audio', value: '<p>mics</p>' }],
      fields: { ACTIVITYTITLE: '<p>Welcome</p>', DURATION: '10', SONGITEMID: '7', PLATFORM: 'A, B (guest)', DESCRIPTION: '', AUDIO: '<p>mics</p>' },
    });
    expect(plan.activities[1].detail).toBe('<p>d</p>');
    expect(plan.columns.map((c) => c.key)).toEqual(['PLATFORM', 'DESCRIPTION', 'AUDIO']);
  });

  it.each([
    ['the PreacherNotes key', { id: 9, key: 'PreacherNotes', name: 'Notes' }],
    ['a preacher notes column name', { id: 9, key: 'SERMONFILE', name: 'Preacher Notes' }],
  ])('drops an item column holding %s from viewer and editor plans and their exports', (_label, column) => {
    const withNotes: RunsheetDetails = {
      ...details,
      columns: [...details.columns, column],
      items: details.items.map((item) => ({ ...item, attributeValues: { ...item.attributeValues, [column.key]: '<p>Restricted sermon text</p>' } })),
    };
    for (const canEdit of [false, true]) {
      const built = buildServicePlan({ details: withNotes, canEdit, roster: null });
      const payloads = [built, toServicePlanExport(built)];
      for (const payload of payloads) {
        expect(JSON.stringify(payload)).not.toContain('Restricted sermon text');
        expect(payload.columns.map((c) => c.key)).not.toContain(column.key);
        for (const activity of payload.activities) expect(Object.keys(activity.fields)).not.toContain(column.key);
      }
    }
  });

  it('drops the detail when the detail attribute itself is named as preacher notes', () => {
    const restrictedDetail: RunsheetDetails = {
      ...details,
      columns: details.columns.map((col) => (col.key === 'DESCRIPTION' ? { ...col, name: 'Preacher Notes' } : col)),
      items: details.items.map((item) => ({ ...item, detail: '<p>Restricted sermon text</p>' })),
    };
    const built = buildServicePlan({ details: restrictedDetail, canEdit: false, roster: null });
    expect(built.activities.map((a) => a.detail)).toEqual(['', '']);
    expect(JSON.stringify(toServicePlanExport(built))).not.toContain('Restricted sermon text');
    // An unrestricted runsheet with no detail column still shows the row detail.
    const noDetailColumn = buildServicePlan({ details: { ...details, columns: details.columns.filter((c) => c.key !== 'DESCRIPTION'), items: restrictedDetail.items }, canEdit: false, roster: null });
    expect(noDetailColumn.activities[0].detail).toBe('<p>Restricted sermon text</p>');
  });

  it('never reads a key role value from a preacher notes column, even when it is the first person column', () => {
    const notesFirst: RunsheetDetails = {
      ...details,
      columns: [{ id: 9, key: 'PreacherNotes', name: 'Preacher Notes' }, ...details.columns],
      items: details.items.map((item) =>
        item.id === 12 ? { ...item, attributeValues: { ...item.attributeValues, PreacherNotes: 'Restricted sermon text' } } : item,
      ),
    };
    const built = buildServicePlan({ details: notesFirst, canEdit: false, roster: null });
    expect(built.keyRoles.find((r) => r.role === 'Service Director')?.value).toBe('Stored Director');
    expect(JSON.stringify(built)).not.toContain('Restricted sermon text');
  });

  it('keeps a restricted field out of the export even if a plan carries one', () => {
    const tampered = {
      ...plan,
      columns: [...plan.columns, { key: 'PreacherNotes', name: 'Notes', kind: 'richText' as const }],
      activities: plan.activities.map((a) => ({
        ...a,
        teamNotes: [...a.teamNotes, { key: 'PreacherNotes', label: 'Notes', value: 'Restricted sermon text' }],
        people: [...a.people, { key: 'PreacherNotes', label: 'Notes', names: ['Restricted sermon text'] }],
        fields: { ...a.fields, PreacherNotes: 'Restricted sermon text' },
      })),
    };
    expect(JSON.stringify(toServicePlanExport(tampered))).not.toContain('Restricted sermon text');
  });

  it('derives the start from the runsheet title when none is stored', () => {
    const derived = buildServicePlan({ details: { ...details, startTime: '' }, canEdit: false, roster: null });
    expect(derived.serviceStartMinutes).toBe(9 * 60);
  });

  it.each([
    ['linked role from Rock', linkedRoster, 'Music Director', 'linked', 'Mo Music'],
    ['role Rock does not schedule', linkedRoster, 'Service Director', 'not-linked', 'Stored Director'],
    ['campus Rock does not roster', { ...linkedRoster, rockManaged: false, linked: false, roles: [] }, 'Service Director', 'not-linked', 'Stored Director'],
    ['roster read failed', { ...linkedRoster, success: false }, 'Music Director', 'unavailable', ''],
    ['roster not asked', null, 'Service Director', 'unavailable', 'Stored Director'],
  ] as Array<[string, PlanRosterSource | null, string, KeyRoleState, string]>)('key role: %s', (_label, roster, role, state, value) => {
    const built = buildServicePlan({ details, canEdit: false, roster });
    expect(built.keyRoles.find((r) => r.role === role)).toEqual({ role, state, value });
  });

  describe('Rock roster links', () => {
    const origin = 'https://rock-preview.favor.church';
    const roster: PlanRosterSource = {
      success: true,
      rockManaged: true,
      linked: true,
      scheduleId: 565,
      roles: [
        { roleTitle: 'Roster: Music Director', groupId: 19095, locationIds: [794], people: [{ name: 'Mo Music' }] },
        { roleTitle: 'Roster: Service Director', groupId: 19100, locationIds: [475], people: [] },
        { roleTitle: 'Roster: Host Core Cap', people: [] },
      ],
    };
    const built = buildServicePlan({ details, canEdit: false, roster, rockOrigin: origin });
    const urlOf = (role: string) => built.keyRoles.find((r) => r.role === role)?.rosterUrl;

    it("links each role to its own team's page for this service, narrowed to the role", () => {
      expect(urlOf('Music Director')).toBe(`${origin}/GroupScheduler/19095?ScheduleIds=565&LocationIds=794`);
      expect(urlOf('Service Director')).toBe(`${origin}/GroupScheduler/19100?ScheduleIds=565&LocationIds=475`);
    });

    it('links the whole roster for this service across the linked teams', () => {
      expect(built.rosterUrl).toBe(`${origin}/GroupScheduler?GroupIds=19095,19100&ScheduleIds=565`);
    });

    it('gives a role with no team no link', () => {
      expect(urlOf('Host Core Cap')).toBeUndefined();
      // A role Rock does not roster for this service has none either.
      expect(urlOf('Security Lead')).toBeUndefined();
    });

    it.each([
      ['no Rock host', { roster, rockOrigin: null }],
      ['a failed roster read', { roster: { ...roster, success: false }, rockOrigin: origin }],
      ['a campus Rock does not roster', { roster: { ...roster, rockManaged: false, linked: false }, rockOrigin: origin }],
      ['no matched schedule', { roster: { ...roster, scheduleId: null }, rockOrigin: origin }],
      ['no roster asked', { roster: null, rockOrigin: origin }],
    ])('builds no links with %s', (_label, input) => {
      const none = buildServicePlan({ details, canEdit: false, ...input });
      expect(none.rosterUrl).toBeUndefined();
      expect(none.keyRoles.some((r) => 'rosterUrl' in r)).toBe(false);
    });

    it('keeps the links out of the export that shares and PDFs use', () => {
      const exported = toServicePlanExport(built);
      expect(JSON.stringify(exported)).not.toContain('GroupScheduler');
      expect(exported.keyRoles.find((r) => r.role === 'Music Director')).toEqual({
        role: 'Music Director',
        state: 'linked',
        value: 'Mo Music',
      });
    });
  });

  describe('key role people, for their pictures (issue 453)', () => {
    const mo = { personId: 7, name: 'Mo Music', initials: 'MM', hasPhoto: true };
    const roster: PlanRosterSource = {
      success: true,
      rockManaged: true,
      linked: true,
      roles: [{ roleTitle: 'Roster: Music Director', groupId: 19095, locationIds: [794], people: [mo, mo] }],
    };
    const peopleOf = (input: PlanRosterSource | null) => buildServicePlan({ details, canEdit: false, roster: input }).keyRoles.map((r) => [r.role, r.people]);

    it('lists who Rock has on a linked role', () => {
      expect(Object.fromEntries(peopleOf(roster))['Music Director']).toEqual([mo, mo]);
    });

    it('lists nobody for a role typed on the runsheet, or when Rock could not be read or does not roster the campus', () => {
      expect(Object.fromEntries(peopleOf(roster))['Service Director']).toBeUndefined();
      for (const input of [null, { ...roster, success: false }, { ...roster, rockManaged: false, linked: false }]) {
        expect(peopleOf(input).every(([, people]) => people === undefined)).toBe(true);
      }
    });

    it('keeps people and photo flags out of the export that shares and PDFs use', () => {
      const built = buildServicePlan({ details, canEdit: true, roster });
      expect(built.keyRoles.some((r) => r.people)).toBe(true);
      const exported = toServicePlanExport(built);
      expect(exported.keyRoles.some((r) => 'people' in r)).toBe(false);
      expect(JSON.stringify(exported)).not.toMatch(/hasPhoto|initials|personId/);
    });
  });

  it('attaches preacher notes only when the caller is entitled', () => {
    expect(plan.preacherNotes).toEqual(notes);
    const viewerPlan = buildServicePlan({ details, canEdit: false, preacherNotes: notes, roster: null });
    expect('preacherNotes' in viewerPlan).toBe(false);
  });
});

describe('toServicePlanExport', () => {
  it('never includes preacher notes or the caller\'s edit flag', () => {
    const plan = buildServicePlan({ details, canEdit: true, preacherNotes: notes, roster: linkedRoster });
    const exported = toServicePlanExport(plan);
    expect('preacherNotes' in exported).toBe(false);
    expect('canEdit' in exported).toBe(false);
    expect(JSON.stringify(exported)).not.toContain('Notes.pdf');
    expect(exported.activities).toEqual(plan.activities);
  });

  it('does not share nested objects with the plan', () => {
    const plan = buildServicePlan({ details, canEdit: false, roster: null });
    const exported = toServicePlanExport(plan);
    exported.activities[0].fields.AUDIO = 'changed';
    expect(plan.activities[0].fields.AUDIO).toBe('<p>mics</p>');
  });
});
