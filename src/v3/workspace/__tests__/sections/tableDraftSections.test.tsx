/**
 * @jest-environment jsdom
 */
import { act, renderHook } from '@testing-library/react';
import { useRef, useState } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import { sectionPlan, SECTION_ROW } from '@/v3/sections/fixtures/rows';
import { openForm, evaluate } from '@/v3/sections/sheet/model';
import { stored } from '../../__fixtures__/cardsDraft';
import { useCardsDraft, type CardsDraftOptions } from '../../cardsDraft/useCardsDraft';
import { ACT } from '../../fixtures/data';

/* Runsheet 255: the section calls the Table is handed (TableDraft). Nothing is sent before Save. Made-up rows. */

jest.mock('@/v3/draft/ui/styles', () => ({}));

const START = 8 * 60;

async function table(scene: 'before' | 'sections') {
  const plan = JSON.parse(JSON.stringify(sectionPlan(scene, { canEdit: true, startMinutes: START })));
  const send = jest.fn(async (input: SaveDraftInput): Promise<SaveDraftResult> => stored(input));
  const view = renderHook(() => {
    const [editingId, setEditingId] = useState<number | null>(null);
    const busyRef = useRef(false);
    const reorder = useRef(null);
    const options: CardsDraftOptions = {
      host: { identity: null, tabs: null, send },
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
  });
  await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
  const draft = () => view.result.current.table!;
  const row = (id: number) => draft().rows.find((one) => one.id === id)!;
  const run = <T,>(work: () => T): T => {
    let out!: T;
    act(() => {
      out = work();
    });
    return out;
  };
  const save = async () => {
    await act(async () => void draft().bar.onSave());
    await act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)));
    return send.mock.calls.at(-1)![0];
  };
  return { plan, send, view, draft, row, run, save };
}

describe('TableDraft section calls', () => {
  it('addSection puts a new heading above a row, and Save sends it as one group', async () => {
    const t = await table('sections');
    const id = t.run(() => t.draft().addSection(ACT.mc1))!;
    expect(id).toBeLessThan(0);
    const ids = t.draft().rows.map((one) => one.id);
    expect(ids.indexOf(id)).toBe(ids.indexOf(ACT.mc1) - 1);
    expect(t.row(id)).toMatchObject({ titleText: 'New section', section: { kind: 'none' } });
    expect(t.send).not.toHaveBeenCalled();
    const input = await t.save();
    expect(input.newRows).toEqual([]);
    expect(input.groups).toEqual([{ groupId: expect.any(String), fields: [], insert: expect.objectContaining({ title: 'New section', beforeItemId: ACT.mc1 }) }]);
  });

  it('section takes what the sheet\'s Done gives as one step that Undo takes back whole', async () => {
    const t = await table('before');
    const rows = t.plan.activities;
    const form = openForm(rows, ACT.fastSongs, 'convert', START);
    const change = evaluate(rows, ACT.fastSongs, 'convert', START, form).change!;
    expect(t.run(() => t.draft().section(change))).toBe(true);
    expect(t.row(ACT.fastSongs).section).toEqual({ kind: 'end', minutes: 75 });
    expect(t.row(SECTION_ROW.angelsMedley).durationMinutes).toBe(8);
    expect(t.draft().rows.map((one) => one.titleText)).toContain('After Fast Songs');
    expect(t.view.result.current.count).toBe(1);
    t.run(() => t.view.result.current.steps.undo());
    expect(t.row(ACT.fastSongs).section).toBeUndefined();
    expect(t.row(SECTION_ROW.angelsMedley).durationMinutes).toBe(0);
    expect(t.draft().rows).toHaveLength(rows.length);
    t.run(() => t.view.result.current.steps.redo());
    const input = await t.save();
    expect(input.fields).toEqual([]);
    expect(input.groups).toHaveLength(1);
    expect(input.groups[0].fields).toHaveLength(change.fields.length);
    expect(input.groups[0].insert).toMatchObject({ title: 'After Fast Songs', beforeItemId: ACT.mc1 });
  });

  it('toActivity clears the set time in the draft only', async () => {
    const t = await table('sections');
    expect(t.run(() => t.draft().toActivity(SECTION_ROW.slowSongs))).toBe(true);
    expect(t.row(SECTION_ROW.slowSongs).section).toBeUndefined();
    expect(t.send).not.toHaveBeenCalled();
    const input = await t.save();
    expect(input.groups).toEqual([{ groupId: expect.any(String), fields: [expect.objectContaining({ itemId: SECTION_ROW.slowSongs, field: 'SECTION', value: '' })] }]);
  });

  it('toActivity says false for a row that is no section', async () => {
    const t = await table('sections');
    expect(t.run(() => t.draft().toActivity(ACT.mc1))).toBe(false);
    expect(t.view.result.current.count).toBe(0);
  });
});
