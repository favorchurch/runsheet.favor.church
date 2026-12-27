/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { ActivityRow } from '@/v3/ui';

/* Runsheet 542: nothing saves by itself, so no row mark says it is on its way. */

it.each([
  ['saving', 'Changed'],
  ['local', 'Changed'],
  ['notSaved', 'Not saved'],
] as const)('a row in the %s state reads "%s"', (sync, words) => {
  render(<ActivityRow start="9:00 AM" duration="3 min" title="MC1" sync={sync} expanded={false} onToggle={() => undefined} />);
  expect(screen.getByText(words)).toBeInTheDocument();
  expect(screen.queryByText(/Saving|synced/)).not.toBeInTheDocument();
});
