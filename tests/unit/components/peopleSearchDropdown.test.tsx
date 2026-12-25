/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { PeopleSearchDropdown } from '@/components/runsheet/PeopleSearchDropdown';
import { searchRockPeople, type RockPersonSearchResult } from '@/server-actions/searchRockPeople';

jest.mock('@/server-actions/searchRockPeople', () => ({ searchRockPeople: jest.fn() }));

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

function renderDropdown() {
  const onSelectPerson = jest.fn();
  render(<PeopleSearchDropdown initialValue="Ana Testcruz" onSelectPerson={onSelectPerson} onClose={() => {}} />);
  return { input: screen.getByRole('textbox'), onSelectPerson };
}

async function search() {
  const { input, onSelectPerson } = renderDropdown();
  fireEvent.change(input, { target: { value: 'test' } });
  // One tick short of the component's 250ms search delay, then the last tick.
  act(() => {
    jest.advanceTimersByTime(249);
  });
  expect(mockSearch).not.toHaveBeenCalled();
  await act(async () => {
    jest.advanceTimersByTime(1);
  });
  expect(mockSearch).toHaveBeenCalledWith('test');
  expect(screen.queryByText(/searching rock/i)).not.toBeInTheDocument();
  return onSelectPerson;
}

describe('PeopleSearchDropdown', () => {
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
  ])('lists %s answer and keeps the chosen person', async (_label, count) => {
    mockSearch.mockResolvedValue(Array.from({ length: count }, (_, i) => person(i + 1)));
    await search();

    expect(screen.queryAllByText(/^Test Person\d+$/)).toHaveLength(count);
    expect(screen.getByText('Ana Testcruz')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '+ Add "test"' })).toBeInTheDocument();
  });

  it('adds a found person after the chosen one', async () => {
    mockSearch.mockResolvedValue([person(1)]);
    const onSelectPerson = await search();

    fireEvent.mouseDown(screen.getByText('Test Person1'));

    expect(onSelectPerson).toHaveBeenLastCalledWith('Ana Testcruz, Test Person1');
  });

  it.each([
    ['shortened to one character', 't'],
    ['cleared', ''],
  ])('drops the loading line and the late answer when the text is %s', async (_label, shorter) => {
    const answer = pendingAnswer();
    mockSearch.mockReturnValueOnce(answer.promise);
    const { input } = renderDropdown();
    fireEvent.change(input, { target: { value: 'test' } });
    act(() => {
      jest.advanceTimersByTime(250);
    });
    expect(screen.getByText(/searching rock/i)).toBeInTheDocument();

    fireEvent.change(input, { target: { value: shorter } });
    expect(screen.queryByText(/searching rock/i)).not.toBeInTheDocument();

    await act(async () => {
      answer.resolve([person(1)]);
    });
    expect(screen.queryByText('Test Person1')).not.toBeInTheDocument();
    expect(screen.queryByText(/searching rock/i)).not.toBeInTheDocument();
  });

  it('drops the loading line and the late answer when a person is added', async () => {
    const answer = pendingAnswer();
    mockSearch.mockReturnValueOnce(answer.promise);
    const { input, onSelectPerson } = renderDropdown();
    fireEvent.change(input, { target: { value: 'test' } });
    act(() => {
      jest.advanceTimersByTime(250);
    });
    expect(screen.getByText(/searching rock/i)).toBeInTheDocument();

    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSelectPerson).toHaveBeenLastCalledWith('Ana Testcruz, test');
    expect(screen.queryByText(/searching rock/i)).not.toBeInTheDocument();

    await act(async () => {
      answer.resolve([person(1)]);
    });
    expect(screen.queryByText('Test Person1')).not.toBeInTheDocument();
    expect(screen.queryByText(/searching rock/i)).not.toBeInTheDocument();
  });
});
