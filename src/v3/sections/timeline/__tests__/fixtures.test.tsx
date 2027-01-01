/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen } from '@testing-library/react';
import { R6Screen, type R6Options } from '@/v3/live-edit/fixtures/screens';
import { SECTION_ROW } from '../../fixtures/rows';
import { ACT } from '@/v3/workspace/fixtures/data';

/* The section scenes of /dev/v3/S255-* draw the headings their pictures are named for. */

jest.mock('@/v3/actions/actions.css', () => ({}));
jest.mock('@/v3/bulk/bulk.css', () => ({}));
jest.mock('@/v3/editor/editor.css', () => ({}));
jest.mock('@/v3/songs/key/key.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/sync/sync.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ prefetch: jest.fn(), push: jest.fn(), refresh: jest.fn() }) }));

const BEFORE_IT_STARTS: R6Options = { service: 'sun9', clock: 'before', sections: 'sections' };
/** The compare toggles come once the day's other services are loaded, slow on a busy machine. */
const LOAD = { timeout: 15_000 };
const headings = () => Array.from(document.querySelectorAll('.v3-ws-list > li.v3-sec .v3-act-title'), (el) => el.textContent);

beforeEach(() => {
  jest.spyOn(window, 'scrollTo').mockImplementation(() => undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

it.each([
  ['a section scene clears the column names under the header', { sections: 'sections', reveal: SECTION_ROW.fastSongs }, -127],
  ['a render without sections keeps its scroll', { sections: undefined, reveal: ACT.fastSongs }, -100],
] as const)('%s', (_what, options, top) => {
  jest.useFakeTimers();
  // jsdom lays nothing out: the header is 100 high and the column names 27.
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return this.classList.contains('v3-ws-top') ? 100 : this.classList.contains('v3-ws-cols') ? 27 : 0;
  });
  render(<R6Screen {...BEFORE_IT_STARTS} {...options} />);
  act(() => {
    jest.advanceTimersByTime(100);
  });
  expect(window.scrollTo).toHaveBeenLastCalledWith(0, top);
});

it('draws the five headings of a runsheet with sections, and the compare toggles', async () => {
  render(<R6Screen {...BEFORE_IT_STARTS} />);
  expect(headings()).toEqual(['Pre-service', 'Fast Songs', 'Welcome', 'Slow Songs', 'Message']);
  expect(await screen.findByRole('button', { name: /^Compare with .*11:00 AM/ }, LOAD)).toHaveTextContent('11AM');
});

it('draws a runsheet of today without any', () => {
  render(<R6Screen {...BEFORE_IT_STARTS} sections="before" />);
  expect(headings()).toEqual([]);
  expect(screen.getByText('Fast Songs')).toBeInTheDocument();
});

it('draws the template under its own name', () => {
  render(<R6Screen service="t1" sections="sections" />);
  expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Sunday with sections');
  expect(headings()).toHaveLength(5);
});

it('draws the running heading above the first activity shown with Earlier hidden', () => {
  render(<R6Screen {...BEFORE_IT_STARTS} clock="during" hideEarlier />);
  expect(headings()).toEqual(['Message']);
});

it('opens a section on its own people and notes', () => {
  render(<R6Screen {...BEFORE_IT_STARTS} expanded={[SECTION_ROW.fastSongs]} />);
  expect(screen.getByRole('button', { name: /^Fast Songs/ })).toHaveAttribute('aria-expanded', 'true');
  expect(screen.getByText('Team notes')).toBeInTheDocument();
});
