/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { SECTION_FIELD_KEY } from '@/lib/v3/plan/sections';
import { TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { laterPlan } from '@/v3/actions/fixtures/data';
import type { CompareSet } from '@/v3/actions/useCompareSet';
import type { AwarenessClient } from '@/v3/awareness/types';
import { stored } from '../__fixtures__/cardsDraft';
import { ACT } from '../fixtures/data';
import { formatClock } from '../model';
import type { OtherEditorControls } from '../otherEditor/OtherEditorMount';

/* Runsheet 542: a section heading of another service. Compare draws no control on a heading, so it is asked for as a tap would. */

configure({ asyncUtilTimeout: 5000 });
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

const OTHER = 2292;
const WORSHIP = 900;
const NONE = { success: true, available: false } as const;
const CLIENT: AwarenessClient = {
  getAwareness: async () => NONE,
  getChanges: async () => ({ ...NONE, entries: [] }),
  heartbeat: async () => NONE,
  markSeen: async () => NONE,
  leave: async () => NONE,
};

/** 11AM with a section heading, asked for as a tap on it would. `arrive` is that heading's timing saved by someone else. */
async function openWorship() {
  // Loaded when called: with the change's source taken away, a test then fails as a test, not as a file that cannot load.
  const { OtherEditorMount } = await import('../otherEditor/OtherEditorMount');
  const other = laterPlan(OTHER, 'MNL Sunday Service // December 13, 2026 // 11AM');
  const at = other.activities.findIndex((a) => a.id === ACT.mc2);
  const head = { ...other.activities[at], id: WORSHIP, title: 'Worship', titleText: 'Worship', durationMinutes: 0, section: { kind: 'none' as const }, detail: '', people: [], teamNotes: [], fields: { [TITLE_FIELD_KEY]: 'Worship', [SECTION_FIELD_KEY]: '{"kind":"none"}' } };
  const plan = { ...other, sectionsEnabled: true as const, activities: [...other.activities.slice(0, at), head, ...other.activities.slice(at)] };
  const compareOf = (held: typeof plan) => ({ self: { channelId: 2291 }, slots: [{ service: { channelId: OTHER, title: 'Sunday Service', time: '11AM', day: '' }, status: 'ready', plan: held }] }) as unknown as CompareSet;
  const compare = compareOf(plan);
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const controls = createRef<OtherEditorControls>();
  render(
    <>
      <OtherEditorMount controls={controls} identity={null} api={{ loadPlan: async () => ({ success: false, error: 'none' }), loadSong: async () => ({ success: false, song: null }) }} client={CLIENT} send={send} />
      <button type="button" onClick={() => controls.current!.editOther(compare, OTHER, WORSHIP, undefined)?.(() => undefined)}>
        Open Worship
      </button>
    </>,
  );
  fireEvent.click(screen.getByRole('button', { name: 'Open Worship' }));
  const editor = () => document.querySelector<HTMLElement>('.v3-ed')!;
  await waitFor(() => expect(editor()?.querySelector('h2')?.textContent).toBe('Edit section · 11AM'));
  await waitFor(() => expect(editor().querySelector('.v3-ed-b:not([inert])')).not.toBeNull());
  fireEvent.click(editor().querySelector<HTMLElement>('.v3-sec-pick')!);
  const sheet = await screen.findByRole('dialog');
  const arrive = () => {
    const theirs = { ...plan, loadedAt: '2999-01-01T00:00:00.000Z', activities: plan.activities.map((a) => (a.id === WORSHIP ? { ...a, fields: { ...a.fields, [SECTION_FIELD_KEY]: 'length:45' } } : a)) };
    act(() => controls.current!.editOther(compareOf(theirs), OTHER, WORSHIP, undefined)?.(() => undefined));
  };
  return { editor, sheet, send, arrive, start: other.activities[at].plannedStartMinutes };
}

const setLength = (sheet: HTMLElement) => {
  fireEvent.click(within(sheet).getByRole('button', { name: 'Length' }));
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
};

afterEach(cleanup);

it('drafts its timing into that service, on the clock its Compare column shows', async () => {
  const { editor, sheet, send, start } = await openWorship();
  // The sheet reads the runsheet's own start, as the Compare column does.
  expect(sheet).toHaveTextContent(formatClock(start));
  setLength(sheet);
  await waitFor(() => expect(within(editor()).getByRole('button', { name: 'Save' })).toBeEnabled());
  fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0][0].channelId).toBe(OTHER);
  expect(send.mock.calls[0][0].groups).toEqual([expect.objectContaining({ fields: [expect.objectContaining({ itemId: WORSHIP, field: SECTION_FIELD_KEY })] })]);
});

it('asks about a timing someone else saved while the sheet was open, and never writes over it', async () => {
  const { editor, sheet, send, arrive } = await openWorship();
  arrive();
  setLength(sheet);
  await waitFor(() => expect(editor().querySelector('.v3-conflict')).not.toBeNull());
  expect(send).not.toHaveBeenCalled();
});
