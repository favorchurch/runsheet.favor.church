/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { loadStyles } from '@/v3/editor/useStyledLayout';
import { Screen, world } from '@/v3/workspace/__fixtures__/cardsDraft';
import { globalViewerTime } from '@/v3/workspace/globalTime';

jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));

/* Issue 543: the Table of a Global runsheet reads on the campus's clock, as its prep line and Cards do. */

// As after a moment on the page: the Table then shows at the press (issue 545).
beforeAll(() => loadStyles());

it.each([true, false])('shows the start, the prep line and the planned end on Brisbane’s clock (may edit: %s)', (canEdit) => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
  render(<Screen world={world({ canEdit })} globalTime={globalViewerTime('2027-01-20', 9 * 60, 'BNE')} prep={{ event: 9 * 60, dateKey: '2027-01-20' }} />);
  fireEvent.click(screen.getByRole('button', { name: 'Table' }));
  expect(document.querySelector('.v3-bk-grid .tc-act-time, .v3-bk-grid tbody th')).toHaveTextContent('10:00 AM');
  expect(document.querySelector('.v3-bk-foot .v3-prep')).toBeNull();
  expect(document.querySelector('.v3-bk-end')).toHaveTextContent('Planned end 12:46 PM');
});
