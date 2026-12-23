/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { useState } from 'react';
import type { KeyRolePerson } from '@/lib/v3/keyRoles';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { keyRolePhotoPath } from '@/lib/v3/roster/viewer/viewerRules';
import { KeyRolesSection } from '../KeyRoles';
import { KeyRolesStrip } from '../KeyRolesStrip';
import { KeyRoleSourceContext, type KeyRoleSource } from '../rolePicker/source';

const MARA = { personId: 1, name: 'Mara Santos', initials: 'MS', hasPhoto: true };
const PAOLO = { personId: 2, name: 'Paolo Reyes', initials: 'PR', hasPhoto: true };
const TESS = { personId: 3, name: 'Tess Navarro-Villaseñor', initials: 'TN', hasPhoto: false };

const WORSHIP: PlanKeyRole = { role: 'Worship Leaders', state: 'linked', value: 'Mara Santos, Paolo Reyes', people: [MARA, PAOLO] };
const HOST: PlanKeyRole = { role: 'Host Core Cap', state: 'not-linked', value: 'Dan Whitaker' };

const source: KeyRoleSource = {
  readTeam: async (role) => ({ status: 'ok', roleTitle: role, onRole: [MARA, PAOLO], members: [MARA, PAOLO, TESS] }),
  change: async (_role, _op, person) => ({ status: 'saved', people: [MARA, PAOLO, person as KeyRolePerson] }),
  searchPeople: async () => [],
  saveTyped: async () => ({ status: 'saved', names: [] }),
  photoSrc: (personId, role) => keyRolePhotoPath(10, personId, role),
};

/** The roles as the workspace holds them: a saved change replaces the value and the people. */
function Panel({ roles: first, offline = false, editable = true }: { roles: PlanKeyRole[]; offline?: boolean; editable?: boolean }) {
  const [roles, setRoles] = useState(first);
  return (
    <KeyRoleSourceContext.Provider value={source}>
      <KeyRolesSection
        roles={roles}
        canEdit={editable}
        offline={offline}
        onChangeRole={editable ? (name, value, people) => setRoles((was) => was.map((r) => (r.role === name ? { ...r, value, people } : r))) : undefined}
      />
    </KeyRoleSourceContext.Provider>
  );
}

const faces = (root: ParentNode = document.body) => [...root.querySelectorAll<HTMLElement>('.v3-face')];
const sources = (root: ParentNode = document.body) => faces(root).map((face) => face.querySelector('img')?.getAttribute('src') ?? null);
const initials = (root: ParentNode = document.body) => faces(root).map((face) => face.dataset.initials);

describe('key role photos (issue 453)', () => {
  it('gives each of two people on one role their own picture, loaded lazily and hidden from screen readers', () => {
    render(<Panel roles={[WORSHIP]} editable={false} />);
    expect(sources()).toEqual(['/api/v3/keyRoles/photo?channelId=10&personId=1', '/api/v3/keyRoles/photo?channelId=10&personId=2']);
    expect(initials()).toEqual(['MS', 'PR']);
    for (const face of faces()) {
      expect(face).toHaveAttribute('aria-hidden', 'true');
      expect(face.querySelector('img')).toHaveAttribute('loading', 'lazy');
    }
    // The names read as before.
    expect(screen.getByRole('listitem')).toHaveTextContent('Mara Santos, Paolo Reyes');
  });

  it('keeps the picker\'s accessible name as it was', () => {
    render(<Panel roles={[WORSHIP]} />);
    expect(screen.getByRole('button', { name: 'Worship Leaders: Mara Santos, Paolo Reyes. Change' })).toBeInTheDocument();
  });

  it('leaves the initials when a picture fails', () => {
    render(<Panel roles={[WORSHIP]} editable={false} />);
    fireEvent.error(faces()[0].querySelector('img')!);
    expect(sources()[0]).toBeNull();
    expect(faces()[0].dataset.initials).toBe('MS');
  });

  it('shows initials from a typed name and never asks for a picture', () => {
    render(<Panel roles={[HOST]} editable={false} />);
    expect(initials()).toEqual(['DW']);
    expect(document.querySelector('img')).toBeNull();
  });

  it('gives nobody\'s picture to a value that no longer names the people read', () => {
    render(<Panel roles={[{ ...WORSHIP, value: 'Dan Whitaker' }]} editable={false} />);
    expect(initials()).toEqual(['DW']);
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows a guest found by search with initials and asks for no picture', async () => {
    render(
      <KeyRoleSourceContext.Provider value={{ ...source, searchPeople: async () => ['Gina Guest'] }}>
        <KeyRolesSection roles={[HOST]} canEdit offline={false} onChangeRole={() => undefined} />
      </KeyRoleSourceContext.Provider>,
    );
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /\. Change$/ })));
    const dialog = screen.getByRole('dialog', { name: 'Host Core Cap' });
    fireEvent.change(within(dialog).getByRole('textbox'), { target: { value: 'gi' } });
    const found = await within(dialog).findByRole('button', { name: 'Gina Guest' });
    expect(initials(found)).toEqual(['GG']);
    expect(found.querySelector('img')).toBeNull();
  });

  it('shows names only offline', () => {
    render(<Panel roles={[WORSHIP, HOST]} offline />);
    expect(faces()).toEqual([]);
    expect(screen.getByText('Mara Santos, Paolo Reyes')).toBeInTheDocument();
  });

  it('shows names only in the strip offline', () => {
    render(
      <KeyRoleSourceContext.Provider value={source}>
        <KeyRolesStrip roles={[WORSHIP, HOST]} canEdit={false} offline service="MNL // December 20, 2026 // 9AM" activities={[]} initialOpen />
      </KeyRoleSourceContext.Provider>,
    );
    expect(faces()).toEqual([]);
    expect(screen.getByText('Mara Santos, Paolo Reyes')).toBeInTheDocument();
  });

  it('keeps the plan\'s pictures on the chips while Rock has not answered', async () => {
    render(
      <KeyRoleSourceContext.Provider value={{ ...source, readTeam: () => new Promise<never>(() => undefined) }}>
        <KeyRolesSection roles={[WORSHIP]} canEdit offline={false} onChangeRole={() => undefined} />
      </KeyRoleSourceContext.Provider>,
    );
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /\. Change$/ })));
    const chips = within(screen.getByRole('dialog', { name: 'Worship Leaders' })).getByRole('list', { name: 'On Worship Leaders' });
    expect(sources(chips)).toEqual([1, 2].map((id) => `/api/v3/keyRoles/photo?channelId=10&personId=${id}&role=Worship%20Leaders`));
  });

  it('gives two people of one name their own picture on the chips', async () => {
    const namesake = { ...MARA, personId: 4 };
    const role: PlanKeyRole = { ...WORSHIP, value: 'Mara Santos, Mara Santos', people: [MARA, namesake] };
    render(
      <KeyRoleSourceContext.Provider value={{ ...source, readTeam: () => new Promise<never>(() => undefined) }}>
        <KeyRolesSection roles={[role]} canEdit offline={false} onChangeRole={() => undefined} />
      </KeyRoleSourceContext.Provider>,
    );
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /\. Change$/ })));
    const chips = within(screen.getByRole('dialog', { name: 'Worship Leaders' })).getByRole('list', { name: 'On Worship Leaders' });
    expect(sources(chips)).toEqual([1, 4].map((id) => `/api/v3/keyRoles/photo?channelId=10&personId=${id}&role=Worship%20Leaders`));
  });

  it('shows the pictures in the strip\'s cells', () => {
    render(
      <KeyRoleSourceContext.Provider value={source}>
        <KeyRolesStrip roles={[WORSHIP]} canEdit={false} offline={false} service="MNL // December 20, 2026 // 9AM" activities={[]} initialOpen />
      </KeyRoleSourceContext.Provider>,
    );
    expect(sources()).toEqual(['/api/v3/keyRoles/photo?channelId=10&personId=1', '/api/v3/keyRoles/photo?channelId=10&personId=2']);
  });

  it('asks the picker\'s chips and team list by role, and shows the right people right after a change', async () => {
    render(<Panel roles={[WORSHIP]} />);
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /\. Change$/ })));
    const dialog = screen.getByRole('dialog', { name: 'Worship Leaders' });
    const chips = within(dialog).getByRole('list', { name: 'On Worship Leaders' });
    expect(sources(chips)).toEqual([1, 2].map((id) => `/api/v3/keyRoles/photo?channelId=10&personId=${id}&role=Worship%20Leaders`));
    // Tess has no photo: initials, and no picture asked for.
    const team = within(dialog).getByRole('list', { name: 'Worship Leaders team' });
    expect(sources(team)).toEqual([null]);
    expect(initials(team)).toEqual(['TN']);
    await act(async () => fireEvent.click(within(team).getByRole('button', { name: 'Tess Navarro-Villaseñor' })));
    expect(initials(within(dialog).getByRole('list', { name: 'On Worship Leaders' }))).toEqual(['MS', 'PR', 'TN']);
    const trigger = screen.getByRole('button', { name: 'Worship Leaders: Mara Santos, Paolo Reyes, Tess Navarro-Villaseñor. Change' });
    expect(initials(trigger)).toEqual(['MS', 'PR', 'TN']);
    expect(sources(trigger)).toEqual(['/api/v3/keyRoles/photo?channelId=10&personId=1', '/api/v3/keyRoles/photo?channelId=10&personId=2', null]);
  });
});
