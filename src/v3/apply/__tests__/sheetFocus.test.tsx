/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen } from '@testing-library/react';
import type { ApplyFit, ReadApplyTargetInput, ReadApplyTargetResult } from '@/lib/v3/apply/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { ApplySheet } from '../ApplySheet';
import type { ApplyClient } from '../client';
import { createApplyController } from '../controller';

/* Issue 308: where focus is once the sheet has read the other services. */

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const saved: FieldSaveTransport = async ({ itemId, field, value }) => ({ status: 'saved', itemId, field, value, history: HISTORY });
const tick = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/** An open sheet over one saved change; each read waits until the test answers it. */
async function openSheet(over: Partial<ApplyClient> = {}) {
  const waiting: ((ok: boolean) => void)[] = [];
  const client: ApplyClient = {
    list: async () => ({
      success: true,
      targets: [
        { channelId: 11, name: 'S // 11AM', time: '11AM' },
        { channelId: 4, name: 'S // 4PM', time: '4PM' },
      ],
    }),
    read: (input: ReadApplyTargetInput) =>
      new Promise<ReadApplyTargetResult>((resolve) => {
        waiting.push((ok) =>
          resolve(
            ok
              ? { success: true, fits: input.changes.map((change): ApplyFit => ({ id: change.id, fit: 'ready', targetItemId: change.itemId, seen: '' })) }
              : { success: false, error: 'no' },
          ),
        );
      }),
    apply: async ({ selected }) => ({ success: true, outcomes: selected.map(({ id }) => ({ id, status: 'left' as const, reason: 'Held. Not applied.' })) }),
    phase: async () => null,
    ...over,
  };
  const apply = createApplyController({ channelId: 9, client });
  apply.setSource(fixturePlan({ canEdit: true }));
  render(<ApplySheet apply={apply} />);
  await act(async () => {
    await apply.wrapSave(saved)({ itemId: 6, field: 'LIGHTING', baseValue: 'a', value: 'b' });
  });
  await tick();
  act(() => apply.open());
  const answer = async (ok = true) => {
    waiting.splice(0).forEach((resolve) => resolve(ok));
    await tick();
  };
  return { apply, answer };
}

const close = () => screen.getByRole('button', { name: 'Close' });
const firstService = () => screen.getByRole('checkbox', { name: '11AM' });
const tryAgain = () => screen.getByRole('button', { name: 'Try again' });

it('moves from the close button to the first service box once it has read', async () => {
  const { answer } = await openSheet();
  expect(close()).toHaveFocus();
  await answer();
  expect(firstService()).toHaveFocus();
});

it('moves to Try again when it could not read, and on to the first service when that works', async () => {
  const { answer } = await openSheet();
  await answer(false);
  expect(tryAgain()).toHaveFocus();
  // Pressing it takes the button away while it reads.
  fireEvent.click(tryAgain());
  await tick();
  await answer();
  expect(firstService()).toHaveFocus();
});

it('lands on the first service of what is left after a part failure', async () => {
  const { answer } = await openSheet();
  await answer();
  const applyButton = screen.getByRole('button', { name: /^Apply 1 change/ });
  act(() => applyButton.focus());
  fireEvent.click(applyButton);
  await tick();
  await answer();
  expect(screen.getByRole('alert')).toHaveTextContent('1 change is left.');
  expect(firstService()).toHaveFocus();
});

it.each([true, false])('leaves focus where the person moved it (read %s)', async (ok) => {
  const { answer } = await openSheet();
  const panel = screen.getByRole('dialog');
  act(() => panel.focus());
  await answer(ok);
  expect(panel).toHaveFocus();
});
