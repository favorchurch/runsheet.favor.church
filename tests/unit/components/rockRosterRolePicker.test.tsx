/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { rockSyncRosterRole } from '@/server-actions/rockSyncRosterRole';
import { RockRosterRolePicker } from '@/components/runsheet/RockRosterRolePicker';
import { searchRockPeople, type RockPersonSearchResult } from '@/server-actions/searchRockPeople';

jest.mock('@/server-actions/rockSyncRosterRole', () => ({ rockSyncRosterRole: jest.fn() }));
jest.mock('@/server-actions/searchRockPeople', () => ({ searchRockPeople: jest.fn(async () => []) }));

const mockSync = jest.mocked(rockSyncRosterRole);
const mockSearch = jest.mocked(searchRockPeople);
const person = (id: number) => ({ id, name: `Test Person${id}`, firstName: 'Test', lastName: `Person${id}` });

/** A search answer that the test resolves by hand. */
function pendingAnswer() {
  let resolve!: (matches: RockPersonSearchResult[]) => void;
  const promise = new Promise<RockPersonSearchResult[]>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

function renderPicker() {
  render(
    <RockRosterRolePicker
      channelName="MNL Crowne // December 27, 2099 // 3PM"
      roleTitle="Roster: Worship Leaders"
      initialPeople={[{ personId: 99, name: 'Ana Testcruz' }]}
      onSaved={() => {}}
      onClose={() => {}}
    />,
  );
  return screen.getByRole('textbox');
}

const type = (input: HTMLElement, value: string) => fireEvent.change(input, { target: { value } });

/** Lets the component's 250ms search delay pass. */
const passSearchDelay = () =>
  act(async () => {
    jest.advanceTimersByTime(250);
  });

const answer = (pending: ReturnType<typeof pendingAnswer>, matches: RockPersonSearchResult[]) =>
  act(async () => {
    pending.resolve(matches);
  });

describe('RockRosterRolePicker', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSearch.mockReset().mockResolvedValue([]);
    jest.useFakeTimers();
  });
  afterEach(() => {
    jest.useRealTimers();
  });

  it.each([
    ['a campus-limited', 2],
    ['an empty', 0],
    ['a full', 15],
  ])('lists %s search answer and keeps the chosen person', async (_label, count) => {
    mockSearch.mockResolvedValueOnce(Array.from({ length: count }, (_, i) => person(i + 1)));
    const input = renderPicker();

    type(input, 'test');
    await passSearchDelay();
    expect(mockSearch).toHaveBeenCalledWith('test');

    expect(screen.queryAllByRole('button', { name: /^Test Person\d+$/ })).toHaveLength(count);
    expect(screen.queryAllByRole('listitem')).toHaveLength(count);
    expect(screen.getByText('Ana Testcruz')).toBeInTheDocument();
  });

  it('keeps the newer search answer when an older one arrives late', async () => {
    const older = pendingAnswer();
    const newer = pendingAnswer();
    mockSearch.mockReturnValueOnce(older.promise).mockReturnValueOnce(newer.promise);
    const input = renderPicker();

    type(input, 'te');
    await passSearchDelay();
    type(input, 'tes');
    await passSearchDelay();
    expect(mockSearch).toHaveBeenNthCalledWith(1, 'te');
    expect(mockSearch).toHaveBeenNthCalledWith(2, 'tes');

    await answer(newer, [person(2)]);
    await answer(older, [person(1)]);

    expect(screen.getByRole('button', { name: 'Test Person2' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Test Person1' })).not.toBeInTheDocument();
  });

  it('ignores an answer still on its way after a person is added', async () => {
    mockSearch.mockResolvedValueOnce([person(1)]);
    const input = renderPicker();
    type(input, 'test');
    await passSearchDelay();
    expect(screen.getByRole('button', { name: 'Test Person1' })).toBeInTheDocument();

    const late = pendingAnswer();
    mockSearch.mockReturnValueOnce(late.promise);
    type(input, 'tests');
    await passSearchDelay();
    expect(mockSearch).toHaveBeenCalledTimes(2);

    fireEvent.click(screen.getByRole('button', { name: 'Test Person1' }));
    await answer(late, [person(2)]);

    expect(screen.queryByRole('button', { name: 'Test Person2' })).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it('does not run a search still waiting on its delay after a person is added', async () => {
    mockSearch.mockResolvedValueOnce([person(1)]).mockResolvedValueOnce([person(2)]);
    const input = renderPicker();
    type(input, 'test');
    await passSearchDelay();

    type(input, 'tests');
    fireEvent.click(screen.getByRole('button', { name: 'Test Person1' }));
    await passSearchDelay();

    expect(mockSearch).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: 'Test Person2' })).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it.each([
    ['shortened to one character', 't'],
    ['cleared', ''],
  ])('ignores an answer still on its way after the text is %s', async (_label, shorter) => {
    const late = pendingAnswer();
    mockSearch.mockReturnValueOnce(late.promise);
    const input = renderPicker();
    type(input, 'test');
    await passSearchDelay();

    type(input, shorter);
    await answer(late, [person(1)]);

    expect(screen.queryByRole('button', { name: 'Test Person1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('listitem')).not.toBeInTheDocument();
  });

  it.each([
    ['shortened to one character', 't'],
    ['cleared', ''],
  ])('does not run a search still waiting on its delay after the text is %s', async (_label, shorter) => {
    const input = renderPicker();
    type(input, 'test');
    type(input, shorter);
    await passSearchDelay();

    expect(mockSearch).not.toHaveBeenCalled();
  });

  it('writes the remaining people to Rock when one is removed', async () => {
    mockSync.mockResolvedValueOnce({ success: true, people: [{ personId: 20, name: 'Maria Santos' }] });
    const onSaved = jest.fn();

    render(
      <RockRosterRolePicker
        channelName="MNL Crowne // December 27, 2099 // 3PM"
        roleTitle="Roster: Worship Leaders"
        initialPeople={[
          { personId: 10, name: 'Juan Dela Cruz' },
          { personId: 20, name: 'Maria Santos' },
        ]}
        onSaved={onSaved}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /remove Juan Dela Cruz/i }));
    fireEvent.click(screen.getByRole('button', { name: /save to rock/i }));

    await waitFor(() =>
      expect(mockSync).toHaveBeenCalledWith({
        channelName: 'MNL Crowne // December 27, 2099 // 3PM',
        roleTitle: 'Roster: Worship Leaders',
        personIds: [20],
      }),
    );
    expect(onSaved).toHaveBeenCalledWith([{ personId: 20, name: 'Maria Santos' }]);
  });

  it('reverts and shows the error when Rock rejects the write', async () => {
    mockSync.mockResolvedValueOnce({
      success: false,
      people: [],
      error: 'Rock only has 2 slots for this role, but 3 people were assigned.',
    });
    const onSaved = jest.fn();

    render(
      <RockRosterRolePicker
        channelName="MNL Crowne // December 27, 2099 // 3PM"
        roleTitle="Roster: Worship Leaders"
        initialPeople={[{ personId: 10, name: 'Juan Dela Cruz' }]}
        onSaved={onSaved}
        onClose={() => {}}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: /remove Juan Dela Cruz/i }));
    fireEvent.click(screen.getByRole('button', { name: /save to rock/i }));

    await waitFor(() => expect(screen.getByText(/only has 2 slots/i)).toBeInTheDocument());
    expect(onSaved).not.toHaveBeenCalled();
    expect(screen.getByText('Juan Dela Cruz')).toBeInTheDocument();
  });
});
