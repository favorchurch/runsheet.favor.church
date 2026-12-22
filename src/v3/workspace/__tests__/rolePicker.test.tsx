/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { KeyRolePerson } from '@/lib/v3/keyRoles';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { KeyRolesSection } from '../KeyRoles';
import { RolePicker } from '../RolePicker';
import { connectKeyRoleSource } from '../rolePicker/connected';
import { KeyRoleSourceContext, TYPED_ROLE_REFUSAL, type KeyRoleSource } from '../rolePicker/source';

const mockGetTeam = jest.fn();
const mockChange = jest.fn();
const mockDetails = jest.fn();
const mockSaveField = jest.fn();
const mockBulkSave = jest.fn();
jest.mock('@/server-actions/v3/keyRoles/getKeyRoleTeam', () => ({ getKeyRoleTeam: (...a: unknown[]) => mockGetTeam(...a) }));
jest.mock('@/server-actions/v3/keyRoles/changeKeyRole', () => ({ changeKeyRole: (...a: unknown[]) => mockChange(...a) }));
jest.mock('@/server-actions/rockGetRunsheetDetails', () => ({ rockGetRunsheetDetails: (...a: unknown[]) => mockDetails(...a) }));
jest.mock('@/server-actions/v3/plan/saveField', () => ({ saveField: (...a: unknown[]) => mockSaveField(...a) }));
jest.mock('@/server-actions/rockBulkSaveRunsheetItems', () => ({ rockBulkSaveRunsheetItems: (...a: unknown[]) => mockBulkSave(...a) }));
jest.mock('@/server-actions/searchRockPeople', () => ({ searchRockPeople: jest.fn() }));

const ANA = { personId: 1, name: 'Ana Lopez' };
const PAOLO = { personId: 2, name: 'Paolo Reyes' };
const TESS = { personId: 3, name: 'Tess Navarro-Villaseñor' };
const TEAM = [ANA, PAOLO, TESS];
const TEAM_URL = 'https://rock.example.org/GroupScheduler/19095';
const LINKED: PlanKeyRole = { role: 'Worship Leaders', state: 'linked', value: 'Ana Lopez', rosterUrl: TEAM_URL };
const TYPED: PlanKeyRole = { role: 'Worship Leaders', state: 'not-linked', value: 'Dan Whitaker' };

/** Rock with Ana on the role, applying each change. */
function rock(over: Partial<KeyRoleSource> = {}) {
  let on: KeyRolePerson[] = [ANA];
  return {
    readTeam: jest.fn<ReturnType<KeyRoleSource['readTeam']>, [string]>(async (role) => ({ status: 'ok', roleTitle: role, onRole: on, members: TEAM })),
    change: jest.fn<ReturnType<KeyRoleSource['change']>, Parameters<KeyRoleSource['change']>>(async (_role, op, person) => {
      on = op === 'add' ? [...on, person] : on.filter((p) => p.personId !== person.personId);
      return { status: 'saved', people: on };
    }),
    searchPeople: jest.fn(async () => ['Dana Cole']),
    saveTyped: jest.fn<ReturnType<KeyRoleSource['saveTyped']>, Parameters<KeyRoleSource['saveTyped']>>(async (_role, op, name) => ({
      status: 'saved',
      names: op === 'add' ? ['Dan Whitaker', name] : [],
    })),
    ...over,
  };
}

function setup(source: KeyRoleSource, role: PlanKeyRole = LINKED) {
  const onChange = jest.fn();
  render(
    <KeyRoleSourceContext.Provider value={source}>
      <div className="v3">
        <RolePicker role={role} variant="cell" onChange={onChange} />
        <button type="button">Elsewhere</button>
      </div>
    </KeyRoleSourceContext.Provider>,
  );
  return { onChange, cell: screen.getByRole('button', { name: /^Worship Leaders: / }) };
}

async function openPicker(source: KeyRoleSource, role?: PlanKeyRole) {
  const view = setup(source, role);
  await act(async () => fireEvent.click(view.cell));
  const dialog = screen.getByRole('dialog', { name: 'Worship Leaders' });
  return { ...view, dialog, field: within(dialog).getByRole('textbox') };
}
const press = (el: HTMLElement) => act(async () => void fireEvent.click(el));
const type = (field: HTMLElement, value: string) => act(async () => void fireEvent.change(field, { target: { value } }));
const enter = (field: HTMLElement) => act(async () => void fireEvent.keyDown(field, { key: 'Enter' }));

const width = (px: number) => {
  window.matchMedia = ((query: string) => ({
    matches: query.includes('min-width: 600px') && px >= 600,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
};
const realMatchMedia = window.matchMedia;

beforeEach(() => {
  jest.clearAllMocks();
  width(1440);
});
afterAll(() => {
  window.matchMedia = realMatchMedia;
});

describe('role picker on a Rock-linked role', () => {
  it('opens on the field with the people on the role, the rest of the team and the Rock link', async () => {
    const { dialog, field, cell } = await openPicker(rock());
    expect(cell).toHaveAttribute('aria-expanded', 'true');
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('placeholder', 'Add person');
    expect(within(dialog).getByRole('button', { name: 'Remove Ana Lopez from Worship Leaders' })).toBeInTheDocument();
    const team = within(dialog).getByRole('list', { name: 'Worship Leaders team' });
    expect(within(team).getAllByRole('button').map((b) => b.textContent)).toEqual(['Paolo Reyes', 'Tess Navarro-Villaseñor']);
    expect(dialog).toHaveTextContent('Each change saves to the Rock roster.');
    expect(within(dialog).getByRole('link', { name: /^Rock/ })).toHaveAttribute('href', TEAM_URL);
    // No title and nothing to confirm or close with.
    expect(within(dialog).queryByText('Worship Leaders')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: /done|save|cancel|close/i })).not.toBeInTheDocument();
  });

  it('filters while typing, ignoring accents, and Enter adds the top match and stays open', async () => {
    const source = rock();
    const { dialog, field, onChange } = await openPicker(source);
    await type(field, 'villasenor');
    await enter(field);
    expect(source.change).toHaveBeenCalledTimes(1);
    expect(source.change).toHaveBeenCalledWith('Worship Leaders', 'add', TESS);
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Ana Lopez, Tess Navarro-Villaseñor');
    expect(within(dialog).getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
    expect(field).toHaveValue('');
    expect(field).toHaveFocus();
    // A second Enter on the empty field adds nobody.
    await enter(field);
    expect(source.change).toHaveBeenCalledTimes(1);
  });

  it('says saving, then saved and announces it, and Undo takes the change back', async () => {
    let finish = () => undefined as void;
    const source = rock();
    const apply = source.change.getMockImplementation()!;
    source.change.mockImplementationOnce(async (...args) => {
      await new Promise<void>((resolve) => (finish = resolve));
      return apply(...args);
    });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(dialog).toHaveTextContent('Saving to the Rock roster');
    expect(onChange).not.toHaveBeenCalled();
    // One change at a time.
    await press(within(dialog).getByRole('button', { name: 'Tess Navarro-Villaseñor' }));
    expect(source.change).toHaveBeenCalledTimes(1);

    await act(async () => finish());
    expect(dialog).toHaveTextContent('Saved to the Rock roster.');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Paolo Reyes added to Worship Leaders. Saved.');

    await press(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(source.change).toHaveBeenLastCalledWith('Worship Leaders', 'remove', expect.objectContaining(PAOLO));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', 'Ana Lopez');
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('status')).toHaveTextContent('Change undone.');
  });

  it('puts a removed person back with Undo', async () => {
    const source = rock();
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: /^Remove Ana Lopez/ }));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', '');
    await press(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(source.change).toHaveBeenLastCalledWith('Worship Leaders', 'add', expect.objectContaining(ANA));
    expect(onChange).toHaveBeenLastCalledWith('Worship Leaders', 'Ana Lopez');
  });

  it('keeps the value and says so when Rock refuses', async () => {
    const source = rock({ change: jest.fn(async () => ({ status: 'failed' as const, reason: 'rock-error' as const, error: 'Rock did not save this. Nothing changed.' })) });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    const caption = within(dialog).getAllByText('Rock did not save this. Nothing changed.').find((el) => el.tagName === 'P');
    expect(caption).toHaveClass('v3-rp-cap-bad');
    expect(within(dialog).getByRole('status')).toHaveTextContent('Rock did not save this. Nothing changed.');
    expect(onChange).not.toHaveBeenCalled();
    expect(within(dialog).getAllByRole('button', { name: /^Remove / })).toHaveLength(1);
    expect(within(dialog).queryByRole('button', { name: 'Undo' })).not.toBeInTheDocument();
  });

  it('asks Rock what happened when the answer to a change is lost', async () => {
    const source = rock();
    const apply = source.change.getMockImplementation()!;
    source.change.mockImplementationOnce(async (...args) => {
      await apply(...args);
      throw new Error('network');
    });
    const { dialog, onChange } = await openPicker(source);
    await press(within(dialog).getByRole('button', { name: 'Paolo Reyes' }));
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Ana Lopez, Paolo Reyes');

    source.change.mockRejectedValueOnce(new Error('network'));
    await press(within(dialog).getByRole('button', { name: 'Tess Navarro-Villaseñor' }));
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(dialog).toHaveTextContent('Rock did not save this. Nothing changed.');
  });

  it('waits for the team before anyone can be removed, and shows a read that failed', async () => {
    let answer: (team: Awaited<ReturnType<KeyRoleSource['readTeam']>>) => void = () => undefined;
    const source = rock({ readTeam: jest.fn(() => new Promise<Awaited<ReturnType<KeyRoleSource['readTeam']>>>((resolve) => (answer = resolve))) });
    const { dialog } = await openPicker(source);
    expect(dialog).toHaveTextContent('Reading the team from Rock');
    await press(within(dialog).getByRole('button', { name: /^Remove Ana Lopez/ }));
    expect(source.change).not.toHaveBeenCalled();
    expect(source.saveTyped).not.toHaveBeenCalled();
    await act(async () => answer({ status: 'failed', reason: 'rock-error', error: 'Could not read this team from Rock.' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Could not read this team from Rock.');
    expect(dialog).not.toHaveTextContent('Everyone on this team is already on.');
  });

  it('says when no one matches and when everyone is on', async () => {
    const source = rock({ readTeam: jest.fn(async (role) => ({ status: 'ok' as const, roleTitle: role, onRole: [ANA], members: [ANA] })) });
    const { dialog, field } = await openPicker(source);
    expect(dialog).toHaveTextContent('Everyone on this team is already on.');
    await type(field, 'zed');
    expect(dialog).toHaveTextContent('No one on this team matches “zed”.');
    await enter(field);
    expect(source.change).not.toHaveBeenCalled();
  });
});

describe('closing the role picker', () => {
  const closed = () => expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

  it('closes on Back, staying on the page, with focus on the cell', async () => {
    const { cell } = await openPicker(rock());
    const here = window.location.href;
    act(() => window.history.back());
    await waitFor(closed);
    expect(window.location.href).toBe(here);
    expect(cell).toHaveFocus();
  });

  it('closes on Escape and on its cell, with focus on the cell', async () => {
    const { cell, field } = await openPicker(rock());
    const under = jest.fn();
    document.addEventListener('keydown', under);
    fireEvent.keyDown(field, { key: 'Escape' });
    document.removeEventListener('keydown', under);
    closed();
    expect(under).not.toHaveBeenCalled();
    expect(cell).toHaveFocus();

    await press(cell);
    await press(cell);
    closed();
    expect(cell).toHaveFocus();
  });

  it('closes on an outside press and leaves focus where the press put it', async () => {
    const { cell } = await openPicker(rock());
    fireEvent.mouseDown(document.body);
    closed();
    await waitFor(() => expect(cell).toHaveFocus());

    await press(cell);
    const other = screen.getByRole('button', { name: 'Elsewhere' });
    fireEvent.mouseDown(other);
    other.focus();
    await act(async () => new Promise((resolve) => setTimeout(resolve, 5)));
    closed();
    expect(other).toHaveFocus();
  });

  it('is a titled sheet with a scrim that closes it under 600px', async () => {
    width(390);
    const { cell, dialog } = await openPicker(rock());
    expect(dialog).toHaveClass('v3-sheet');
    expect(within(dialog).getByText('Worship Leaders')).toBeInTheDocument();
    expect(parseFloat(dialog.style.maxHeight)).toBeLessThan(window.innerHeight * 0.6);
    fireEvent.click(document.querySelector('.v3-scrim')!);
    closed();
    expect(cell).toHaveFocus();
  });
});

describe('role picker on a role Rock does not roster', () => {
  it('suggests names from two letters and saves a typed name on the runsheet only', async () => {
    const source = rock();
    const { dialog, field, onChange } = await openPicker(source, TYPED);
    expect(source.readTeam).not.toHaveBeenCalled();
    expect(field).toHaveAttribute('placeholder', 'Type a name');
    expect(dialog).toHaveTextContent('Saved on the runsheet only.');
    await type(field, 'D');
    expect(within(dialog).queryByRole('button', { name: /^Add/ })).not.toBeInTheDocument();
    await type(field, 'Dana');
    expect(within(dialog).getByRole('button', { name: 'Add “Dana”' })).toBeInTheDocument();
    expect(await within(dialog).findByRole('button', { name: 'Dana Cole' })).toBeInTheDocument();
    await press(within(dialog).getByRole('button', { name: 'Add “Dana”' }));
    expect(source.saveTyped).toHaveBeenCalledWith('Worship Leaders', 'add', 'Dana');
    expect(source.change).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalledWith('Worship Leaders', 'Dan Whitaker, Dana');
    await press(within(dialog).getByRole('button', { name: 'Undo' }));
    expect(source.saveTyped).toHaveBeenLastCalledWith('Worship Leaders', 'remove', 'Dana');
  });

  it('turns to typed names when Rock answers that the role is not linked', async () => {
    const source = rock({ readTeam: jest.fn(async () => ({ status: 'unlinked' as const })) });
    const { field } = await openPicker(source);
    expect(field).toHaveAttribute('placeholder', 'Type a name');
  });
});

describe('who gets a picker', () => {
  const roles = (over: Partial<Parameters<typeof KeyRolesSection>[0]>) =>
    render(<KeyRolesSection roles={[LINKED]} canEdit offline={false} onChangeRole={jest.fn()} {...over} />);

  it('is an editor, online, with a roster that can be read', () => {
    roles({});
    expect(screen.getByRole('button', { name: 'Worship Leaders: Ana Lopez. Change' })).toBeInTheDocument();
  });

  it.each([
    ['a viewer, or a running service with Edit off', { canEdit: false }],
    ['offline', { offline: true }],
    ['an unreadable roster', { roles: [{ ...LINKED, state: 'unavailable' as const }] }],
  ])('is plain text for %s', (_who, over) => {
    roles(over);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(screen.getByText('Ana Lopez')).toBeInTheDocument();
  });
});

describe('the connected source', () => {
  const source = connectKeyRoleSource(2291);
  const PERSON_COLUMN = { id: 7, key: 'PLATFORM', name: 'Platform', fieldTypeId: 18 };
  const sheet = (items: unknown[]) => mockDetails.mockResolvedValue({ success: true, data: { columns: [PERSON_COLUMN], items } });

  it('reads and changes a role by its runsheet title', async () => {
    await source.readTeam('Security Lead');
    expect(mockGetTeam).toHaveBeenCalledWith({ channelId: 2291, roleTitle: 'Roster: Security Lead' });
    await source.change('Security Lead', 'remove', PAOLO);
    expect(mockChange).toHaveBeenCalledWith({ channelId: 2291, roleTitle: 'Roster: Security Lead', op: 'remove', personId: 2 });
  });

  it('adds a typed name to what the runsheet holds now', async () => {
    sheet([{ id: 55, title: 'Roster: Security Lead', attributeValues: { PLATFORM: 'Bea Cruz' } }]);
    mockSaveField.mockResolvedValue({ status: 'saved' });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual({ status: 'saved', names: ['Bea Cruz', 'Dana Cole'] });
    expect(mockSaveField).toHaveBeenCalledWith({ channelId: 2291, itemId: 55, field: 'PLATFORM', baseValue: 'Bea Cruz', value: 'Bea Cruz, Dana Cole' });
    expect(mockBulkSave).not.toHaveBeenCalled();
  });

  it('creates the role row the first time, in role order', async () => {
    sheet([]);
    mockBulkSave.mockResolvedValue({ success: true });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual({ status: 'saved', names: ['Dana Cole'] });
    expect(mockBulkSave).toHaveBeenCalledWith(
      2291,
      [expect.objectContaining({ isNew: true, title: 'Roster: Security Lead', order: -91, attributeValues: { PLATFORM: 'Dana Cole' } })],
      [],
    );
  });

  it('reports a conflict, a failed create and an unreadable runsheet as nothing saved', async () => {
    const refused = { status: 'failed', error: TYPED_ROLE_REFUSAL };
    sheet([{ id: 55, title: 'Roster: Security Lead', attributeValues: {} }]);
    mockSaveField.mockResolvedValue({ status: 'conflict' });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(refused);
    sheet([]);
    mockBulkSave.mockResolvedValue({ success: false });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(refused);
    mockDetails.mockResolvedValue({ success: false });
    await expect(source.saveTyped('Security Lead', 'add', 'Dana Cole')).resolves.toEqual(refused);
  });
});
