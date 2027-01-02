/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { OtherEditorMount, type OtherEditorControls } from '../otherEditor/OtherEditorMount';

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

it('drafts its timing into that service, on the clock its Compare column shows', async () => {
  const other = laterPlan(OTHER, 'MNL Sunday Service // December 13, 2026 // 11AM');
  const at = other.activities.findIndex((a) => a.id === ACT.mc2);
  const head = { ...other.activities[at], id: WORSHIP, title: 'Worship', titleText: 'Worship', durationMinutes: 0, section: { kind: 'none' as const }, detail: '', people: [], teamNotes: [], fields: { [TITLE_FIELD_KEY]: 'Worship', [SECTION_FIELD_KEY]: '{"kind":"none"}' } };
  const plan = { ...other, sectionsEnabled: true as const, activities: [...other.activities.slice(0, at), head, ...other.activities.slice(at)] };
  const compare = { self: { channelId: 2291 }, slots: [{ service: { channelId: OTHER, title: 'Sunday Service', time: '11AM', day: '' }, status: 'ready', plan }] } as unknown as CompareSet;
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
  // The sheet reads the runsheet's own start, as the Compare column does.
  expect(sheet).toHaveTextContent(formatClock(other.activities[at].plannedStartMinutes));
  fireEvent.click(within(sheet).getByRole('button', { name: 'Length' }));
  fireEvent.click(within(sheet).getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(within(editor()).getByRole('button', { name: 'Save' })).toBeEnabled());
  fireEvent.click(within(editor()).getByRole('button', { name: 'Save' }));
  await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
  expect(send.mock.calls[0][0].channelId).toBe(OTHER);
  expect(send.mock.calls[0][0].groups).toEqual([expect.objectContaining({ fields: [expect.objectContaining({ itemId: WORSHIP, field: SECTION_FIELD_KEY })] })]);
});
