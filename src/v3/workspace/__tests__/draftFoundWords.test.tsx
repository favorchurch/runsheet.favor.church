/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import { openDraftDevice, type DraftDevice } from '@/v3/draft/device/store';
import { compactTime } from '@/v3/draft/ui/words';
import { createDraft, recordField } from '@/v3/offline/draft';
import { createFakeIndexedDb } from '@/v3/offline/__fixtures__/fakeIndexedDb';
import { createMemoryArea, OfflineStore, toCachedServicePlan } from '@/v3/offline/store';
import { saveUnsaved, unsavedKey, type UnsavedEdit } from '@/v3/sync/unsavedStore';
import { openEditorOn, PERSON, Screen, type, world, type World } from '../__fixtures__/cardsDraft';
import { ACT } from '../fixtures/data';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/* Runsheet 542: what "Pick up your unsaved changes?" says of when the changes were typed. */

// Loaded when called: with the change's source taken away, a test then fails as a test, not as a file that cannot load.
const legacyChanges = (...args: Parameters<typeof import('@/v3/draft/legacy').legacyChanges>) =>
  jest.requireActual<typeof import('@/v3/draft/legacy')>('@/v3/draft/legacy').legacyChanges(...args);

beforeEach(() => {
  window.localStorage.clear();
  window.history.replaceState(null, '', '/');
});

const words = async () => (await screen.findByRole('dialog', { name: 'Pick up your unsaved changes?' })).textContent!;
const dayMonth = (at: string) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
const found = (at: string) => `not saved. Found on ${dayMonth(at)} at ${compactTime(Date.parse(at))}, typed earlier.`;
const TEXT: UnsavedEdit = { itemId: ACT.mc2, field: 'ACTIVITYTITLE', value: 'MC2 and offering', base: 'MC2' };

/** A workspace over what the older version left: unconfirmed texts, and offline changes made at `offlineAt`. */
async function older({ texts = [], offlineAt }: { texts?: UnsavedEdit[]; offlineAt?: string }) {
  const device = await openDraftDevice(createFakeIndexedDb());
  const w = world({ identity: true, device });
  const store = new OfflineStore(createMemoryArea());
  await store.ensureIdentity(PERSON.personId);
  if (offlineAt) {
    const offline = createDraft(PERSON, w.plan.channelId, toCachedServicePlan(w.plan));
    const changed = recordField(offline, { itemId: ACT.sermon, field: 'ACTIVITYTITLE', value: 'Sermon part 3', loaded: 'Sermon' });
    await store.saveDraft({ ...changed, updatedAt: offlineAt });
  }
  saveUnsaved(window.localStorage, unsavedKey(PERSON.personId, w.plan.channelId), texts);
  w.host.legacy = legacyChanges(
    async () => store,
    () => window.localStorage,
  );
  return { w, device };
}

/** The dialog on a first visit and again after a reload. */
async function twice(w: World, device: DraftDevice) {
  render(<Screen world={w} />);
  const first = await words();
  const record = (await device.load(PERSON, w.plan.channelId))!;
  cleanup();
  render(<Screen world={w} />);
  expect(await words()).toBe(first);
  return { said: first, record };
}

const yesterday = () => new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

it('says when texts were found, and that they were typed earlier', async () => {
  const { w, device } = await older({ texts: [TEXT] });
  const { said, record } = await twice(w, device);
  expect(said).toContain(`1 change to this runsheet was ${found(record.updatedAt)}`);
  expect(said).not.toContain(' from ');
});

it('says the same when texts come with offline changes that have a time', async () => {
  const { w, device } = await older({ texts: [TEXT], offlineAt: yesterday() });
  const { said, record } = await twice(w, device);
  expect(said).toContain(`2 changes to this runsheet were ${found(record.updatedAt)}`);
  expect(said).not.toContain(' from ');
});

it('keeps their own time for offline changes alone', async () => {
  const at = yesterday();
  const { w, device } = await older({ offlineAt: at });
  const { said } = await twice(w, device);
  expect(said).toContain(`1 change to this runsheet from ${compactTime(Date.parse(at))} on ${dayMonth(at)} was not saved.`);
  expect(said).not.toContain('typed earlier');
});

it('keeps the stamped sentence for a normal draft', async () => {
  const device = await openDraftDevice(createFakeIndexedDb());
  const w = world({ identity: true, device });
  render(<Screen world={w} />);
  await act(() => new Promise((resolve) => setTimeout(resolve, 40)));
  openEditorOn('MC2');
  type('Title', 'MC2 and offering');
  await waitFor(async () => expect(await device.load(PERSON, w.plan.channelId)).not.toBeNull());
  cleanup();
  const { said, record } = await twice(w, device);
  expect(said).toContain(`1 change to MC2 from ${compactTime(Date.parse(record.updatedAt))} today was not saved.`);
  expect(said).not.toContain('typed earlier');
});
