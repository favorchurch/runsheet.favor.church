/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { useQueryClient } from 'react-query';
import CreateLayout from '@/app/create/layout';
import { AppToaster } from '../AppToaster';
import { RUNSHEET_QUERY_STALE_TIME_MS } from '../ReactQueryProvider';

// jsdom has no matchMedia; react-hot-toast reads the reduced-motion preference from it.
beforeAll(() => {
  window.matchMedia = jest.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
});

function StaleTime() {
  return <p>{String(useQueryClient().getDefaultOptions().queries?.staleTime)}</p>;
}

it('gives the classic editor route the runsheet query client', () => {
  render(
    <CreateLayout>
      <StaleTime />
    </CreateLayout>,
  );
  expect(screen.getByText(String(RUNSHEET_QUERY_STALE_TIME_MS))).toBeInTheDocument();
});

it('shows toasts without the query client, as the event forms inside V3 need', async () => {
  render(<AppToaster />);
  act(() => {
    toast.success('Event created');
  });
  expect(await screen.findByText('Event created')).toBeInTheDocument();
});
