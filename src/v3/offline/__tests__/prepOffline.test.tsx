/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflinePage } from '../OfflinePage';
import { createMemoryArea, getOfflineStore, OfflineStore } from '../store';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('../styles', () => ({}));
jest.mock('../store', () => ({ ...jest.requireActual('../store'), getOfflineStore: jest.fn() }));
jest.mock('@/server-actions/v3/plan/activities', () => ({}));

/* Issue 543: a runsheet kept on the device says when prep starts, and cannot change it. */

it('shows the prep start as plain text on the offline page, also for someone who may edit', async () => {
  const person = { personId: 4021, campus: 'MNL' };
  const plan = fixturePlan({ canEdit: true, name: 'MNL Sunday Service // December 13, 2026 // 9AM' });
  const store = new OfflineStore(createMemoryArea());
  await store.ensureIdentity(person.personId);
  await store.savePlan(person, { channelId: plan.channelId, plan, title: 'Sunday Service', sub: 'Manila', songs: {}, confirmedAt: plan.loadedAt });
  jest.mocked(getOfflineStore).mockResolvedValue(store);
  window.history.replaceState(null, '', `/services/${plan.channelId}`);
  render(<OfflinePage />);
  await screen.findByRole('list', { name: 'Service flow' });
  expect(document.querySelector('.v3-prep')).toBeNull();
  expect(document.querySelector('.v3-prep-pencil')).toBeNull();
  expect(document.querySelector('.v3-prep-b')).toBeNull();
});
