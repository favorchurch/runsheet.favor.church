/**
 * @jest-environment jsdom
 */
/* Runsheet 255: the draft under the Table's section sheet, when the plan is read again. Made-up rows. */
import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import { SECTION_ROW, sectionPlan } from '@/v3/sections/fixtures/rows';
import { useCardsDraft, type CardsDraftOptions } from '@/v3/workspace/cardsDraft/useCardsDraft';

jest.mock('@/v3/draft/ui/styles', () => ({}));

const first = JSON.parse(JSON.stringify(sectionPlan('sections', { canEdit: true, startMinutes: 8 * 60 }))) as ReturnType<typeof sectionPlan>;
/** Someone else has saved another set time on Fast Songs. */
const later = {
  ...first,
  loadedAt: new Date(Date.parse(first.loadedAt) + 60_000).toISOString(),
  activities: first.activities.map((one) => (one.id === SECTION_ROW.fastSongs ? { ...one, section: { kind: 'end' as const, minutes: 90 } } : one)),
};

it('asks about a set time that someone else saved while the sheet was open', async () => {
  const view = renderHook(
    ({ plan }) => {
      const [editingId, setEditingId] = useState<number | null>(null);
      const busyRef = useRef(false);
      const reorder = useRef(null);
      const options: CardsDraftOptions = {
        host: { identity: null, tabs: null, send: jest.fn() },
        plan,
        rows: plan.activities,
        view: 'table',
        offline: false,
        editingId,
        setEditingId,
        busyRef,
        setBusy: () => undefined,
        onStored: () => undefined,
        reorder,
        openTable: () => undefined,
        openCards: () => undefined,
        newRow: () => ({}),
      };
      return useCardsDraft(options);
    },
    { initialProps: { plan: first } },
  );
  const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  await settle();
  view.rerender({ plan: later });
  await settle();
  // What the sheet sends: chosen over the 9:15 it opened on.
  act(() => void view.result.current.table!.section({ fields: [{ itemId: SECTION_ROW.fastSongs, field: 'SECTION', baseValue: 'end:75', value: 'end:80' }] }));
  expect(view.result.current.table!.bar.state).toMatchObject({ kind: 'review', review: 1 });
});
