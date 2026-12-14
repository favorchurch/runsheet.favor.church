/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { fixtureRegistry } from '../../../registry';
import { rev5Fixtures } from '..';
import { RailState } from '../RailStates';

const REQUIRED = ['D17', 'D21', 'D23', 'M35', 'M42', 'T06'];

function MiniShell({ late = false }: { late?: boolean }) {
  const [collapsed, setCollapsed] = useState(false);
  const [account, setAccount] = useState(false);
  const [ready, setReady] = useState(!late);
  if (late && !ready) setTimeout(() => setReady(true), 30);
  if (!ready) return null;
  return (
    <div>
      <button className="v3-rail-tog" aria-expanded={!collapsed} onClick={() => setCollapsed((c) => !c)}>
        toggle
      </button>
      <button className="v3-top-av" onClick={() => setAccount(true)}>
        avatar
      </button>
      {account ? <p>Account open</p> : null}
      <span>{collapsed ? 'collapsed' : 'expanded'}</span>
    </div>
  );
}

describe('rev5 fixtures', () => {
  it('registers every route-less revision 5 render once, in the shared registry', () => {
    expect(Object.keys(rev5Fixtures).sort()).toEqual(REQUIRED);
    for (const id of REQUIRED) expect(fixtureRegistry[id]).toBe(rev5Fixtures[id]);
  });
});

describe('RailState', () => {
  it('collapses the wrapped shell through its own toggle', async () => {
    render(
      <RailState steps={['collapse']}>
        <MiniShell />
      </RailState>,
    );
    await waitFor(() => expect(screen.getByText('collapsed')).toBeInTheDocument());
  });

  it('waits for a lazily loaded shell and clicks only once', async () => {
    render(
      <RailState steps={['collapse']}>
        <MiniShell late />
      </RailState>,
    );
    await waitFor(() => expect(screen.getByText('collapsed')).toBeInTheDocument());
    await new Promise((r) => setTimeout(r, 80));
    expect(screen.getByText('collapsed')).toBeInTheDocument();
  });

  it('focuses the expand button once collapsed', async () => {
    render(
      <RailState steps={['collapse', 'focus-toggle']}>
        <MiniShell />
      </RailState>,
    );
    await waitFor(() => expect(screen.getByText('toggle')).toHaveFocus());
  });

  it('opens the account sheet from the header avatar without collapsing the rail', async () => {
    render(
      <RailState steps={['open-account']}>
        <MiniShell />
      </RailState>,
    );
    await waitFor(() => expect(screen.getByText('Account open')).toBeInTheDocument());
    expect(screen.getByText('expanded')).toBeInTheDocument();
  });
});
