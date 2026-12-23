/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { FIXTURE_NOW, fixtureServiceApi, SERVICES, sourcePlan } from '@/v3/actions/fixtures/data';
import { compareLabel, compareService, useCompareSet } from '@/v3/actions/useCompareSet';
import type { ServiceActionsApi } from '@/v3/actions/types';
import { fixtureActions } from '../fixtures/data';
import { ServiceWorkspace, type WorkspaceLayout } from '../ServiceWorkspace';

/**
 * The bar shows Finish editing only in its live-edit state, which the workspace does not ask for, so a test
 * presses it through this stub. The stub hands the workspace's own finish to the button; otherwise the bar is real.
 */
const mockBar = { finish: false };
jest.mock('@/v3/live-edit/WorkspaceBar', () => {
  const actual = jest.requireActual<typeof import('@/v3/live-edit/WorkspaceBar')>('@/v3/live-edit/WorkspaceBar');
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return {
    ...actual,
    WorkspaceBar: (props: Parameters<typeof actual.WorkspaceBar>[0]) =>
      mockBar.finish ? createElement('button', { type: 'button', onClick: props.onFinish }, 'Finish editing and return to reading') : actual.WorkspaceBar(props),
  };
});

configure({ asyncUtilTimeout: 5000 });

const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

function Workspace({ canEdit = true, initialLayout = 'timeline', api = fixtureServiceApi() }: { canEdit?: boolean; initialLayout?: WorkspaceLayout; api?: ServiceActionsApi }) {
  // One plan for the life of the component: a new object each render would reload compare's column forever.
  const [plan] = useState(() => sourcePlan(canEdit));
  const [layout, setLayout] = useState<WorkspaceLayout>(initialLayout);
  const compare = useCompareSet({ plan, api, now: FIXTURE_NOW, offline: false });
  return (
    <ServiceWorkspace
      {...HEADING}
      offline={false}
      plan={plan}
      actions={canEdit ? fixtureActions(plan) : undefined}
      renderBulk={() => <p>grid</p>}
      layout={layout}
      onLayoutChange={setLayout}
      compare={compare}
    />
  );
}

const icon = (name: string) => within(screen.getByRole('group', { name: 'Workspace layout' })).getByRole('button', { name });
const pressed = () => within(screen.getByRole('group', { name: 'Workspace layout' })).getAllByRole('button').map((b) => b.getAttribute('aria-pressed'));
const here = () => window.location.search;

/** What a browser does on Back: the address goes back, then popstate. */
function goTo(url: string) {
  act(() => {
    window.history.replaceState(window.history.state, '', url);
    window.dispatchEvent(new PopStateEvent('popstate'));
  });
}

/** A service list that answers only when `release` is called, as a slow Rock does: an address's compare waits for it. */
function holdListing(): { api: ServiceActionsApi; release: () => void } {
  const api = fixtureServiceApi();
  let open: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    open = () => resolve();
  });
  return {
    api: {
      ...api,
      listServices: async (input) => {
        await gate;
        return api.listServices(input);
      },
    },
    release: () => open(),
  };
}

/** Lets a released list answer and the workspace settle, inside act. */
const letListAnswer = (release: () => void) =>
  act(async () => {
    release();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

describe('the view is in the address (issue 336)', () => {
  beforeEach(() => window.history.replaceState(null, '', '/services/1?from=home'));

  it('pushes one entry per switch, keeps other params and does not push for the view already shown', async () => {
    const push = jest.spyOn(window.history, 'pushState');
    render(<Workspace />);
    await screen.findByRole('group', { name: 'Workspace layout' });
    expect(push).not.toHaveBeenCalled();

    fireEvent.click(icon('Bulk edit'));
    await waitFor(() => expect(here()).toBe('?from=home&view=bulk'));
    fireEvent.click(icon('Bulk edit'));
    expect(push).toHaveBeenCalledTimes(1);

    fireEvent.click(icon('Timeline'));
    await waitFor(() => expect(here()).toBe('?from=home'));
    expect(push).toHaveBeenCalledTimes(2);
    push.mockRestore();
  });

  it('Back and Forward restore the view without a new entry', async () => {
    const push = jest.spyOn(window.history, 'pushState');
    render(<Workspace />);
    await screen.findByRole('group', { name: 'Workspace layout' });
    fireEvent.click(icon('Bulk edit'));
    await waitFor(() => expect(screen.getByText('grid')).toBeInTheDocument());

    goTo('/services/1?from=home');
    await waitFor(() => expect(pressed()).toEqual(['true', 'false']));
    expect(screen.queryByText('grid')).not.toBeInTheDocument();

    goTo('/services/1?from=home&view=bulk');
    await waitFor(() => expect(screen.getByText('grid')).toBeInTheDocument());
    expect(push).toHaveBeenCalledTimes(1);
    push.mockRestore();
  });

  it('a page that opens in a view already names it, without a new entry', async () => {
    const push = jest.spyOn(window.history, 'pushState');
    render(<Workspace initialLayout="bulk" />);
    await waitFor(() => expect(screen.getByText('grid')).toBeInTheDocument());
    expect(here()).toBe('?from=home&view=bulk');
    expect(push).not.toHaveBeenCalled();
    push.mockRestore();
  });

  it('opens the view an address names', async () => {
    window.history.replaceState(null, '', '/services/1?view=bulk');
    render(<Workspace />);
    await waitFor(() => expect(screen.getByText('grid')).toBeInTheDocument());
    expect(here()).toBe('?view=bulk');
  });

  it('opens a compare that names this service first and three others after it, with all three in compare', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2291,2292,2293,2290');
    const push = jest.spyOn(window.history, 'pushState');
    try {
      render(<Workspace />);
      const group = await screen.findByRole('group', { name: 'Services on the same day' });
      const chip = (channelId: number) => {
        const option = SERVICES.find((s) => s.channelId === channelId)!;
        return 'Remove ' + compareLabel(compareService(option, FIXTURE_NOW)) + ' from compare';
      };
      for (const channelId of [2292, 2293, 2290]) {
        await waitFor(() => expect(within(group).getByRole('button', { name: chip(channelId) })).toHaveAttribute('aria-pressed', 'true'));
      }
      expect(screen.getByRole('table')).toBeInTheDocument();
      // The address settles on what is on screen by replacing its entry: this service is left out, nothing is pushed.
      await waitFor(() => expect(new URLSearchParams(here()).get('with')).toBe('2292,2293,2290'));
      expect(new URLSearchParams(here()).get('view')).toBe('compare');
      expect(push).not.toHaveBeenCalled();
    } finally {
      push.mockRestore();
    }
  });

  it('an address that names only this service reads Timeline, and the address says so', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2291');
    const push = jest.spyOn(window.history, 'pushState');
    try {
      render(<Workspace />);
      await screen.findByRole('group', { name: 'Services on the same day' });
      await waitFor(() => expect(here()).toBe(''));
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(push).not.toHaveBeenCalled();
    } finally {
      push.mockRestore();
    }
  });

  it('under StrictMode, an address that names a compare opens it with no extra history step', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2292,2293');
    const push = jest.spyOn(window.history, 'pushState');
    try {
      render(<StrictMode><Workspace /></StrictMode>);
      await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
      await waitFor(() => expect(new URLSearchParams(here()).get('with')).toBe('2292,2293'));
      expect(new URLSearchParams(here()).get('view')).toBe('compare');
      expect(push).not.toHaveBeenCalled();
    } finally {
      push.mockRestore();
    }
  });

  it('compare goes in the address with its services; Back leaves it and Forward returns', async () => {
    render(<Workspace />);
    const group = await screen.findByRole('group', { name: 'Services on the same day' });
    await waitFor(() => expect(within(group).getAllByRole('button').length).toBeGreaterThan(1));
    fireEvent.click(within(group).getAllByRole('button')[0]);
    await waitFor(() => expect(here()).toMatch(/^\?from=home&view=compare&with=\d+/));
    const compareUrl = '/services/1' + here();
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());

    goTo('/services/1?from=home');
    await waitFor(() => expect(screen.queryByRole('table')).not.toBeInTheDocument());

    goTo(compareUrl);
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(here()).toBe(compareUrl.slice('/services/1'.length));
  });

  it('opens a compare an address names, even before the service list has been read', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2292');
    render(<Workspace />);
    await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
    expect(here()).toBe('?view=compare&with=2292');
  });

  it('Back to Timeline while a compare is still waiting for the service list leaves it on Timeline', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2292');
    render(<Workspace />);
    goTo('/services/1');
    await screen.findByRole('group', { name: 'Services on the same day' });
    await waitFor(() => expect(screen.getByRole('list', { name: 'Service flow' })).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(screen.queryByRole('table')).not.toBeInTheDocument();
    expect(here()).toBe('');
  });

  it('choosing Bulk edit while a compare is still waiting for the service list leaves it on Bulk edit', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2292');
    render(<Workspace />);
    fireEvent.click(await screen.findByRole('button', { name: 'Bulk edit' }));
    await waitFor(() => expect(screen.getByText('grid')).toBeInTheDocument());
    await new Promise((resolve) => setTimeout(resolve, 2500));
    expect(screen.queryByRole('table', { name: /compare/i })).not.toBeInTheDocument();
    expect(screen.getByText('grid')).toBeInTheDocument();
    expect(here()).toBe('?view=bulk');
  });

  it('choosing Bulk edit while the service list has not answered adds one entry; Back names the compare again, and it opens once the list answers', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2292');
    const { api, release } = holdListing();
    const push = jest.spyOn(window.history, 'pushState');
    const replace = jest.spyOn(window.history, 'replaceState');
    try {
      render(<Workspace api={api} />);
      fireEvent.click(await screen.findByRole('button', { name: 'Bulk edit' }));
      await waitFor(() => expect(screen.getByText('grid')).toBeInTheDocument());
      expect(here()).toBe('?view=bulk');
      expect(push).toHaveBeenCalledTimes(1);
      expect(replace).not.toHaveBeenCalled();

      goTo('/services/1?view=compare&with=2292');
      expect(push).toHaveBeenCalledTimes(1);
      await letListAnswer(release);
      await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
      expect(here()).toBe('?view=compare&with=2292');
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      push.mockRestore();
      replace.mockRestore();
    }
  });

  it('choosing Timeline while the service list has not answered adds one entry, and that list answering later does not bring Compare back', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2292');
    const { api, release } = holdListing();
    const push = jest.spyOn(window.history, 'pushState');
    const replace = jest.spyOn(window.history, 'replaceState');
    try {
      render(<Workspace api={api} />);
      await screen.findByRole('group', { name: 'Workspace layout' });
      fireEvent.click(icon('Timeline'));
      await waitFor(() => expect(here()).toBe(''));
      expect(push).toHaveBeenCalledTimes(1);
      expect(replace).not.toHaveBeenCalled();
      await letListAnswer(release);
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(here()).toBe('');
      expect(push).toHaveBeenCalledTimes(1);

      goTo('/services/1?view=compare&with=2292');
      await waitFor(() => expect(screen.getByRole('table')).toBeInTheDocument());
      expect(here()).toBe('?view=compare&with=2292');
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      push.mockRestore();
      replace.mockRestore();
    }
  });

  it('Finish editing while the service list has not answered adds one entry, and that list answering later does not bring Compare back', async () => {
    window.history.replaceState(null, '', '/services/1?view=compare&with=2292');
    const { api, release } = holdListing();
    const push = jest.spyOn(window.history, 'pushState');
    mockBar.finish = true;
    try {
      render(<Workspace api={api} initialLayout="bulk" />);
      fireEvent.click(await screen.findByRole('button', { name: 'Finish editing and return to reading' }));
      await waitFor(() => expect(here()).toBe(''));
      expect(push).toHaveBeenCalledTimes(1);
      await letListAnswer(release);
      expect(screen.queryByRole('table')).not.toBeInTheDocument();
      expect(push).toHaveBeenCalledTimes(1);
    } finally {
      mockBar.finish = false;
      push.mockRestore();
    }
  });

  it('a view-only person can open the table from an address', async () => {
    window.history.replaceState(null, '', '/services/1?view=bulk');
    render(<Workspace canEdit={false} />);
    await waitFor(() => expect(screen.getByText('grid')).toBeInTheDocument());
  });
});
