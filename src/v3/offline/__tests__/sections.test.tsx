/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { sectionPlan } from '@/v3/sections/fixtures/rows';
import { fixtureActions, fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea, toCachedServicePlan } from '../store';

/* Runsheet 255: the offline view of a runsheet with headings, and of a copy kept before them. */

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));

function open(plan: ServicePlan) {
  const server: OfflineServer = {
    saveField: jest.fn(),
    actions: fixtureActions(plan),
    applyBatch: jest.fn(),
    loadPlan: jest.fn(async () => plan),
  };
  // As the device keeps it. Each row's values are its own objects first, as a plan read from the server has
  // them: the store's copy drops an object it meets twice, which the fixture's headings share.
  const sent: ServicePlan = JSON.parse(JSON.stringify(plan));
  const cached = JSON.parse(JSON.stringify(toCachedServicePlan(sent)));
  render(
    <OfflineWorkspace
      plan={cached}
      title="Sunday Service"
      sub="Sun 13 Dec · Manila"
      identity={{ personId: 4021, campus: 'MNL' }}
      server={server}
      store={new OfflineStore(createMemoryArea())}
      offline
    />,
  );
}

const flow = () => screen.getByRole('list', { name: 'Service flow' });
const row = (title: string) =>
  Array.from(flow().querySelectorAll<HTMLElement>(':scope > li')).find((li) => li.querySelector('.v3-act-title')?.textContent === title)!;

it('shows headings and the right times, and offers the section entries with the sheet\'s Save off', async () => {
  open(sectionPlan('over', { canEdit: true, startMinutes: 8 * 60 }));
  // An editor has no offline strip (runsheet 542, H5).
  expect(screen.queryByText(/Offline\. Showing what was last confirmed at/)).toBeNull();
  expect(row('Fast Songs')).toHaveClass('v3-sec');
  expect(row('Fast Songs').querySelector('.v3-sec-t')).toHaveTextContent('Ends 9:15 AM · 3 min over');
  expect(row('MC1').querySelector('.v3-act-start')).toHaveTextContent('9:15 AM');
  fireEvent.click(within(row('Fast Songs')).getByRole('button', { name: /^Fast Songs/ }));
  fireEvent.click(screen.getByRole('button', { name: 'More actions for Fast Songs' }));
  expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
    'Move up',
    'Move down',
    'Reorder activities',
    'Add above',
    'Add section above',
    'Section timing',
    'Convert to activity',
    'Duplicate',
    'Delete',
  ]);
  fireEvent.click(screen.getByRole('menuitem', { name: 'Section timing' }));
  const sheet = screen.getByRole('dialog', { name: 'Section timing' });
  fireEvent.click(within(sheet).getByRole('button', { name: 'No set time' }));
  expect(within(sheet).getByRole('button', { name: 'Save' })).toBeDisabled();
  expect(sheet).toHaveTextContent('You are offline. Save needs a connection.');
});

it('opens a copy kept before sections, with no heading', async () => {
  open(fixturePlan({ canEdit: true }));
  // An editor has no offline strip (runsheet 542, H5).
  expect(screen.queryByText(/Offline\. Showing what was last confirmed at/)).toBeNull();
  expect(flow().querySelector('.v3-sec')).toBeNull();
  expect(row('Fast Songs').querySelector('.v3-act-start')).toHaveTextContent('9:00 AM');
  expect(screen.getByText('Planned end 10:46 AM')).toBeInTheDocument();
});
