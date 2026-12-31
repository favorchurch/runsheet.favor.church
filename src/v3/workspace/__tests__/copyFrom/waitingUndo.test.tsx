/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, screen, waitFor } from '@testing-library/react';
import { copyFromServer } from '@/v3/actions/fixtures/copyFromServer';
import { contents, copyIn, renderCopy, settle } from '@/v3/actions/fixtures/copyFromHarness';
import { barText } from '@/v3/bulk/__fixtures__/harness';
import { barButton, press, setupHistoryTests, toBulk, toTimeline } from '@/v3/workspace/__fixtures__/sharedHistory';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
setupHistoryTests();

it.each(['Cards', 'Table'])('Undo that waited while the person left the Table is still there to press: %s', async (where) => {
  const server = copyFromServer();
  const before = contents(server);
  const read = server.client.read;
  let answer = () => {};
  let first = true;
  server.client.read = async () => {
    if (first) {
      first = false;
      await new Promise<void>((resolve) => (answer = resolve));
    }
    return read();
  };
  renderCopy({ server });
  toBulk();
  await copyIn(['Baptism Video', 'Prayer for Families']);
  const after = contents(server);
  await press('Undo');
  toTimeline();
  await act(async () => answer());
  await settle();
  expect(screen.getByText('Could not undo the copy. The view changed. Try again.')).toBeInTheDocument();
  expect(contents(server)).toEqual(after);
  expect(barButton('Undo')).toBeEnabled();
  expect(barButton('Redo')).toBeDisabled();
  if (where === 'Table') toBulk();
  await press('Undo');
  await settle();
  if (where === 'Table') await waitFor(() => expect(barText()).toBe('2 changes not saved'));
  else await waitFor(() => expect(contents(server)).toEqual(before));
});
