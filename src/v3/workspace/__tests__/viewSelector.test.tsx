/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import type { TeamViewId } from '../model';
import { ViewSelector } from '../ViewSelector';

function Host() {
  const [view, setView] = useState<TeamViewId>('all');
  return <ViewSelector value={view} onChange={setView} />;
}

it('is a round eye named for the view, with a dot only for a team view other than All (Dec 2026 prototype)', () => {
  render(<Host />);
  const all = screen.getByRole('button', { name: 'View: All' });
  expect(all).toHaveClass('v3-fab-eye');
  expect(all).toHaveTextContent('');
  expect(all.querySelector('.v3-fab-dot')).toBeNull();
  fireEvent.click(all);
  fireEvent.click(screen.getByRole('menuitemradio', { name: 'Audio' }));
  const audio = screen.getByRole('button', { name: 'View: Audio' });
  expect(audio.querySelector('.v3-fab-dot')).not.toBeNull();
});
