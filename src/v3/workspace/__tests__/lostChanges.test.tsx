/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { saveDraft } from '@/server-actions/v3/plan/saveDraft';
import { saveField } from '@/server-actions/v3/plan/saveField';
import { openDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import { applyDraft, createDraft } from '@/v3/draft/model';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { ConnectedWorkspace } from '@/v3/workspace/ConnectedWorkspace';
import { ACT, fixturePlan } from '@/v3/workspace/fixtures/data';

/* Issue 555: someone who lost edit access sees that changes were not saved, on the real route's workspace. */
configure({ asyncUtilTimeout: 4000 });

let mockDevice: DraftDevice;
jest.mock('@/v3/draft/device/store', () => {
  const real = jest.requireActual('@/v3/draft/device/store');
  return { ...real, getDraftDevice: async () => mockDevice };
});
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/server-actions/v3/plan/saveField', () => ({
  saveField: jest.fn(async (r: { itemId: number; field: string; value: string }) => ({
    status: 'saved',
    itemId: r.itemId,
    field: r.field,
    value: r.value,
    history: { recorded: false, reason: 'unconfigured' },
  })),
}));
jest.mock('@/server-actions/v3/plan/saveDraft', () => ({
  saveDraft: jest.fn(async (input: { fields: Array<{ itemId: number; field: string; baseValue: string | null; value: string }> }) => ({
    status: 'saved',
    items: input.fields.map((f) => ({ target: { kind: 'field', itemId: f.itemId, field: f.field }, state: 'stored' })),
    conflicts: [],
    newIds: {},
    changes: input.fields.map((f) => ({ kind: 'field', itemId: f.itemId, field: f.field, fieldKind: 'text', before: f.baseValue ?? '', after: f.value, title: '' })),
    history: { recorded: true },
  })),
}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
// The service actions bind server actions that need a Node runtime; their sheets are not opened here.
jest.mock('@/v3/actions/connected', () => ({ connectServiceActions: () => ({}) }));
jest.mock('@/server-actions/v3/plan/activities', () => ({
  addActivity: jest.fn(),
  moveActivity: jest.fn(),
  duplicateActivity: jest.fn(),
  deleteActivity: jest.fn(),
  restoreActivity: jest.fn(),
}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2291',
}));
jest.mock('@/v3/awareness/client', () => {
  const ok = { success: true, available: true } as const;
  const person = (personId: number, displayName: string) => ({
    channelId: 2291,
    personId,
    displayName,
    mode: 'viewing',
    editingItemId: null,
    lastHeartbeatAt: '',
    expiresAt: '',
  });
  return {
    awarenessClient: {
      heartbeat: jest.fn(async () => ({ ...ok, entry: person(1, 'Mara Santos'), activeUsers: [person(1, 'Mara Santos'), person(2, 'Paolo Reyes')] })),
      getAwareness: jest.fn(async () => ({
        ...ok,
        awareness: { channelId: 2291, currentRevision: 0, activeUsers: [], seenMarker: null, seenMarkers: [], hasUnseenChanges: false },
      })),
      getChanges: jest.fn(async () => ({ ...ok, currentRevision: 0, entries: [] })),
      markSeen: jest.fn(async () => ({ ...ok, seenMarker: null })),
      leave: jest.fn(async () => ({ ...ok, entry: null })),
    },
  };
});


const MARA = { personId: 4021, campus: 'MNL' };
const LINE = 'You have changes here that were not saved';
const plan = fixturePlan({ canEdit: false });
const written = jest.fn(async (_text: string) => undefined);

async function open(canEdit = false, person = MARA) {
  render(
    <ConnectedWorkspace
      plan={fixturePlan({ canEdit })}
      title="Sunday Service"
      sub="Manila"
      songs={{}}
      schedule={{ dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' }}
      clock={{ dateKey: '2026-12-13', minutes: 587 }}
      draftIdentity={person}
    />,
  );
  await act(async () => new Promise((done) => setTimeout(done, 50)));
}

beforeEach(async () => {
  jest.clearAllMocks();
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  Object.assign(navigator, { clipboard: { writeText: written } });
  mockDevice = await openDraftDevice(createFakeIndexedDb());
  await mockDevice.save(MARA, applyDraft(plan, createDraft(plan), { kind: 'set', id: ACT.sermon, field: TITLE_FIELD_KEY, value: 'Sermon part 3' }), 'cards');
});

it('offers the changes as text and sends nothing', async () => {
  await open();
  expect(screen.getByText(LINE)).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: /^(Save|Continue|Edit)$/ })).not.toBeInTheDocument();
  // The runsheet itself shows what is stored.
  expect(screen.getByRole('list', { name: 'Service flow' })).not.toHaveTextContent('Sermon part 3');
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy my changes' })));
  expect(written).toHaveBeenCalledWith(['Changes to Sunday Service that were not saved:', '- Sermon · Title: Sermon part 3'].join('\n'));
  expect(screen.getByRole('button', { name: 'Copied' })).toBeInTheDocument();
  expect(await mockDevice.load(MARA, plan.channelId)).not.toBeNull();
  expect(saveDraft).not.toHaveBeenCalled();
  expect(saveField).not.toHaveBeenCalled();
});

it('gives the text to copy by hand where the browser refuses', async () => {
  written.mockRejectedValueOnce(new Error('denied'));
  await open();
  await act(async () => void fireEvent.click(screen.getByRole('button', { name: 'Copy my changes' })));
  expect((screen.getByRole('textbox') as HTMLTextAreaElement).value).toContain('Title: Sermon part 3');
});

it('deletes them only after asking, for good', async () => {
  await open();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  const ask = screen.getByRole('dialog', { name: 'Delete your unsaved changes?' });
  await act(async () => void fireEvent.click(within(ask).getByRole('button', { name: 'Cancel' })));
  expect(screen.getByText(LINE)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Delete' }));
  await act(async () => void fireEvent.click(within(screen.getByRole('dialog', { name: 'Delete your unsaved changes?' })).getByRole('button', { name: 'Delete' })));
  await waitFor(() => expect(screen.queryByText(LINE)).not.toBeInTheDocument());
  expect(await mockDevice.load(MARA, plan.channelId)).toBeNull();
});

it.each([
  ['a person who may edit, whom the usual question asks', true, MARA],
  ['another person', false, { ...MARA, personId: 5150 }],
])('says nothing to %s', async (_name, canEdit, person) => {
  await open(canEdit, person);
  expect(screen.queryByText(LINE)).not.toBeInTheDocument();
});
