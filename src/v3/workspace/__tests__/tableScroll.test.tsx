/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { loadStyles } from '@/v3/editor/useStyledLayout';
import fs from 'fs';
import path from 'path';
import { Harness, clearMedia } from '@/v3/bulk/__fixtures__/harness';
import { fixturePlan } from '../fixtures/data';

jest.mock('@/v3/editor/styles', () => ({}));

/* Issue 520: in the Table view the table's scroller is the page's one scroller. */

const css = (rel: string) => fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const region = () => screen.getByRole('region', { name: /^Table view\./ });
const follows = (first: Element, second: Element) => Boolean(first.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING);
const viewButton = (name: string) => within(screen.getByRole('group', { name: 'View' })).getByRole('button', { name });

afterEach(clearMedia);

// As after a moment on the page: the Table then shows at the press (issue 545).
beforeAll(() => loadStyles());

describe('one scroll in the Table view (issue 520, A1, reading order)', () => {
  it.each([
    ['a planner', true],
    ['a view-only person', false],
  ])('draws the header, Key roles and the table inside one scroller, in that order, for %s', (_who, canEdit) => {
    render(<Harness plan={fixturePlan({ canEdit })} initial={{}} />);
    fireEvent.click(viewButton('Table'));
    const wrap = region();
    const header = document.querySelector('.v3-ws-top') as HTMLElement;
    const roles = document.querySelector('.v3-kr') as HTMLElement;
    const table = wrap.querySelector('.v3-bk-grid') as HTMLElement;
    for (const part of [header, roles, table]) expect(wrap).toContainElement(part);
    expect(follows(header, roles)).toBe(true);
    expect(follows(roles, table)).toBe(true);
    // A planner has a draft, and from 900 its foot stands below the scroller, after the Save bar (runsheet 542).
    const footNow = document.querySelector('.v3-bk-foot') as HTMLElement;
    expect(wrap.contains(footNow)).toBe(!canEdit);
    expect(follows(table, footNow)).toBe(true);
    // The position bar and "Show more columns" are one block, right before the table.
    const top = wrap.querySelector('.v3-bk-top') as HTMLElement;
    expect(top.nextElementSibling).toBe(table);
    expect(top).toContainElement(screen.getByRole('button', { name: 'Show more columns' }));
    // The header is drawn once.
    expect(document.querySelectorAll('.v3-ws-top')).toHaveLength(1);
  });

  it('leaves the header of the Cards view outside any scroller of its own', () => {
    render(<Harness initial={{}} />);
    fireEvent.click(viewButton('Cards'));
    expect(document.querySelector('.v3-bk-wrap')).toBeNull();
    expect(document.querySelector('.v3-ws > .v3-ws-top')).not.toBeNull();
  });

  it('gives a pressed view button its focus back on the header of the view it opens', () => {
    render(<Harness />);
    // A planner's harness starts in the Table view.
    for (const name of ['Cards', 'Table']) {
      const button = viewButton(name);
      act(() => button.focus());
      fireEvent.click(button);
      expect(viewButton(name)).toHaveAttribute('aria-pressed', 'true');
      expect(document.activeElement).toBe(viewButton(name));
    }
  });

  it('leaves the focus alone when the view button did not have it', () => {
    render(<Harness initial={{}} />);
    fireEvent.click(viewButton('Cards'));
    expect(viewButton('Cards')).toHaveAttribute('aria-pressed', 'true');
    expect(document.activeElement).toBe(document.body);
  });

  it('takes no focus later for a press on the view button already chosen', () => {
    render(<Harness />);
    const chosen = viewButton('Table');
    expect(chosen).toHaveAttribute('aria-pressed', 'true');
    act(() => chosen.focus());
    // The second press changes no state at all, so nothing is drawn for it.
    fireEvent.click(chosen);
    fireEvent.click(chosen);
    // Work goes on in the table: a cell opens, which draws the workspace again.
    const duration = within(screen.getByRole('table', { name: 'Table grid' })).getByRole('textbox', { name: 'Duration, MC2' });
    act(() => duration.focus());
    fireEvent.doubleClick(duration.closest('td')!);
    expect(duration.closest('td')).toHaveAttribute('data-editing');
    expect(document.activeElement).toBe(duration);
  });

  it('keys no rule on a direct child of the Table view that is no longer there (A8)', () => {
    for (const rel of ['bulk/bulk.css', 'workspace/workspace.css', 'type-controls/type-controls.css']) {
      expect(css(rel)).not.toMatch(/\.v3-ws-bulk[^,{]*>\s*\.v3-(ws-top|kr|chg-bar)/);
    }
  });

  it('gives Key roles above the table no scroller and no height cap, and the frame no scroll anchoring (A3)', () => {
    const body = /\.v3 \.v3-bk-lead \.v3-kr \.v3-ws-disc-b \{([^}]*)\}/.exec(css('workspace/workspace.css'))?.[1] ?? '';
    for (const declaration of ['max-height: none;', 'overflow: visible;', 'overscroll-behavior: auto;']) expect(body).toContain(declaration);
    expect(/\.v3 \.v3-bk-wrap \{([^}]*)\}/.exec(css('bulk/bulk.css'))?.[1]).toContain('overflow-anchor: none;');
  });
});
