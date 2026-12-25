/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ApplyToTargetInput, ReadApplyTargetInput } from '@/lib/v3/apply/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { ApplySheet } from '../ApplySheet';
import type { ApplyClient } from '../client';
import { createApplyController } from '../controller';
import { snapshotOf } from '../fixtures/data';

/* Issue 308: what each change row of the sheet says, and that unticking one keeps it from being written. */

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const saved: FieldSaveTransport = async ({ itemId, field, value }) => ({ status: 'saved', itemId, field, value, history: HISTORY });
const tick = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

it('names each change with its old and new value, and writes only the ticked ones', async () => {
  const writes: ApplyToTargetInput[] = [];
  const client: ApplyClient = {
    list: async () => ({ success: true, targets: [{ channelId: 11, name: 'S // 11AM', time: '11AM' }] }),
    read: async ({ changes }: ReadApplyTargetInput) => ({
      success: true,
      fits: changes.map(({ id, itemId }) => ({ id, fit: 'ready' as const, targetItemId: itemId, seen: 'seen' })),
    }),
    apply: async (input) => {
      writes.push(input);
      return { success: true, outcomes: input.selected.map(({ id }) => ({ id, status: 'saved' as const })) };
    },
    phase: async () => null,
  };
  const apply = createApplyController({ channelId: 9, client });
  const plan = fixturePlan({ canEdit: true });
  apply.setSource(plan);
  const nameOf = (itemId: number) => plan.activities.find((activity) => activity.id === itemId)!.title;
  const column = plan.columns.find((one) => one.key === 'LIGHTING')!.name;
  const actions = apply.wrapActions({
    addActivity: jest.fn(),
    duplicateActivity: jest.fn(),
    moveActivity: jest.fn(),
    restoreActivity: jest.fn(),
    refresh: jest.fn(),
    deleteActivity: async ({ itemId }) => ({ status: 'saved', itemId, history: HISTORY, restore: snapshotOf('Offering') }),
  });
  render(<ApplySheet apply={apply} />);
  await act(async () => {
    const save = apply.wrapSave(saved);
    await save({ itemId: 6, field: 'ACTIVITYTITLE', baseValue: nameOf(6), value: 'Renamed' });
    await save({ itemId: 6, field: 'LIGHTING', baseValue: 'Red wash', value: 'Blue wash' });
    await actions.deleteActivity({ itemId: 11 });
  });
  await tick();
  act(() => apply.open());
  await tick();

  const rows = [...screen.getByRole('dialog').querySelectorAll<HTMLElement>('.v3-ap-set label')];
  expect(rows).toHaveLength(3);
  const [renamed, lighting, removed] = rows;
  expect(renamed).toHaveTextContent(`Rename ${nameOf(6)} to Renamed`);
  expect(lighting).toHaveTextContent(`${nameOf(6)} ${column}`);
  expect(lighting.parentElement!.querySelector('del')).toHaveTextContent('Red wash');
  expect(lighting.parentElement!.querySelector('ins')).toHaveTextContent('Blue wash');
  expect(removed).toHaveTextContent('Delete Offering');

  expect(screen.getByRole('button', { name: 'Apply 3 changes to 1 service' })).toBeEnabled();
  const box = lighting.querySelector('input')!;
  fireEvent.click(box);
  expect(box).not.toBeChecked();
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Apply 2 changes to 1 service' }));
  });
  await tick();
  expect(writes.flatMap((input) => input.selected.map(({ id }) => id))).toEqual(['6:ACTIVITYTITLE', '11:']);
});
