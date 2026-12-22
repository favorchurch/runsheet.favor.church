/**
 * @jest-environment jsdom
 */
import { TextEncoder, TextDecoder } from 'util';
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as any;

jest.mock('@/server-actions/v3/internal/planCache', () => ({ invalidatePlanCache: jest.fn() }));
jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockFetch: jest.fn() }));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn() }));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/server-actions/getRockContentChannelOptions');
jest.mock('@/server-actions/rockGetScheduleOptions');
jest.mock('@/server-actions/rockCreateServiceRunsheet');
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));

import React from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  CreateRunsheetForm,
  filterCategoriesForCampuses,
  getNextSunday,
  SINGLE_CAMPUS_SCHEDULE_HINT,
  titleCampusError,
} from '@/components/runsheet/CreateRunsheetForm';
import { getRockContentChannelOptions } from '@/server-actions/getRockContentChannelOptions';
import { rockGetScheduleOptions } from '@/server-actions/rockGetScheduleOptions';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';
import { canSeeRunsheetCategory } from '@/lib/runsheetCampus';

const categories = [
  { id: 10, name: 'MNL | SUNDAY SERVICES' },
  { id: 20, name: 'BNE | SUNDAY SERVICES' },
  { id: 30, name: 'SEL | SUNDAY SERVICES' },
  { id: 590, name: 'MNL | ALL EVENTS' },
];
const ids = (cats: { id: number }[]) => cats.map((c) => c.id);

describe('filterCategoriesForCampuses', () => {
  it('agrees with the server category rule for every scope and name', () => {
    const scopes: (string[] | undefined)[] = [['ALL'], ['MNL'], ['MNL', 'BNE'], [], undefined, ['UNKNOWN']];
    const names = ['MNL | Sunday', 'Brisbane Service', 'Special Services', 'MNL / BNE Joint Night', 'Counsel', 'Vessel'];
    for (const scope of scopes) {
      for (const name of names) {
        const category = { id: 1, name };
        expect(filterCategoriesForCampuses([category], scope).length > 0).toBe(canSeeRunsheetCategory(scope, name));
      }
    }
  });

  it('gives a Global scope every category', () => {
    expect(ids(filterCategoriesForCampuses(categories, ['ALL']))).toEqual([10, 20, 30, 590]);
  });

  it('limits a one-campus scope to that campus', () => {
    expect(ids(filterCategoriesForCampuses(categories, ['BNE']))).toEqual([20]);
  });

  it('fails closed with no campus options for a missing or empty scope', () => {
    expect(filterCategoriesForCampuses(categories, undefined)).toEqual([]);
    expect(filterCategoriesForCampuses(categories, [])).toEqual([]);
  });

  it('reads category campuses on word boundaries, not substrings', () => {
    const lookalikes = [
      { id: 40, name: 'COUNSELING' },
      { id: 41, name: 'VESSEL EVENTS' },
      { id: 42, name: 'BNE | YOUTH' },
    ];
    expect(ids(filterCategoriesForCampuses(lookalikes, ['MNL']))).toEqual([40, 41]);
    expect(ids(filterCategoriesForCampuses(lookalikes, ['SEL']))).toEqual([40, 41]);
  });

  it('rejects categories naming several campuses unless all are authorized', () => {
    const joint = [{ id: 80, name: 'MNL / BNE Joint Night' }, { id: 81, name: 'Special Services' }];
    expect(ids(filterCategoriesForCampuses(joint, ['MNL']))).toEqual([81]);
    expect(ids(filterCategoriesForCampuses(joint, ['ALL']))).toEqual([80, 81]);
    expect(ids(filterCategoriesForCampuses(joint, undefined))).toEqual([]);
  });

  it('keeps only the Grow category for a Grow-only editor, whatever the campus scope', () => {
    expect(ids(filterCategoriesForCampuses(categories, undefined, true))).toEqual([590]);
    expect(ids(filterCategoriesForCampuses(categories, ['BNE'], true))).toEqual([590]);
  });
});

describe('titleCampusError', () => {
  it('allows any campus for a Global scope', () => {
    expect(titleCampusError('SEL Service // August 9, 2026 // 10AM', ['ALL'])).toBeNull();
  });

  it('allows the scoped campus and rejects another', () => {
    expect(titleCampusError('MNL Crowne // August 9, 2026 // 10AM', ['MNL'])).toBeNull();
    expect(titleCampusError('BNE Service // August 9, 2026 // 10AM', ['MNL'])).toMatch(/assigned campus \(MNL\)/);
  });

  it('fails closed for a missing or empty scope', () => {
    expect(titleCampusError('MNL Crowne // August 9, 2026 // 10AM', undefined)).toMatch(/not authorized/);
    expect(titleCampusError('MNL Crowne // August 9, 2026 // 10AM', [])).toMatch(/not authorized/);
  });

  it('rejects unknown and ambiguous campus titles before a network write', () => {
    expect(titleCampusError('Sunday Service // October 4, 2026 // 3PM', ['ALL'])).toMatch(/exactly one campus marker/);
    expect(titleCampusError('MNL / BNE Joint Night // October 4, 2026 // 3PM', ['MNL'])).toMatch(/exactly one campus marker/);
    expect(titleCampusError('MNL / BNE Joint Night // October 4, 2026 // 3PM', ['ALL'])).toMatch(/exactly one campus marker/);
  });

  it('leaves Grow titles to the server for a Grow-only editor', () => {
    expect(titleCampusError('MNL Grow - Build // October 4, 2026 // 3PM', [], true)).toBeNull();
    expect(titleCampusError('MNL Crowne // October 4, 2026 // 3PM', [], true)).toMatch(/not authorized/);
  });
});

describe('CreateRunsheetForm campus options', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (getRockContentChannelOptions as jest.Mock).mockResolvedValue({
      success: true,
      types: [{ id: 13, name: 'Service Runsheet' }],
      categories,
    });
    (rockGetScheduleOptions as jest.Mock).mockResolvedValue({ success: true, schedules: [] });
  });

  async function categoryOptions() {
    await waitFor(() => expect(getRockContentChannelOptions).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByText(/loading/i)).not.toBeInTheDocument());
    const select = document.getElementById('category-select');
    return select ? Array.from(select.querySelectorAll('option')).map((o) => o.textContent) : [];
  }

  it('offers no campus categories when runsheetCampuses is undefined', async () => {
    render(<CreateRunsheetForm />);
    const options = await categoryOptions();
    expect(screen.getByRole('option', { name: /no categories/i })).toBeInTheDocument();
    expect(options.filter((o) => /MNL|BNE|SEL/.test(o || ''))).toEqual([]);
  });

  it('refuses to submit a title for a campus outside a one-campus scope', async () => {
    render(<CreateRunsheetForm runsheetCampuses={['MNL']} />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'MNL | SUNDAY SERVICES' })).toBeInTheDocument());

    // Let the schedule load settle: it resets the session and regenerates the title.
    const titleInput = screen.getByRole('textbox');
    await waitFor(() => expect((titleInput as HTMLInputElement).value).toMatch(/^AM \/\/ .+ \/\/ AM$/));
    await waitFor(() => expect(screen.getAllByRole('combobox')[1]).not.toBeDisabled());
    fireEvent.change(titleInput, { target: { value: 'BNE Service // October 4, 2026 // 10AM' } });
    fireEvent.click(screen.getByRole('button', { name: /save runsheet/i }));

    expect(await screen.findByText(/assigned campus \(MNL\)/)).toBeInTheDocument();
    expect(rockCreateServiceRunsheet).not.toHaveBeenCalled();
  });

  it('offers every campus to a Global user', async () => {
    render(<CreateRunsheetForm runsheetCampuses={['ALL']} />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'SEL | SUNDAY SERVICES' })).toBeInTheDocument());
    expect(screen.getByRole('option', { name: 'BNE | SUNDAY SERVICES' })).toBeInTheDocument();
  });

  it('offers only the scoped campus to a one-campus user', async () => {
    render(<CreateRunsheetForm runsheetCampuses={['BNE']} />);
    await waitFor(() => expect(screen.getByRole('option', { name: 'BNE | SUNDAY SERVICES' })).toBeInTheDocument());
    expect(screen.queryByRole('option', { name: 'MNL | SUNDAY SERVICES' })).not.toBeInTheDocument();
  });
});

describe('CreateRunsheetForm hint for a schedule list with no single campus', () => {
  const SCHEDULE = { id: 564, name: 'MNL Crowne 9AM', categoryId: 417, timeLabel: '9AM' };
  const EMPTY_FOR_CAMPUS = { success: true, schedules: [], emptyReason: 'needs-single-campus' };

  beforeEach(() => {
    jest.clearAllMocks();
    (getRockContentChannelOptions as jest.Mock).mockResolvedValue({
      success: true,
      types: [{ id: 13, name: 'Service Runsheet' }],
      categories,
    });
  });

  async function renderForm() {
    render(<CreateRunsheetForm runsheetCampuses={['MNL', 'BNE']} />);
    await waitFor(() => expect(rockGetScheduleOptions).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }

  it('shows the hint directly under the schedule select, linked with aria-describedby', async () => {
    (rockGetScheduleOptions as jest.Mock).mockResolvedValue(EMPTY_FOR_CAMPUS);
    await renderForm();

    const hint = await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);
    const select = document.getElementById('session-select') as HTMLSelectElement;
    expect(select.nextElementSibling).toBe(hint);
    expect(select.getAttribute('aria-describedby')).toBe(hint.id);
  });

  it('clears the hint when the category changes to one that returns schedules', async () => {
    (rockGetScheduleOptions as jest.Mock).mockImplementation(async (categoryId: number) =>
      categoryId === 10 ? EMPTY_FOR_CAMPUS : { success: true, schedules: [SCHEDULE] },
    );
    await renderForm();
    await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);

    fireEvent.change(document.getElementById('category-select')!, { target: { value: '20' } });

    expect(await screen.findByRole('option', { name: /MNL Crowne 9AM/ })).toBeInTheDocument();
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
    expect(document.getElementById('session-select')).not.toHaveAttribute('aria-describedby');
  });

  it('clears the hint when the date changes to one that returns schedules', async () => {
    const initialDate = getNextSunday();
    (rockGetScheduleOptions as jest.Mock).mockImplementation(async (_categoryId: number, date: string) =>
      date === initialDate ? EMPTY_FOR_CAMPUS : { success: true, schedules: [SCHEDULE] },
    );
    await renderForm();
    await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);

    fireEvent.change(document.getElementById('date-input')!, { target: { value: '2099-01-04' } });

    expect(await screen.findByRole('option', { name: /MNL Crowne 9AM/ })).toBeInTheDocument();
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
  });

  it('hides the hint while the next category loads', async () => {
    let finishLoad: (value: unknown) => void = () => undefined;
    (rockGetScheduleOptions as jest.Mock).mockImplementation((categoryId: number) =>
      categoryId === 10
        ? Promise.resolve(EMPTY_FOR_CAMPUS)
        : new Promise((resolve) => {
            finishLoad = resolve;
          }),
    );
    await renderForm();
    await screen.findByText(SINGLE_CAMPUS_SCHEDULE_HINT);

    fireEvent.change(document.getElementById('category-select')!, { target: { value: '20' } });

    expect(await screen.findByRole('option', { name: 'Loading schedules...' })).toBeInTheDocument();
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();

    await act(async () => finishLoad({ success: true, schedules: [SCHEDULE] }));
    expect(await screen.findByRole('option', { name: /MNL Crowne 9AM/ })).toBeInTheDocument();
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
  });

  it('shows no hint for an empty list without an emptyReason', async () => {
    (rockGetScheduleOptions as jest.Mock).mockResolvedValue({ success: true, schedules: [] });
    await renderForm();

    const select = document.getElementById('session-select') as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.value)).toEqual(['AM', 'PM', 'All Day']);
    expect(screen.queryByText(SINGLE_CAMPUS_SCHEDULE_HINT)).not.toBeInTheDocument();
    expect(select).not.toHaveAttribute('aria-describedby');
  });
});
