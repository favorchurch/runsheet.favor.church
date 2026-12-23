/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import type { ReactElement } from 'react';
import { volunteerAssignments, FIXTURE_TODAY, fixtureRespond } from '@/v3/roster/fixtureData';
import { fixtureLoaders, fixtureScope, LEADER_TODAY, PRODUCTION, SECURITY } from '@/v3/roster/leader/fixtureData';
import type { LeaderTeam } from '@/lib/v3/roster/leader/leaderTypes';
import { RosterScreen, type RosterScreenProps } from '@/v3/roster/RosterScreen';
import * as V from '@/v3/roster/viewer/fixtureData';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '@/v3/workspace/ServiceWorkspace';
import { RsvpLinkProvider } from '../RsvpLinkContext';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/ui/campus-menu/campus-menu.css', () => ({}));
jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/roster/leader/leader.css', () => ({}));
jest.mock('@/v3/roster/viewer/viewer.css', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), refresh: jest.fn() }),
  usePathname: () => '/roster',
  useSearchParams: () => new URLSearchParams(),
}));

const NAME = 'Check in team. Opens RSVP in a new tab';
// The preview address, so a screen that built its own would fail.
const BASE = 'https://rsvp-preview.favor.church/team';
/** 10:00 on Sunday 13 December 2026 in Manila. */
const NOW = new Date('2026-12-13T02:00:00Z');
type Flag = Date | null | 'no-provider';
const MNL = 'MNL Crowne // December 13, 2026 // 9AM';

beforeEach(() => window.history.replaceState(null, '', '/roster'));
afterEach(() => {
  cleanup();
  // The Table remembers Key roles open or closed on the device.
  window.localStorage.clear();
});

const settle = () => act(async () => undefined);
const links = () => screen.queryAllByRole('link', { name: NAME });
/** A node's markup with each icon reduced to a stub, for comparing with the markup before the link. */
const bare = (node: Element) => node.outerHTML.replace(/<svg[\s\S]*?<\/svg>/g, '<svg></svg>').replace(/ aria-controls="[^"]*"/g, '');

/** The screen with the flag on (`now`), off (`null`), or with no provider at all. */
function flagged(now: Flag, node: ReactElement) {
  if (now === 'no-provider') return node;
  return (
    <RsvpLinkProvider teamUrl={now === null ? null : BASE} now={now ?? NOW}>
      {node}
    </RsvpLinkProvider>
  );
}

function service({ name = MNL, now = NOW, ...props }: { name?: string; now?: Flag } & Partial<ServiceWorkspaceProps> = {}) {
  const plan = { ...fixturePlan({ canEdit: true }), name };
  return render(
    flagged(
      now,
      <ServiceWorkspace plan={plan} title="Sunday Service" sub="Sun 13 Dec · Manila" campus="Manila" offline={false} headerTools={<button type="button">Share</button>} {...props} />,
    ),
  );
}

const table = (props: Parameters<typeof service>[0] = {}) => service({ layout: 'bulk', renderBulk: () => <p>grid</p>, onLayoutChange: () => undefined, ...props });

const headerLink = () => document.querySelector<HTMLAnchorElement>('a.v3-door-head');
const rowLink = () => document.querySelector<HTMLAnchorElement>('a.v3-door-row');
const rowToggle = () => screen.getAllByRole('button', { name: /^Key roles/ })[0];

describe('the link on the service page', () => {
  const HREF = `${BASE}?campus=MNL&date=2026-12-13&time=09%3A00&type=sunday`;

  it.each([
    ['Timeline', service],
    ['Table', table],
  ])('is in the header before Share and in the Key roles row, in %s', (_, open) => {
    open();
    expect(links()).toHaveLength(2);
    for (const link of links()) {
      expect(link).toHaveAttribute('href', HREF);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
      expect(link).toHaveAttribute('title', NAME);
      expect(link).toHaveTextContent('Check in team');
      expect(link.querySelector('img')).toHaveAttribute('src', '/v3/logo/rsvp-icon.svg');
    }
    const share = screen.getByRole('button', { name: 'Share' });
    expect(headerLink()!.compareDocumentPosition(share) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(headerLink()!.parentElement).toBe(share.parentElement);
    expect(rowLink()!.closest('button')).toBeNull();
    expect(rowLink()!.parentElement).toBe(rowToggle().parentElement);
  });

  it.each([
    ['Timeline', service],
    ['Table', table],
  ])('keeps the row and the link apart on a click, in %s', (_, open) => {
    open();
    const followed = jest.fn((event: Event) => event.preventDefault());
    rowLink()!.addEventListener('click', followed);
    fireEvent.click(rowLink()!);
    expect(followed).toHaveBeenCalledTimes(1);
    expect(rowToggle()).toHaveAttribute('aria-expanded', 'false');
    fireEvent.click(rowToggle());
    expect(rowToggle()).toHaveAttribute('aria-expanded', 'true');
    expect(followed).toHaveBeenCalledTimes(1);
  });

  it('drops "filled" from view only, keeping it in the row\'s name', () => {
    service();
    expect(rowToggle()).toHaveAccessibleName(/8 of 10 filled/);
    expect(rowToggle().querySelector('.v3-door-filled')).toHaveTextContent('filled');
  });

  it.each([
    ['the flag is off', { now: null }],
    ['offline', { offline: true }],
    ['the service was yesterday', { name: 'MNL Crowne // December 12, 2026 // 9AM' }],
    ['a Global runsheet', { name: 'Global Prayer // December 20, 2026 // 6PM' }],
    ['a template', { name: 'MNL // Runsheet Master Template' }],
    ['an undated runsheet', { name: 'MNL Crowne // 9AM' }],
    ['a runsheet with no campus', { name: 'Sunday Service // December 20, 2026 // 9AM' }],
  ])('is nowhere when %s', (_, props) => {
    for (const open of [service, table]) {
      open(props);
      expect(document.querySelectorAll('a.v3-door, a[href^="https://rsvp"]')).toHaveLength(0);
      expect(document.querySelector('[data-aside], .v3-door-filled')).toBeNull();
      cleanup();
    }
  });

  it('sends no time for a title that says only AM', () => {
    service({ name: 'MNL Crowne // December 13, 2026 // AM' });
    expect(links()[0]).toHaveAttribute('href', `${BASE}?campus=MNL&date=2026-12-13&type=sunday`);
  });

  // The markup these spots had before the link existed.
  it('leaves the header and the Key roles rows as they were while off', () => {
    for (const now of [null, 'no-provider'] as const) {
      service({ now });
      const tools = document.querySelector('.v3-svc-tools')!;
      expect([...tools.children].map((el) => `${el.tagName} ${el.className.split(' ')[0]}`)).toEqual(['SPAN v3-sync', 'DIV v3-wsbar', 'BUTTON ']);
      expect(bare(document.querySelector('.v3-ws-inline .v3-ws-disc')!)).toBe(
        '<div class="v3-ws-disc" data-open="false"><button type="button" class="v3-ws-disc-h" aria-expanded="false"><svg></svg><span class="v3-ws-disc-t">Key roles</span><span class="v3-muted">8 of 10 filled</span><svg></svg></button></div>',
      );
      cleanup();
      table({ now });
      expect(bare(document.querySelector('.v3-kr')!)).toBe(
        '<div class="v3-kr"><div class="v3-ws-disc" data-open="false"><button type="button" class="v3-ws-disc-h" aria-expanded="false"><svg></svg><span class="v3-ws-disc-t">Key roles</span><span class="v3-muted">8 of 10 filled<span class="v3-kr-un"> · Unfilled: Assistant Service Producers, Security Lead</span></span><svg></svg></button></div></div>',
      );
      cleanup();
    }
  });
});

function leader(now: Flag, { teams = [PRODUCTION], view = 'team', online = true, scope = {} }: { teams?: LeaderTeam[]; view?: 'team' | 'mine'; online?: boolean; scope?: object } = {}) {
  const data: RosterScreenProps['data'] = { state: 'ready', assignments: volunteerAssignments() };
  return render(
    flagged(
      now,
      <RosterScreen
        today={FIXTURE_TODAY}
        data={data}
        respond={fixtureRespond}
        online={online}
        leader={{ scope: { ok: true, data: { ...fixtureScope(teams), ...scope } }, loaders: fixtureLoaders(), homeCampus: 'MNL', today: LEADER_TODAY, initial: { view } }}
      />,
    ),
  );
}

function viewer(now: Flag, view: 'team' | 'mine' = 'team') {
  return render(
    flagged(
      now,
      <RosterScreen
        today={V.VIEWER_TODAY}
        data={{ state: 'ready', assignments: V.viewerAssignments() }}
        respond={fixtureRespond}
        online
        viewer={{ scope: { ok: true, data: V.volunteerScope() }, loaders: V.fixtureLoaders(), homeCampus: 'MNL', today: V.VIEWER_TODAY, photoSrc: V.fixturePhotoSrc, initial: { view } }}
      />,
    ),
  );
}

const bands = () => [...document.querySelectorAll('th.v3-lr-group')];
const linkedBands = () => bands().filter((th) => th.querySelector('a')).map((th) => th.querySelector('span')!.firstChild!.textContent);
const onTheFourteenth = new Date('2026-12-14T02:00:00Z');

describe('the link on the Team grid', () => {
  it('sits in the first service day from today, with no time when that day has several services', async () => {
    leader(onTheFourteenth);
    await settle();
    expect(bands().length).toBeGreaterThan(1);
    expect(links()).toHaveLength(1);
    expect(linkedBands()).toEqual(['Sun 20 Dec']);
    expect(links()[0]).toHaveAttribute('href', `${BASE}?campus=MNL&date=2026-12-20&type=sunday`);
  });

  it('moves to the next day once that day has passed', async () => {
    leader(new Date('2026-12-21T02:00:00Z'));
    await settle();
    expect(linkedBands()).not.toContain('Sun 20 Dec');
    expect(links().every((link) => !link.getAttribute('href')!.includes('2026-12-20'))).toBe(true);
  });

  it('carries the time when the day has one service', async () => {
    leader(onTheFourteenth, { teams: [SECURITY] });
    await settle();
    expect(bands()[0]).toHaveAttribute('colspan', '1');
    expect(links()).toHaveLength(1);
    expect(links()[0]).toHaveAttribute('href', `${BASE}?campus=MNL&date=2026-12-20&time=09%3A00&type=sunday`);
  });

  it('is absent offline', async () => {
    leader(onTheFourteenth, { online: false });
    await settle();
    expect(bands().length).toBeGreaterThan(0);
    expect(links()).toHaveLength(0);
  });

  it('sits in one band for a person who only views the team', async () => {
    viewer(new Date('2026-12-20T02:00:00Z'));
    await settle();
    expect(links()).toHaveLength(1);
    expect(linkedBands()).toEqual(['Sun 20 Dec']);
  });

  it.each([null, 'no-provider'] as const)('leaves the day bands as they were while off (%s)', async (now) => {
    leader(now);
    await settle();
    expect(bands()[0].outerHTML).toBe('<th scope="colgroup" colspan="3" class="v3-lr-group"><span>Sun 20 Dec</span></th>');
    expect(document.querySelector('a.v3-door')).toBeNull();
    cleanup();
    viewer(now);
    await settle();
    expect(bands().slice(0, 2).map((th) => th.outerHTML)).toEqual([
      '<th scope="colgroup" colspan="3" class="v3-lr-group"><span>Sun 20 Dec</span></th>',
      '<th scope="colgroup" colspan="1" class="v3-lr-group"><span>Thu 24 Dec</span></th>',
    ]);
    expect(document.querySelector('a.v3-door')).toBeNull();
  });
});

const monthSections = () => [...document.querySelectorAll('h2.v3-group-h')].map((h) => h.closest('section')!);

describe('the link on My roster', () => {
  it('sits beside the first month heading for a leader, carrying today\'s one assignment', async () => {
    leader(NOW, { view: 'mine' });
    await settle();
    expect(monthSections().length).toBeGreaterThan(1);
    expect(links()).toHaveLength(1);
    const row = monthSections()[0].firstElementChild!;
    expect(within(row as HTMLElement).getByRole('heading', { name: 'December 2026' })).toBeInTheDocument();
    expect(row).toContainElement(links()[0]);
    expect(links()[0]).toHaveAttribute('href', `${BASE}?campus=MNL&date=2026-12-13&time=09%3A00&type=sunday`);
  });

  it('carries only the campus when today has no assignment on screen', async () => {
    leader(new Date('2026-12-14T02:00:00Z'), { view: 'mine' });
    await settle();
    expect(links()[0]).toHaveAttribute('href', `${BASE}?campus=MNL`);
  });

  it('is absent offline, and for a person who leads no team', async () => {
    leader(NOW, { view: 'mine', online: false });
    await settle();
    expect(links()).toHaveLength(0);
    cleanup();
    viewer(NOW, 'mine');
    await settle();
    expect(monthSections().length).toBeGreaterThan(0);
    expect(links()).toHaveLength(0);
    cleanup();
    leader(NOW, { view: 'mine', scope: { isLeader: false, teams: [] } });
    await settle();
    expect(links()).toHaveLength(0);
  });

  it.each([null, 'no-provider'] as const)('leaves the month headings as they were while off (%s)', async (now) => {
    leader(now, { view: 'mine' });
    await settle();
    const first = monthSections()[0];
    expect(first.children).toHaveLength(2);
    expect(first.firstElementChild!.outerHTML).toBe('<h2 class="v3-group-h">December 2026</h2>');
    expect(document.querySelector('a.v3-door, .v3-group-row')).toBeNull();
  });
});

describe('the link\'s layout rules', () => {
  const css = fs.readFileSync(path.join(process.cwd(), 'src/v3/styles/v3.css'), 'utf8');
  const rules = css.slice(css.indexOf('.v3 .v3-door {'));
  const media = (query: string) => rules.slice(rules.indexOf(query), rules.indexOf('\n}', rules.indexOf(query)));

  it('shows the header link from 900 px and the Key roles link under it, never both', () => {
    expect(media('@media (max-width: 899px)')).toContain('.v3 .v3-door-head {\n    display: none;');
    expect(media('@media (min-width: 900px)')).toMatch(/\.v3-door-row \{\s+display: none;/);
  });

  it('is at least the touch size tall', () => {
    expect(rules).toMatch(/\.v3 \.v3-door \{[^}]*min-height: var\(--touch\);/);
  });
});
