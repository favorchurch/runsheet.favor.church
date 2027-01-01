/** @jest-environment jsdom */
import type { ServicePlan } from '@/lib/v3/plan/types';
import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import { stored } from '../__fixtures__/cardsDraft';
import { useCardsDraft, type CardsDraftOptions } from '../cardsDraft/useCardsDraft';
import { fixturePlan } from '../fixtures/data';

/* Issue 671 on issue 251: the Table's many-cell writes with songs and their keys. */

jest.mock('@/v3/draft/ui/styles', () => ({}));

const base = fixturePlan({ canEdit: true });
const activity = {
  ...base.activities[0],
  title: '<p>Song (C)</p>',
  titleText: 'Song (C)',
  songItemId: 1,
  fields: { ...base.activities[0].fields, ACTIVITYTITLE: '<p>Song (C)</p>', SONGITEMID: '1' },
};
const plan: ServicePlan = { ...base, songKeysEnabled: true, activities: [activity] };

/** The Table's draft over one activity, with one other service that has the same song. */
async function mount() {
  const view = renderHook(() => {
    const [editingId, setEditingId] = useState<number | null>(null);
    const options: CardsDraftOptions = {
      host: {
        identity: null,
        tabs: null,
        send: async (input) => stored(input),
        otherServiceKeyTargets: (songItemId) => [{ channelId: 2, time: '4PM', itemId: 99, songItemId, currentKeys: '' }],
      },
      plan,
      rows: plan.activities,
      view: 'table',
      offline: false,
      editingId,
      setEditingId,
      busyRef: useRef(false),
      setBusy: () => undefined,
      onStored: () => undefined,
      reorder: useRef(null),
      openTable: () => undefined,
      openCards: () => undefined,
      newRow: () => ({}),
    };
    return useCardsDraft(options);
  });
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  return view;
}

test('a song pick that takes the key out of the title is one Undo step', async () => {
  const view = await mount();
  act(() => view.result.current.table!.setMany(activity.id, [['SONGITEMID', '2'], ['ACTIVITYTITLE', '<p>Song</p>']]));
  expect(view.result.current.table!.rows[0]).toMatchObject({ titleText: 'Song', songItemId: 2 });
  act(() => view.result.current.steps.undo());
  expect(view.result.current.table!.rows[0]).toMatchObject({ titleText: 'Song (C)', songItemId: 1 });
  expect(view.result.current.steps.canUndo).toBe(false);
});

test('a song written with many cells forgets the key just set for the song before', async () => {
  const view = await mount();
  const offered = () => view.result.current.otherServiceKeyTargets(1, activity.id, 'E');
  act(() => view.result.current.onKeySet(activity.id, 1, 'E'));
  expect(offered()).toHaveLength(1);
  act(() => view.result.current.table!.setCells([[activity.id, 'SONGITEMID', '2']]));
  expect(offered()).toEqual([]);
});
