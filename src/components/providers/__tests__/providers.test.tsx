/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import toast from 'react-hot-toast';
import { AppToaster } from '../AppToaster';

// jsdom has no matchMedia; react-hot-toast reads the reduced-motion preference from it.
beforeAll(() => {
  window.matchMedia = jest.fn().mockReturnValue({ matches: false }) as unknown as typeof window.matchMedia;
});

it('shows toasts, as the event forms need', async () => {
  render(<AppToaster />);
  act(() => {
    toast.success('Event created');
  });
  expect(await screen.findByText('Event created')).toBeInTheDocument();
});
