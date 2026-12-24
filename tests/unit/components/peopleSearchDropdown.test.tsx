/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PeopleSearchDropdown } from '@/components/runsheet/PeopleSearchDropdown';
import { searchRockPeople } from '@/server-actions/searchRockPeople';

jest.mock('@/server-actions/searchRockPeople', () => ({ searchRockPeople: jest.fn() }));

const mockSearch = jest.mocked(searchRockPeople);
const person = (id: number) => ({ id, name: `Test Person${id}`, firstName: 'Test', lastName: `Person${id}` });

async function search() {
  const onSelectPerson = jest.fn();
  render(<PeopleSearchDropdown initialValue="Ana Testcruz" onSelectPerson={onSelectPerson} onClose={() => {}} />);
  fireEvent.change(screen.getByRole('textbox'), { target: { value: 'test' } });
  await waitFor(() => expect(mockSearch).toHaveBeenCalledWith('test'));
  await waitFor(() => expect(screen.queryByText(/searching rock/i)).not.toBeInTheDocument());
  return onSelectPerson;
}

describe('PeopleSearchDropdown', () => {
  beforeEach(() => jest.clearAllMocks());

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
});
