import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { getRockSession } from '@/auth0-hooks/server/getRockSession';
import { rockDelete, rockGet, rockPatch, rockPost } from '@/server-actions/internal/rockFetch';
import { rockBulkSaveRunsheetItems } from '@/server-actions/rockBulkSaveRunsheetItems';
import { rockGetRunsheetDetails } from '@/server-actions/rockGetRunsheetDetails';
import { revalidatePath } from 'next/cache';
import { GROW_CLASS_NIGHT_TEMPLATE_GUIDS } from '@/lib/runsheetChannelAccess';
import { TEMPLATE_ATTRIBUTES } from '@/lib/v3/templates/model';
import { FakeRock } from '@/lib/v3/templates/testing/fakeRock';
import {
  createTemplate,
  deleteTemplate,
  duplicateTemplate,
  listTemplates,
  setDefaultTemplate,
  updateTemplateSettings,
} from './templateActions';

jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn() }));
jest.mock('@/server-actions/internal/rockFetch', () => ({
  rockGet: jest.fn(),
  rockPost: jest.fn(),
  rockPatch: jest.fn(),
  rockDelete: jest.fn(),
}));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: jest.fn() }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: jest.fn() }));
jest.mock('next/cache', () => ({ revalidatePath: jest.fn(), revalidateTag: jest.fn() }));

const mockSession = jest.mocked(getRockSession);
const mockDetails = jest.mocked(rockGetRunsheetDetails);
const mockBulkSave = jest.mocked(rockBulkSaveRunsheetItems);
const revalidate = jest.mocked(revalidatePath);

const TYPE = TEMPLATE_ATTRIBUTES.type.key;
const DEFAULT = TEMPLATE_ATTRIBUTES.isDefault.key;
const NAME = TEMPLATE_ATTRIBUTES.name.key;

type Campus = 'MNL' | 'BNE';
function editor(campus: Campus, extraRoles: Record<string, string[]> = {}) {
  return {
    rolesMap: { editor: ['7001'], viewer: ['7001'], ...extraRoles },
    access: { runsheetCampuses: [campus], runsheetEditCampuses: [campus], teamRunsheetCampuses: [campus] },
  } as any;
}
function viewer(campus: Campus) {
  return { rolesMap: { viewer: ['7001'] }, access: { runsheetCampuses: [campus], runsheetEditCampuses: [] } } as any;
}
const volunteer = { rolesMap: { rosteredViewer: ['MNL:2026-12-13:10:00:00'] }, access: { runsheetCampuses: [] } } as any;
const growOnly = { rolesMap: { growEditor: ['19108'] }, access: { runsheetCampuses: [] } } as any;

let fake: FakeRock;
let mnlMaster: number;
let mnlYouth: number;
let bneMaster: number;
let mnlService: number;

function seed() {
  fake = new FakeRock();
  for (const a of Object.values(TEMPLATE_ATTRIBUTES)) fake.addAttribute(a.key, a.guid);
  mnlMaster = fake.addChannel('MNL // Runsheet Master Template', 10);
  fake.setValue(mnlMaster, TYPE, 'sunday');
  fake.setValue(mnlMaster, DEFAULT, 'True');
  mnlYouth = fake.addChannel('MNL // Youth Night // Runsheet Master Template', 11);
  fake.setValue(mnlYouth, TYPE, 'youth');
  fake.setValue(mnlYouth, DEFAULT, 'True');
  fake.setValue(mnlYouth, NAME, 'Youth Night');
  bneMaster = fake.addChannel('BNE // Runsheet Master Template', 20);
  fake.setValue(bneMaster, TYPE, 'sunday');
  fake.setValue(bneMaster, DEFAULT, 'True');
  mnlService = fake.addChannel('MNL Crowne // December 13, 2026 // 10AM', 30);
  fake.addItem(mnlYouth);
}

beforeEach(() => {
  jest.clearAllMocks();
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  jest.spyOn(console, 'error').mockImplementation(() => {});
  seed();
  const mocks = fake.rockFetchMocks();
  jest.mocked(rockGet).mockImplementation(mocks.rockGet as any);
  jest.mocked(rockPost).mockImplementation(mocks.rockPost as any);
  jest.mocked(rockPatch).mockImplementation(mocks.rockPatch as any);
  jest.mocked(rockDelete).mockImplementation(mocks.rockDelete as any);
  mockBulkSave.mockResolvedValue({ success: true });
  mockDetails.mockResolvedValue({
    success: true,
    data: {
      channelId: 0,
      name: 'source',
      contentChannelTypeId: 13,
      columns: [{ id: 1, key: 'PLATFORM', name: 'Anchor / Preacher', fieldTypeId: 18 }],
      items: [
        { id: 1, title: 'Welcome', order: 1, duration: 5, anchorPreacher: 'Pastor Jo', attributeValues: { ACTIVITYTITLE: 'Welcome', PLATFORM: 'Pastor Jo', DESCRIPTION: 'Note' } },
        { id: 2, title: 'Roster: Production', order: 2, duration: 0, attributeValues: {} },
      ],
    },
  } as any);
});

describe('authorization before any Rock write', () => {
  const actions: Array<[string, () => Promise<{ success: boolean; denied?: true }>]> = [
    ['create', () => createTemplate({ name: 'Christmas', campus: 'MNL', type: 'events' })],
    ['settings', () => updateTemplateSettings(mnlYouth, { name: 'Renamed' })],
    ['duplicate', () => duplicateTemplate(mnlYouth)],
    ['delete', () => deleteTemplate(mnlYouth)],
    ['set-default', () => setDefaultTemplate(mnlYouth)],
  ];
  const principals: Array<[string, unknown]> = [
    ['viewer', viewer('MNL')],
    ['other-campus editor', editor('BNE')],
    ['rostered volunteer', volunteer],
    ['Grow-only editor', growOnly],
  ];

  for (const [action, run] of actions) {
    it.each(principals)(`${action} denies a %s`, async (_label, principal) => {
      mockSession.mockResolvedValue(principal as any);
      const result = await run();
      expect(result).toEqual(expect.objectContaining({ success: false, denied: true }));
      expect(fake.writes()).toEqual([]);
      expect(mockBulkSave).not.toHaveBeenCalled();
    });
  }

  it('create denies copying a service the caller cannot edit', async () => {
    const bneService = fake.addChannel('BNE Service // December 13, 2026 // 9AM', 40);
    mockSession.mockResolvedValue(editor('MNL'));
    const result = await createTemplate({ name: 'Copy', campus: 'MNL', type: 'sunday', startFrom: { kind: 'service', channelId: bneService } });
    expect(result).toEqual(expect.objectContaining({ success: false, denied: true }));
    expect(fake.writes()).toEqual([]);
  });

  it('Grow templates need the Grow editor role on top of campus edit access', async () => {
    mockSession.mockResolvedValue(editor('MNL'));
    const denied = await createTemplate({ name: 'Grow One', campus: 'MNL', type: 'grow' });
    expect(denied).toEqual(expect.objectContaining({ success: false, denied: true }));
    expect(fake.writes()).toEqual([]);

    mockSession.mockResolvedValue(editor('MNL', { growEditor: ['19108'] }));
    const allowed = await createTemplate({ name: 'Grow One', campus: 'MNL', type: 'grow' });
    expect(allowed.success).toBe(true);

    // An existing Grow template is closed to a campus editor without the role.
    const growId = allowed.success ? allowed.template.id : 0;
    mockSession.mockResolvedValue(editor('MNL'));
    const writesBefore = fake.writes().length;
    expect(await setDefaultTemplate(growId)).toEqual(expect.objectContaining({ success: false, denied: true }));
    expect(await updateTemplateSettings(mnlYouth, { type: 'grow' })).toEqual(expect.objectContaining({ success: false, denied: true }));
    expect(fake.writes()).toHaveLength(writesBefore);
  });
});

describe('a Grow-only editor', () => {
  const growNight = (campus: Campus) => {
    const id = fake.addChannel(`${campus} // Grow class night // Runsheet Master Template`, campus === 'MNL' ? 12 : 22);
    fake.setValue(id, TYPE, 'grow');
    fake.setValue(id, DEFAULT, 'True');
    fake.setValue(id, NAME, 'Grow class night');
    if (campus === 'MNL') fake.channels.get(id)!.Guid = GROW_CLASS_NIGHT_TEMPLATE_GUIDS[0];
    return id;
  };

  it('is listed the Grow class night template of their campus as the Grow default, and no other template', async () => {
    const mine = growNight('MNL');
    growNight('BNE');
    const other = fake.addChannel('MNL // Grow graduation // Runsheet Master Template', 13);
    fake.setValue(other, TYPE, 'grow');
    mockSession.mockResolvedValue({ ...growOnly, contact: { campusId: 1 } });
    const result = await listTemplates();
    expect(result).toMatchObject({ success: true, defaults: [{ campus: 'MNL', type: 'grow', templateId: mine }] });
    expect(result.success && result.templates.map((t) => [t.id, t.canEdit])).toEqual([[mine, false]]);
  });

  it('cannot change, copy, delete or set that template as the default', async () => {
    const mine = growNight('MNL');
    mockSession.mockResolvedValue({ ...growOnly, contact: { campusId: 1 } });
    for (const run of [
      () => updateTemplateSettings(mine, { name: 'Renamed' }),
      () => duplicateTemplate(mine),
      () => deleteTemplate(mine),
      () => setDefaultTemplate(mine),
    ]) {
      expect(await run()).toEqual(expect.objectContaining({ success: false, denied: true }));
    }
    expect(fake.writes()).toEqual([]);
    expect(mockBulkSave).not.toHaveBeenCalled();
  });
});

describe('one default per campus and type', () => {
  beforeEach(() => {
    mockSession.mockResolvedValue(editor('MNL'));
  });

  it('set-default clears the previous default of the same campus and type only', async () => {
    const created = await createTemplate({ name: 'Christmas Sunday', campus: 'MNL', type: 'sunday' });
    expect(created.success).toBe(true);
    const id = created.success ? created.template.id : 0;
    expect(fake.valueOf(id, DEFAULT)).toBe('False');

    const result = await setDefaultTemplate(id);

    expect(result).toEqual(expect.objectContaining({ success: true, template: expect.objectContaining({ id, isDefault: true }) }));
    expect(fake.valueOf(mnlMaster, DEFAULT)).toBe('False');
    expect(fake.valueOf(mnlYouth, DEFAULT)).toBe('True');
    expect(fake.valueOf(bneMaster, DEFAULT)).toBe('True');
    // Cleared before set, so a failure in between leaves no second default.
    const valueWrites = fake.writes().filter((w) => w.path.startsWith('/ContentChannels/AttributeValue/') && w.params?.attributeKey === DEFAULT);
    expect(valueWrites.slice(-2).map((w) => [w.path, w.params?.attributeValue])).toEqual([
      [`/ContentChannels/AttributeValue/${mnlMaster}`, 'False'],
      [`/ContentChannels/AttributeValue/${id}`, 'True'],
    ]);
  });

  it('concurrent set-default calls on one server leave exactly one default', async () => {
    const ids: number[] = [];
    for (const name of ['Alpha', 'Bravo', 'Charlie']) {
      const created = await createTemplate({ name, campus: 'MNL', type: 'sunday' });
      ids.push(created.success ? created.template.id : 0);
    }
    fake.yieldBetweenRequests = true;

    const results = await Promise.all(ids.map((id) => setDefaultTemplate(id)));

    expect(results.every((r) => r.success)).toBe(true);
    const defaults = [mnlMaster, ...ids].filter((id) => fake.valueOf(id, DEFAULT) === 'True');
    // Requests run in arrival order, so the last one wins.
    expect(defaults).toEqual([ids[2]]);
  });

  it('clears a default another server sets mid-change and re-asserts the target', async () => {
    const created = await createTemplate({ name: 'Mine', campus: 'MNL', type: 'sunday' });
    const id = created.success ? created.template.id : 0;
    const otherServers = fake.addChannel('MNL // Theirs // Runsheet Master Template', 60);
    fake.setValue(otherServers, TYPE, 'sunday');
    let injected = false;
    fake.beforeRequest = (request) => {
      // Another instance sets its own default right after this one sets the target.
      if (!injected && request.params?.attributeKey === DEFAULT && request.params?.attributeValue === 'True') {
        injected = true;
        queueMicrotask(() => fake.setValue(otherServers, DEFAULT, 'True'));
      }
    };

    const result = await setDefaultTemplate(id);

    expect(result.success).toBe(true);
    expect(injected).toBe(true);
    expect([mnlMaster, otherServers, id].filter((c) => fake.valueOf(c, DEFAULT) === 'True')).toEqual([id]);
  });

  it('when another server re-sets its default every round, the last pass still leaves only the target', async () => {
    const created = await createTemplate({ name: 'Mine', campus: 'MNL', type: 'sunday' });
    const id = created.success ? created.template.id : 0;
    fake.beforeRequest = (request) => {
      if (request.params?.attributeKey === DEFAULT && request.params?.attributeValue === 'True') {
        queueMicrotask(() => fake.setValue(mnlMaster, DEFAULT, 'True'));
      }
    };

    const result = await setDefaultTemplate(id);

    expect(result.success).toBe(true);
    expect([mnlMaster, id].filter((c) => fake.valueOf(c, DEFAULT) === 'True')).toEqual([id]);
  });

  it('fails loudly when another server keeps changing the default on every write', async () => {
    const created = await createTemplate({ name: 'Mine', campus: 'MNL', type: 'sunday' });
    const id = created.success ? created.template.id : 0;
    fake.beforeRequest = (request) => {
      if (request.params?.attributeKey === DEFAULT) queueMicrotask(() => fake.setValue(mnlMaster, DEFAULT, 'True'));
    };

    const result = await setDefaultTemplate(id);

    expect(result).toEqual({
      success: false,
      error: 'Another default change for MNL sunday templates happened at the same time. Reload and try again.',
    });
  });

  it('a type change leaves the old type before taking the new type default', async () => {
    const result = await updateTemplateSettings(mnlMaster, { type: 'youth' });
    expect(result.success).toBe(true);
    const order = fake
      .writes()
      .filter((w) => w.path === `/ContentChannels/AttributeValue/${mnlMaster}`)
      .map((w) => `${w.params?.attributeKey}=${w.params?.attributeValue}`);
    expect(order.indexOf(`${DEFAULT}=False`)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(`${DEFAULT}=False`)).toBeLessThan(order.indexOf(`${TYPE}=youth`));
    expect([mnlMaster, mnlYouth].filter((c) => fake.valueOf(c, DEFAULT) === 'True')).toEqual([mnlMaster]);
  });

  it('create reports a default it could not set without failing the created template', async () => {
    fake.beforeRequest = (request) => {
      if (request.params?.attributeKey === DEFAULT) queueMicrotask(() => fake.setValue(mnlMaster, DEFAULT, 'True'));
    };
    const result = await createTemplate({ name: 'Racing', campus: 'MNL', type: 'sunday', isDefault: true });
    expect(result).toEqual(expect.objectContaining({ success: true, defaultFailed: true }));
  });

  it('create with isDefault takes over the default in the same action', async () => {
    const created = await createTemplate({ name: 'Youth Camp', campus: 'MNL', type: 'youth', isDefault: true });
    const id = created.success ? created.template.id : 0;
    expect(fake.valueOf(id, DEFAULT)).toBe('True');
    expect(fake.valueOf(mnlYouth, DEFAULT)).toBe('False');
    expect(fake.valueOf(mnlMaster, DEFAULT)).toBe('True');
  });

  it('changing the type of a default template moves it to the new type and clears that default', async () => {
    const result = await updateTemplateSettings(mnlMaster, { type: 'youth' });
    expect(result).toEqual(expect.objectContaining({ success: true, template: expect.objectContaining({ type: 'youth', isDefault: true }) }));
    expect(fake.valueOf(mnlYouth, DEFAULT)).toBe('False');
  });

  it('settings can clear the default flag', async () => {
    await updateTemplateSettings(mnlYouth, { isDefault: false });
    expect(fake.valueOf(mnlYouth, DEFAULT)).toBe('False');
  });

  it('list reports one default per campus and type, and only the caller campus', async () => {
    fake.setValue(fake.addChannel('MNL // Extra // Runsheet Master Template', 12), TYPE, 'youth');
    const result = await listTemplates();
    expect(result.success).toBe(true);
    if (!result.success) return;
    expect(result.templates.map((t) => t.id)).toEqual([mnlMaster, mnlYouth, 12]);
    expect(result.templates.every((t) => t.canEdit)).toBe(true);
    expect(result.defaults).toEqual([
      { campus: 'MNL', type: 'sunday', templateId: mnlMaster },
      { campus: 'MNL', type: 'youth', templateId: mnlYouth },
    ]);
  });

  it('list denies a session with no runsheet role', async () => {
    mockSession.mockResolvedValue({ rolesMap: {}, access: { runsheetCampuses: [] } } as any);
    expect(await listTemplates()).toEqual(expect.objectContaining({ success: false, denied: true }));
  });
});

describe('template settings', () => {
  beforeEach(() => {
    mockSession.mockResolvedValue(editor('MNL'));
  });

  it.each(['BNE', 'SEL', 'Manila'])('rejects a campus change to %s', async (campus) => {
    const result = await updateTemplateSettings(mnlYouth, { campus, name: 'Moved' });
    expect(result).toEqual({ success: false, error: 'Campus cannot be changed after creation.' });
    expect(fake.writes()).toEqual([]);
  });

  it('accepts the unchanged campus', async () => {
    expect((await updateTemplateSettings(mnlYouth, { campus: 'MNL', name: 'Youth Friday' })).success).toBe(true);
  });

  it('renames a named template in its channel Name and display name', async () => {
    await updateTemplateSettings(mnlYouth, { name: 'Youth Friday' });
    expect(fake.channels.get(mnlYouth)?.Name).toBe('MNL // Youth Friday // Runsheet Master Template');
    expect(fake.valueOf(mnlYouth, NAME)).toBe('Youth Friday');
  });

  it('renames the legacy master by display name only, keeping the Name the legacy lookup uses', async () => {
    const result = await updateTemplateSettings(mnlMaster, { name: 'Sunday' });
    expect(result).toEqual(expect.objectContaining({ success: true, template: expect.objectContaining({ name: 'Sunday' }) }));
    expect(fake.channels.get(mnlMaster)?.Name).toBe('MNL // Runsheet Master Template');
  });

  it('rejects a name that names another campus', async () => {
    const result = await updateTemplateSettings(mnlYouth, { name: 'Brisbane night' });
    expect(result.success).toBe(false);
    expect(fake.writes()).toEqual([]);
  });

  it('rejects a service channel as a template', async () => {
    expect(await setDefaultTemplate(mnlService)).toEqual({ success: false, error: 'This runsheet is not a template.' });
    expect(fake.writes()).toEqual([]);
  });
});

describe('create, duplicate and delete', () => {
  beforeEach(() => {
    mockSession.mockResolvedValue(editor('MNL'));
  });

  it('a service copy drops people and roster rows and keeps the activity and notes', async () => {
    const result = await createTemplate({
      name: 'From Sunday',
      campus: 'MNL',
      type: 'sunday',
      startFrom: { kind: 'service', channelId: mnlService },
    });
    expect(result.success).toBe(true);
    const id = result.success ? result.template.id : 0;
    expect(fake.channels.get(id)?.Name).toBe('MNL // From Sunday // Runsheet Master Template');
    expect(mockDetails).toHaveBeenCalledWith(mnlService);
    const [channelId, rows] = mockBulkSave.mock.calls[0];
    expect(channelId).toBe(id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual(expect.objectContaining({ title: 'Welcome', duration: 5, anchorPreacher: '' }));
    expect(rows[0].attributeValues).toEqual(expect.objectContaining({ PLATFORM: '', DESCRIPTION: 'Note' }));
  });

  it('a service copy drops the song and its key, a template copy keeps both', async () => {
    const source = await mockDetails(mnlService);
    mockDetails.mockResolvedValue({
      success: true,
      data: { ...source.data!, items: [{ id: 3, title: 'Worship', order: 1, duration: 20, songItemId: 555, attributeValues: { SONGKEYS: 'Bb-B' } }] },
    });
    await createTemplate({ name: 'From Sunday', campus: 'MNL', type: 'sunday', startFrom: { kind: 'service', channelId: mnlService } });
    expect(mockBulkSave.mock.calls[0][1]).toEqual([expect.objectContaining({ songItemId: 0, attributeValues: expect.objectContaining({ SONGKEYS: '' }) })]);
    await createTemplate({ name: 'From Youth', campus: 'MNL', type: 'youth', startFrom: { kind: 'template', templateId: mnlYouth } });
    expect(mockBulkSave.mock.calls[1][1]).toEqual([
      expect.objectContaining({ songItemId: 555, attributeValues: expect.objectContaining({ SONGKEYS: 'Bb-B' }) }),
    ]);
  });

  it('refuses a template as a service source and a service as a template source', async () => {
    expect(await createTemplate({ name: 'X', campus: 'MNL', type: 'sunday', startFrom: { kind: 'service', channelId: mnlYouth } })).toEqual({
      success: false,
      error: 'The source is not a service.',
    });
    expect(await createTemplate({ name: 'X', campus: 'MNL', type: 'sunday', startFrom: { kind: 'template', templateId: mnlService } })).toEqual({
      success: false,
      error: 'This runsheet is not a template.',
    });
    expect(fake.writes()).toEqual([]);
  });

  it('does not make a template default when its rows failed to copy', async () => {
    mockBulkSave.mockResolvedValue({ success: false, error: 'boom' });
    const result = await createTemplate({ name: 'Broken', campus: 'MNL', type: 'sunday', isDefault: true, startFrom: { kind: 'template', templateId: mnlMaster } });
    expect(result).toEqual(expect.objectContaining({ success: true, copyFailed: true }));
    expect(fake.valueOf(mnlMaster, DEFAULT)).toBe('True');
  });

  it('duplicate copies type and rows, never the default flag', async () => {
    const result = await duplicateTemplate(mnlYouth);
    expect(result).toEqual(
      expect.objectContaining({ success: true, template: expect.objectContaining({ name: 'Youth Night copy', type: 'youth', isDefault: false, campus: 'MNL' }) }),
    );
    expect(mockDetails).toHaveBeenCalledWith(mnlYouth);
    expect(fake.valueOf(mnlYouth, DEFAULT)).toBe('True');
  });

  it('delete removes the channel and its rows and says whether it was the default', async () => {
    const result = await deleteTemplate(mnlYouth);
    expect(result).toEqual({ success: true, wasDefault: true, campus: 'MNL', type: 'youth' });
    expect(fake.channels.has(mnlYouth)).toBe(false);
    expect(fake.items.some((i) => i.ContentChannelId === mnlYouth)).toBe(false);
  });

  it('rejects malformed input before reading the session', async () => {
    expect((await createTemplate({ name: 'X', campus: 'ALL' as any, type: 'sunday' })).success).toBe(false);
    expect((await createTemplate({ name: 'X', campus: 'MNL', type: 'weekly' as any })).success).toBe(false);
    expect((await setDefaultTemplate(-1)).success).toBe(false);
    expect(fake.writes()).toEqual([]);
  });
});

describe('template edits refresh cached tabs', () => {
  beforeEach(() => {
    mockSession.mockResolvedValue(editor('MNL'));
  });

  it('create revalidates the layout', async () => {
    const result = await createTemplate({ name: 'Christmas', campus: 'MNL', type: 'events' });
    expect(result.success).toBe(true);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('settings revalidates after a rename', async () => {
    const result = await updateTemplateSettings(mnlYouth, { name: 'Renamed' });
    expect(result.success).toBe(true);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('duplicate revalidates', async () => {
    const result = await duplicateTemplate(mnlYouth);
    expect(result.success).toBe(true);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('set-default revalidates', async () => {
    const result = await setDefaultTemplate(mnlYouth);
    expect(result.success).toBe(true);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('delete revalidates', async () => {
    const result = await deleteTemplate(mnlYouth);
    expect(result.success).toBe(true);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('create refreshes cached tabs when copying fails after the channel exists', async () => {
    mockBulkSave.mockRejectedValueOnce(new Error('Rock down') as never);
    const result = await createTemplate({ name: 'Copy', campus: 'MNL', type: 'events', startFrom: { kind: 'template', templateId: mnlYouth } });
    expect(result.success).toBe(false);
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('settings refresh cached tabs when a write fails after the rename is saved', async () => {
    jest.mocked(rockPost).mockRejectedValueOnce(new Error('Rock API error: 500') as never);
    const result = await updateTemplateSettings(mnlYouth, { name: 'Renamed' });
    expect(result.success).toBe(false);
    expect(jest.mocked(rockPatch)).toHaveBeenCalledWith('/ContentChannels/' + mnlYouth, expect.objectContaining({ Name: expect.any(String) }));
    expect(revalidate).toHaveBeenCalledWith('/', 'layout');
  });

  it('delete does not refresh cached tabs when Rock refuses the delete', async () => {
    jest.mocked(rockDelete).mockRejectedValueOnce(new Error('Rock API error: 500') as never);
    const result = await deleteTemplate(mnlYouth);
    expect(result.success).toBe(false);
    expect(revalidate).not.toHaveBeenCalled();
  });

  it.each([
    ['create', () => createTemplate({ name: 'Christmas', campus: 'MNL', type: 'events' })],
    ['settings', () => updateTemplateSettings(mnlYouth, { name: 'Renamed' })],
    ['duplicate', () => duplicateTemplate(mnlYouth)],
    ['set-default', () => setDefaultTemplate(mnlYouth)],
    ['delete', () => deleteTemplate(mnlYouth)],
  ])('%s does not revalidate when the caller is refused', async (_action, run) => {
    mockSession.mockResolvedValue(viewer('MNL') as any);
    const result = await run();
    expect(result).toEqual(expect.objectContaining({ success: false, denied: true }));
    expect(revalidate).not.toHaveBeenCalled();
  });
});
