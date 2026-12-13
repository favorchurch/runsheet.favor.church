/**
 * @jest-environment jsdom
 */
import { TextEncoder, TextDecoder } from 'util';
global.TextEncoder = TextEncoder;
global.TextDecoder = TextDecoder as any;

jest.mock('@auth0/nextjs-auth0', () => ({ getSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/server-actions/internal/rockFetch', () => ({ rockFetch: jest.fn() }));
jest.mock('@/auth0-hooks/server/assertAuthenticated', () => ({ assertAuthenticated: jest.fn() }));
jest.mock('@/auth0-hooks/server/getServerSession', () => ({ getServerSession: jest.fn().mockResolvedValue(null) }));
jest.mock('@/auth0-hooks/server/getRockSession', () => ({ getRockSession: jest.fn().mockResolvedValue({}) }));
jest.mock('@/server-actions/getRockContentChannelOptions');
jest.mock('@/server-actions/rockGetScheduleOptions');
jest.mock('@/server-actions/rockGetAvailableRunsheetChannels');
jest.mock('@/server-actions/rockCreateServiceRunsheet');
jest.mock('react-hot-toast', () => ({ success: jest.fn(), error: jest.fn() }));

import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import '@testing-library/jest-dom';
import {
  CreateRunsheetForm,
  filterCategoriesForCampuses,
  titleCampusError,
} from '@/components/runsheet/CreateRunsheetForm';
import { CreateRunsheetPanel } from '@/components/runsheet/CreateOneOffRunsheetForm';
import { planOneOffSessions } from '@/lib/oneOffRunsheet';
import { matchRockSchedule } from '@/lib/rockServiceSchedule';
import { getRunsheetKind } from '@/lib/runsheetKind';
import { getRockContentChannelOptions } from '@/server-actions/getRockContentChannelOptions';
import { rockFindRunsheetChannelsByDate } from '@/server-actions/rockGetAvailableRunsheetChannels';
import { rockGetScheduleOptions } from '@/server-actions/rockGetScheduleOptions';
import { rockCreateServiceRunsheet } from '@/server-actions/rockCreateServiceRunsheet';

const categories = [
  { id: 10, name: 'MNL | SUNDAY SERVICES' },
  { id: 20, name: 'BNE | SUNDAY SERVICES' },
  { id: 30, name: 'SEL | SUNDAY SERVICES' },
  { id: 590, name: 'MNL | ALL EVENTS' },
];
const ids = (cats: { id: number }[]) => cats.map((c) => c.id);

describe('filterCategoriesForCampuses', () => {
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

  it('finds accessible one-off sessions by campus and date and opens without creating', async () => {
    const onOpenExisting = jest.fn();
    const existingChannels = [
      { id: 101, name: 'MNL Winter Program // December 15, 2030 // 11AM', time: '11AM' },
      { id: 102, name: 'MNL Winter Program // December 15, 2030 // 4PM', time: '4PM' },
      { id: 103, name: 'BNE Winter Program // December 15, 2030 // 4PM', time: '4PM' },
      { id: 104, name: 'MNL Winter Program // December 16, 2030 // 4PM', time: '4PM' },
    ];
    render(<CreateRunsheetForm runsheetCampuses={['ALL']} existingChannels={existingChannels} onOpenExisting={onOpenExisting} />);

    fireEvent.change(await screen.findByLabelText('Date'), { target: { value: '2030-12-15' } });
    expect(screen.getByRole('button', { name: /open mnl winter program.*11am/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /open mnl winter program.*4pm/i })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /open bne winter program/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /open.*december 16/i })).not.toBeInTheDocument();

    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'WINTER PROGRAM // DECEMBER 15, 2030 // 4PM' } });
    expect(fireEvent.keyDown(search, { key: 'Enter' })).toBe(false);
    expect(screen.queryByRole('button', { name: /open mnl winter program.*11am/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /open mnl winter program.*4pm/i }));
    expect(onOpenExisting).toHaveBeenCalledWith(102);
    expect(rockCreateServiceRunsheet).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getAllByRole('combobox')[1]).not.toBeDisabled());
  });

  it('suggests confirmed Rock sessions for the selected campus and date without writing', async () => {
    const date = '2030-12-15';
    const onOpenExisting = jest.fn();
    const name = 'MNL Winter Program // December 15, 2030 // 11AM';
    (rockGetScheduleOptions as jest.Mock).mockImplementation(async (category: number, day: string) => ({
      success: true,
      schedules: category === 590 && day === date ? [
        { id: 5, name: 'MNL Winter Program 11AM', categoryId: 481, timeLabel: '11AM', confirmedOccurrence: { date, time: '11AM' } },
        { id: 6, name: 'MNL Winter Program 4PM', categoryId: 481, timeLabel: '4PM', confirmedOccurrence: { date, time: '4PM' } },
        { id: 7, name: 'BNE Winter Program', categoryId: 481, timeLabel: '9AM', confirmedOccurrence: { date, time: '9AM' } },
        { id: 8, name: 'MNL Other Day', categoryId: 481, timeLabel: '2PM' },
      ] : [],
    }));
    render(<CreateRunsheetForm runsheetCampuses={['ALL']} existingChannels={[{ id: 101, name, time: '11AM' }]} onOpenExisting={onOpenExisting} />);
    expect(screen.queryByRole('region', { name: 'Rock event suggestions' })).not.toBeInTheDocument();
    fireEvent.change(await screen.findByLabelText('Category'), { target: { value: '590' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });

    const box = within(screen.getByRole('region', { name: 'Rock event suggestions' }));
    fireEvent.click(await box.findByRole('button', { name: 'Open runsheet for MNL Winter Program 11AM · 11AM' }));
    expect(onOpenExisting).toHaveBeenCalledWith(101);
    expect(box.queryByRole('button', { name: /BNE|Other Day/ })).not.toBeInTheDocument();
    const search = box.getByRole('searchbox');
    fireEvent.change(search, { target: { value: '4PM' } });
    expect(box.queryByRole('button', { name: /11AM/ })).not.toBeInTheDocument();
    fireEvent.click(box.getByRole('button', { name: /Select.*4PM/ }));
    expect(screen.getByLabelText('Runsheet Title')).toHaveValue('MNL Winter Program // December 15, 2030 // 4PM');
    expect(rockCreateServiceRunsheet).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: '2030-12-16' } });
    expect(box.queryByRole('button', { name: /4PM/ })).not.toBeInTheDocument();
    await box.findByText(/No confirmed matches shown/);
  });

  it('uses the authorized archive rather than the picker and honors the confirmed time for an unmarked Rock event', async () => {
    const date = '2020-12-15';
    const name = 'MNL Winter Program // December 15, 2020 // 4PM';
    const onOpenExisting = jest.fn();
    (rockFindRunsheetChannelsByDate as jest.Mock).mockResolvedValue({ success: true, channels: [{ id: 89, name, time: '4PM' }] });
    (rockGetScheduleOptions as jest.Mock).mockImplementation(async (category: number, day: string) => ({
      success: true,
      schedules: category === 590 && day === date ? [
        { id: 6, name: 'Winter Program 11AM', categoryId: 481, timeLabel: '11AM', confirmedOccurrence: { date, time: '4PM' } },
      ] : [],
    }));
    render(<CreateRunsheetForm runsheetCampuses={['MNL']} lookupDateScoped onOpenExisting={onOpenExisting} />);
    fireEvent.change(await screen.findByLabelText('Category'), { target: { value: '590' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });
    await waitFor(() => expect(rockFindRunsheetChannelsByDate).toHaveBeenCalledWith(date, 'MNL'));
    const box = within(screen.getByRole('region', { name: 'Rock event suggestions' }));
    fireEvent.click(await box.findByRole('button', { name: 'Open runsheet for Winter Program 11AM · 4PM' }));
    expect(onOpenExisting).toHaveBeenCalledWith(89);
    expect(screen.getByLabelText('Runsheet Title')).toHaveValue(name);
    expect(rockCreateServiceRunsheet).not.toHaveBeenCalled();
  });

  it.each([
    ['date-wide', /Create runsheets for all 2 sessions on this date/, ['December 15, 2030 // 2PM', 'December 15, 2030 // 4PM']],
    ['upcoming', /Also create runsheets for upcoming sessions/, ['December 15, 2030 // 2PM', 'December 22, 2030 // 3PM']],
  ])('uses confirmed campus and time in the %s event batch', async (_mode, checkbox, targets) => {
    const date = '2030-12-15';
    (rockGetScheduleOptions as jest.Mock).mockImplementation(async (category: number, day: string) => ({
      success: true,
      schedules: category === 590 && day === date ? [
        { id: 6, name: 'Winter Program 11AM', categoryId: 481, timeLabel: '11AM',
          confirmedOccurrence: { date, time: '2PM' },
          upcomingOccurrences: [{ date, time: '2PM' }, { date: '2030-12-22', time: '3PM' }] },
        { id: 7, name: 'Winter Program 12PM', categoryId: 481, timeLabel: '12PM',
          confirmedOccurrence: { date, time: '4PM' }, upcomingOccurrences: [{ date, time: '4PM' }] },
      ] : [],
    }));
    jest.mocked(rockCreateServiceRunsheet).mockResolvedValue({ success: true, id: 91 });
    render(<CreateRunsheetForm runsheetCampuses={['MNL']} />);
    fireEvent.change(await screen.findByLabelText('Category'), { target: { value: '590' } });
    fireEvent.change(screen.getByLabelText('Date'), { target: { value: date } });
    fireEvent.click(await screen.findByLabelText(checkbox));
    fireEvent.click(screen.getByRole('button', { name: /Create All \(2\) Runsheets/ }));
    await waitFor(() => expect(rockCreateServiceRunsheet).toHaveBeenCalledTimes(2));
    expect(jest.mocked(rockCreateServiceRunsheet).mock.calls.map(([title]) => title))
      .toEqual(targets.map((target) => `MNL Winter Program // ${target}`));
  });

  it('does not submit a duplicate of a visible runsheet even when search hides other matches', async () => {
    const onOpenExisting = jest.fn();
    const existingName = 'MNL Winter Program // December 15, 2030 // 11AM';
    render(
      <CreateRunsheetForm
        runsheetCampuses={['MNL']}
        existingChannels={[{ id: 101, name: existingName, time: '11AM' }]}
        onOpenExisting={onOpenExisting}
      />,
    );

    const title = await screen.findByRole('textbox');
    await waitFor(() => expect((title as HTMLInputElement).value).toMatch(/^AM \/\/ .+ \/\/ AM$/));
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'something unrelated' } });
    fireEvent.change(title, { target: { value: '  mnl winter program// december 15, 2030 // 11am ' } });

    expect(screen.getByText('This runsheet already exists.')).toBeInTheDocument();
    const save = screen.getByRole('button', { name: 'Save Runsheet' });
    expect(save).toBeDisabled();
    fireEvent.submit(save.closest('form')!);
    expect(rockCreateServiceRunsheet).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: `Open ${existingName}` }));
    expect(onOpenExisting).toHaveBeenCalledWith(101);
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

  it('starts on the unchanged scheduled workflow and hides one-off creation for Grow-only editors', async () => {
    render(<CreateRunsheetPanel runsheetCampuses={['MNL']} growOnly />);
    expect(await screen.findByRole('heading', { name: 'Create New Runsheet' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'One-off event' })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getAllByRole('combobox')[1]).not.toBeDisabled());
  });

  async function fillOneOffPanel(callbacks: { onOpenExisting?: (id: number) => void; onOneOffSessionsCreated?: () => void; existingChannels?: Array<{ id: number; name: string; time: string }> } = {}) {
    render(<CreateRunsheetPanel runsheetCampuses={['MNL']} {...callbacks} />);
    expect(screen.getByRole('button', { name: 'Rock schedule' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'One-off event' }));
    expect(screen.queryByRole('option', { name: /Brisbane/i })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Event name'), { target: { value: 'Winter Workshop' } });
    fireEvent.change(screen.getByLabelText('Event date'), { target: { value: '2030-12-13' } });
    fireEvent.change(screen.getByLabelText('Session 1 start time'), { target: { value: '11:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Add another session' }));
  }

  const firstTitle = 'MNL Winter Workshop [One-off event] // December 13, 2030 // 11AM';
  const secondTitle = 'MNL Winter Workshop [One-off event] // December 13, 2030 // 4PM';

  it('creates sessions on any date and reuses successful title matches when retrying a partial result', async () => {
    const onOpenExisting = jest.fn();
    const onOneOffSessionsCreated = jest.fn();
    const create = jest.mocked(rockCreateServiceRunsheet);
    create.mockResolvedValueOnce({ success: true, id: 101 })
      .mockRejectedValueOnce(new Error('synthetic timeout'))
      .mockResolvedValueOnce({ success: true, id: 101, skipped: true })
      .mockResolvedValueOnce({ success: true, id: 102 });

    await fillOneOffPanel({ onOpenExisting, onOneOffSessionsCreated });
    fireEvent.change(screen.getByLabelText('Session 2 start time'), { target: { value: '16:00' } });
    const submit = screen.getByRole('button', { name: 'Create or reuse runsheets' });
    fireEvent.click(submit);
    expect(screen.getByRole('button', { name: 'Rock schedule' })).toBeDisabled();
    fireEvent.submit(submit.closest('form')!);
    expect(await screen.findByText(/some sessions could not be saved/i)).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(2);
    expect(create).toHaveBeenNthCalledWith(1, firstTitle, 13, undefined, { skipIfExists: true });
    expect(create).toHaveBeenNthCalledWith(2, secondTitle, 13, undefined, { skipIfExists: true });

    fireEvent.click(submit);
    const results = await screen.findByRole('region', { name: 'Session results' });
    expect(within(results).getByText('Already exists (setup not checked):')).toBeInTheDocument();
    expect(within(results).getByText('Created:')).toBeInTheDocument();
    expect(create).toHaveBeenCalledTimes(4);
    expect(create).toHaveBeenNthCalledWith(3, firstTitle, 13, undefined, { skipIfExists: true });
    expect(create).toHaveBeenNthCalledWith(4, secondTitle, 13, undefined, { skipIfExists: true });
    expect(onOneOffSessionsCreated).toHaveBeenCalledTimes(2);
    fireEvent.click(within(results).getByRole('button', { name: `Open ${secondTitle}` }));
    expect(onOpenExisting).toHaveBeenCalledWith(102);
  });

  it('does not report a stale picker ID as reused if the channel was deleted', async () => {
    const onOpenExisting = jest.fn();
    await fillOneOffPanel({ onOpenExisting, existingChannels: [{ id: 40, name: firstTitle, time: '11AM' }] });
    fireEvent.change(screen.getByLabelText('Session 2 start time'), { target: { value: '16:00' } });
    jest.mocked(rockCreateServiceRunsheet).mockResolvedValueOnce({ success: true, id: 101 })
      .mockResolvedValueOnce({ success: true, id: 102 });
    fireEvent.click(screen.getByRole('button', { name: 'Create or reuse runsheets' }));
    const results = await screen.findByRole('region', { name: 'Session results' });
    expect(rockCreateServiceRunsheet).toHaveBeenNthCalledWith(1, firstTitle, 13, undefined, { skipIfExists: true });
    fireEvent.click(within(results).getByRole('button', { name: `Open ${firstTitle}` }));
    expect(onOpenExisting).toHaveBeenCalledWith(101);
    expect(onOpenExisting).not.toHaveBeenCalledWith(40);
  });

  it('opens a persisted session without treating unconfirmed setup as a clean save', async () => {
    const onOpenExisting = jest.fn();
    jest.mocked(rockCreateServiceRunsheet)
      .mockResolvedValueOnce({ success: true, id: 101, setupUnconfirmed: true })
      .mockResolvedValueOnce({ success: true, id: 102, skipped: true });

    await fillOneOffPanel({ onOpenExisting });
    fireEvent.change(screen.getByLabelText('Session 2 start time'), { target: { value: '16:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create or reuse runsheets' }));

    const results = await screen.findByRole('region', { name: 'Session results' });
    expect(within(results).getByText('Created, setup unconfirmed:')).toBeInTheDocument();
    expect(within(results).getByText('Already exists (setup not checked):')).toBeInTheDocument();
    expect(within(results).queryByText('Created:')).not.toBeInTheDocument();
    fireEvent.click(within(results).getByRole('button', { name: `Open ${firstTitle}` }));
    expect(onOpenExisting).toHaveBeenCalledWith(101);
  });

  it('validates the entire generated Rock title against the 100-character limit', () => {
    const seed = planOneOffSessions('A', 'MNL', '2030-12-13', ['11:00', '16:45']).sessions!;
    const overhead = Math.max(...seed.map(({ title }) => title.length)) - 1;
    const maxName = 'A'.repeat(100 - overhead);
    const atLimit = planOneOffSessions(maxName, 'MNL', '2030-12-13', ['11:00', '16:45']).sessions!;
    expect(Math.max(...atLimit.map(({ title }) => title.length))).toBe(100);
    expect(atLimit[1].title).toContain(maxName);
    expect(planOneOffSessions(maxName + 'A', 'MNL', '2030-12-13', ['11:00', '16:45']).error)
      .toBe(`Shorten the event name to ${maxName.length} characters or fewer for these sessions.`);
  });

  it('rejects duplicate times without calling the Rock creator', async () => {
    await fillOneOffPanel();
    fireEvent.change(screen.getByLabelText('Session 2 start time'), { target: { value: '11:00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Create or reuse runsheets' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Each session needs a different start time.');
    expect(rockCreateServiceRunsheet).not.toHaveBeenCalled();
  });

  it('rejects impossible dates and time values, and labels local midnight and noon correctly', () => {
    expect(planOneOffSessions('Winter Workshop', 'MNL', '2030-02-31', ['11:00'])).toHaveProperty('error');
    expect(planOneOffSessions('Winter Workshop', 'MNL', '2030-12-13', ['25:30'])).toHaveProperty('error');
    expect(planOneOffSessions('Brisbane Launch', 'MNL', '2030-12-13', ['11:00'])).toHaveProperty('error');
    expect(planOneOffSessions('Winter Workshop', 'MNL', '2030-12-13', ['12:00', '00:00']).sessions).toEqual([
      { time: '00:00', title: 'MNL Winter Workshop [One-off event] // December 13, 2030 // 12AM' },
      { time: '12:00', title: 'MNL Winter Workshop [One-off event] // December 13, 2030 // 12PM' },
    ]);
  });

  it('does not infer a Rock roster for a standalone one-off, even on a Sunday', () => {
    const sunday = '2030-12-15';
    const standalone = planOneOffSessions('Winter Workshop', 'MNL', sunday, ['11:00']).sessions![0].title;
    const regular = 'MNL Winter Workshop // December 15, 2030 // 11AM';
    const schedules = [
      { scheduleId: 120, name: 'MNL Winter Workshop 11AM' },
      { scheduleId: 121, name: 'MNL Winter Workshop [One-off event] 11AM' },
    ];
    expect(matchRockSchedule(standalone, schedules)).toBeNull();
    expect(matchRockSchedule(regular, schedules)).toEqual({ scheduleId: 120, isoDate: sunday });
    expect(getRunsheetKind(standalone)).toBe('other');
    expect(getRunsheetKind(regular)).toBe('sunday');
  });
});
