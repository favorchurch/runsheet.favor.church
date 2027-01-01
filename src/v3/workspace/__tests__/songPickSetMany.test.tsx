/** @jest-environment jsdom */
import type { ServicePlan } from '@/lib/v3/plan/types';
import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import { fixturePlan } from '../fixtures/data';
import { useCardsDraft, type CardsDraftOptions } from '../cardsDraft/useCardsDraft';
import { stored } from '../__fixtures__/cardsDraft';

jest.mock('@/v3/draft/ui/styles', () => ({}));

test('setMany can write a song without changing a title key', async () => {
  const base = fixturePlan({ canEdit: true });
  const activity = { ...base.activities[0], title: '<p>Song (C)</p>', titleText: 'Song (C)', songItemId: 1, fields: { ...base.activities[0].fields, ACTIVITYTITLE: '<p>Song (C)</p>', SONGITEMID: '1' } };
  const plan: ServicePlan = { ...base, songKeysEnabled: true, activities: [activity] };
  const view = renderHook(() => {
    const [editingId, setEditingId] = useState<number | null>(null);
    const options: CardsDraftOptions = { host: { identity: null, tabs: null, send: async (input) => stored(input) }, plan, rows: plan.activities, view: 'table', offline: false, editingId, setEditingId, busyRef: useRef(false), setBusy: () => undefined, onStored: () => undefined, reorder: useRef(null), openTable: () => undefined, openCards: () => undefined, newRow: () => ({}) };
    return useCardsDraft(options);
  });
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  act(() => view.result.current.table!.setMany(activity.id, [['SONGITEMID', '2']]));
  expect(view.result.current.table!.rows[0].titleText).toBe('Song (C)');
  expect(view.result.current.table!.rows[0].songItemId).toBe(2);
});
