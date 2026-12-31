/** @jest-environment jsdom */
import '@testing-library/jest-dom';
import { act, render } from '@testing-library/react';
import { useEffect } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { useShell } from '@/v3/shell/ShellContext';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { OfflineSupport } from '../OfflineSupport';
import { OfflineWorkspace, type OfflineServer } from '../OfflineWorkspace';
import { OfflineStore, createMemoryArea, toCachedServicePlan, type KeyValueArea } from '../store';

/*
 * What the device keeps once the person or their access changed (issue 624): copies of other access go, and
 * a tab left open never takes the device back.
 */
let mockStore: OfflineStore;
jest.mock('../store', () => ({ ...jest.requireActual('../store'), getOfflineStore: async () => mockStore }));
jest.mock('next/navigation', () => ({ usePathname: () => '/services/2291', useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn() }) }));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('../styles', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));

let area: KeyValueArea;
beforeEach(() => {
  resetReadAccessForTests();
  area = createMemoryArea();
  mockStore = new OfflineStore(area);
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 8; i += 1) await new Promise((resolve) => setTimeout(resolve, 0));
  });

const shell = (personId: number, accessStamp: string | null, children?: React.ReactNode) => (
  <AppShell user={{ name: 'Rina Torres', initials: 'RT', campus: 'Manila' }} confirmed={accessStamp === null ? null : ({ personId, accessStamp } as never)}>
    <OfflineSupport personId={personId} />
    {children}
  </AppShell>
);

async function seed() {
  await mockStore.ensureIdentity(4021);
  await area.put('plans', '4021|MNL|1', { personId: 4021, stamp: 'old' });
  await area.put('plans', '4021|MNL|2', { personId: 4021, stamp: 'now' });
  await area.put('plans', '4021|MNL|3', { personId: 4021 });
  await area.put('plans', 'view|home', { personId: 4021, stamp: 'old' });
  await area.put('plans', 'view|tab', { personId: 4021, stamp: 'old' });
  await area.put('drafts', '4021|MNL|1', { personId: 4021, stamp: 'old' });
}

describe('copies saved under other access', () => {
  it('are deleted once the device is this person\'s, so nothing lists them; drafts and unstamped copies stay', async () => {
    await seed();
    render(shell(4021, 'now'));
    await settle();
    expect((await area.keys('plans')).sort()).toEqual(['4021|MNL|2', '4021|MNL|3']);
    expect(await area.keys('drafts')).toEqual(['4021|MNL|1']);
  });

  it('are left alone when nobody was confirmed on this load (the kept /offline shell)', async () => {
    await seed();
    render(shell(4021, null));
    await settle();
    expect(await area.keys('plans')).toHaveLength(5);
  });
});

describe('the next person on the device', () => {
  function Revoke() {
    const revoke = useShell()?.revoke;
    useEffect(() => revoke?.('changed'), [revoke]);
    return null;
  }

  it('keeps their copies when an old tab learns that its own access changed', async () => {
    const view = render(shell(4021, 'now'));
    await settle();
    await mockStore.ensureIdentity(5150);
    await area.put('plans', '5150|MNL|7', { personId: 5150, stamp: 'theirs' });
    view.rerender(shell(4021, 'now', <Revoke />));
    await settle();
    expect(await area.keys('plans')).toEqual(['5150|MNL|7']);
  });
});

describe('a workspace in a tab left open', () => {
  const PLAN = fixturePlan({ canEdit: false, channelId: 2291 });
  const server = { saveField: jest.fn(), actions: {}, applyBatch: jest.fn(), loadPlan: jest.fn() } as unknown as OfflineServer;
  const workspace = <OfflineWorkspace plan={PLAN} title="Sunday Service" sub="" identity={{ personId: 4021, campus: 'MNL' }} server={server} offline={false} />;

  /** The tab claimed the device for its person when it was loaded. */
  async function loaded() {
    const view = render(shell(4021, 'now'));
    await settle();
    return view;
  }

  it('saves nothing after a sign-out in another tab', async () => {
    const view = await loaded();
    await mockStore.clear();
    view.rerender(shell(4021, 'now', workspace));
    await settle();
    expect(await mockStore.currentPersonId()).toBeNull();
    expect(await area.keys('plans')).toEqual([]);
  });

  it('leaves the next person\'s device alone', async () => {
    const view = await loaded();
    await mockStore.ensureIdentity(5150);
    await mockStore.savePlan({ personId: 5150, campus: 'MNL' }, { channelId: 7, plan: toCachedServicePlan(PLAN), title: 'Theirs', sub: '', songs: {}, confirmedAt: PLAN.loadedAt });
    view.rerender(shell(4021, 'now', workspace));
    await settle();
    expect(await mockStore.currentPersonId()).toBe(5150);
    expect(await area.keys('plans')).toEqual(['5150|MNL|7']);
  });

  it('waits for a slow claim of this load, then keeps its copy', async () => {
    const claim = mockStore.ensureIdentity.bind(mockStore);
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    jest.spyOn(mockStore, 'ensureIdentity').mockImplementation(async (id) => {
      await held;
      return claim(id);
    });
    render(shell(4022, 'now', <OfflineWorkspace plan={PLAN} title="Sunday Service" sub="" identity={{ personId: 4022, campus: 'MNL' }} server={server} offline={false} />));
    await settle();
    expect(await area.keys('plans')).toEqual([]);
    release();
    await settle();
    expect(await area.keys('plans')).toEqual(['4022|MNL|2291']);
  });
});
