/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import type { ApplyFit, ReadApplyTargetInput } from '@/lib/v3/apply/types';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import { fixturePlan } from '@/v3/workspace/fixtures/data';
import { ApplySheet } from '../ApplySheet';
import type { ApplyClient } from '../client';
import { createApplyController } from '../controller';

/* Issue 308: what the sheet says where a service cannot take a change. */

const HISTORY = { recorded: false, reason: 'unconfigured' } as const;
const saved: FieldSaveTransport = async ({ itemId, field, value }) => ({ status: 'saved', itemId, field, value, history: HISTORY });
const tick = () => act(async () => new Promise<void>((resolve) => setTimeout(resolve, 0)));

/** By field then service: neither has the lighting activity; 11AM matches the audio, which 4PM refuses. */
const HELD: Record<string, Record<number, { fit: 'missing' } | { fit: 'same' } | { fit: 'refused'; reason: string }>> = {
  LIGHTING: { 11: { fit: 'missing' }, 4: { fit: 'missing' } },
  AUDIO: { 11: { fit: 'same' }, 4: { fit: 'refused', reason: 'That column is hidden there.' } },
  PLATFORM: { 11: { fit: 'missing' }, 4: { fit: 'same' } },
};

it('says why each change cannot go, locks its box and offers no Apply', async () => {
  const client: ApplyClient = {
    list: async () => ({
      success: true,
      targets: [
        { channelId: 11, name: 'S // 11AM', time: '11AM' },
        { channelId: 4, name: 'S // 4PM', time: '4PM' },
      ],
    }),
    read: async ({ targetChannelId, changes }: ReadApplyTargetInput) => ({
      success: true,
      fits: changes.map((change): ApplyFit => {
        const held = HELD[change.id.split(':')[1]][targetChannelId];
        if (held.fit === 'same') return { id: change.id, fit: 'same', targetItemId: change.itemId, seen: '' };
        return { id: change.id, ...held };
      }),
    }),
    apply: async () => ({ success: false, error: 'not called' }),
    phase: async (target) => (target.channelId === 11 ? 'Live' : null),
  };
  const apply = createApplyController({ channelId: 9, client });
  apply.setSource(fixturePlan({ canEdit: true }));
  render(<ApplySheet apply={apply} />);
  await act(async () => {
    for (const field of Object.keys(HELD)) await apply.wrapSave(saved)({ itemId: 6, field, baseValue: 'a', value: 'b' });
  });
  await tick();
  act(() => apply.open());
  await tick();

  const sheet = screen.getByRole('dialog');
  expect(sheet).toHaveTextContent('11AM and 4PM don’t have this activity.');
  expect(sheet).toHaveTextContent('11AM doesn’t have this activity.');
  expect(sheet).toHaveTextContent('11AM already matches.');
  expect(sheet).toHaveTextContent('4PM already matches.');
  expect(sheet).toHaveTextContent('4PM: That column is hidden there.');
  expect(screen.getByRole('checkbox', { name: '11AM Live' })).toBeChecked();
  const rows = [...sheet.querySelectorAll<HTMLInputElement>('.v3-ap-set input')];
  expect(rows).toHaveLength(3);
  for (const box of rows) {
    expect(box).toBeDisabled();
    expect(box).not.toBeChecked();
  }
  expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled();
});
