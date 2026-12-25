/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render, screen, within } from '@testing-library/react';
import fs from 'fs';
import path from 'path';
import { WorkspaceBar, type WorkspaceBarState } from '../WorkspaceBar';

/* Issue 520 (C1): the view buttons say Cards and Table under their icons. */

const css = fs.readFileSync(path.join(__dirname, '../../workspace/workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const tokens = fs.readFileSync(path.join(__dirname, '../../styles/tokens.css'), 'utf8');
/** Every declaration block of exactly this selector, in file order. */
const rules = (selector: string) =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].filter(([, selectors]) => selectors.split(',').some((s) => s.trim() === selector)).map(([, , body]) => body);

describe('the view buttons (issue 520)', () => {
  it.each<WorkspaceBarState>(['edit', 'live-edit', 'view'])('show Cards and Table as their only names, in the %s bar', (state) => {
    render(<WorkspaceBar state={state} layout="bulk" onEdit={() => undefined} onFinish={() => undefined} onLayoutChange={() => undefined} />);
    const buttons = within(screen.getByRole('group', { name: 'View' })).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Cards', 'Table']);
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    for (const button of buttons) {
      // The name on screen is the name read out: nothing replaces or repeats it.
      expect(button).not.toHaveAttribute('aria-label');
      expect(button).not.toHaveAttribute('title');
      expect(button.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    }
  });

  it('size the name at a fixed 11 px on one line, bold when chosen, under the icon', () => {
    const [base] = rules('.v3 .v3-wsbar-li');
    for (const declaration of [
      'flex-direction: column;',
      'gap: var(--hair);',
      'min-width: var(--s7);',
      'height: var(--touch);',
      'padding: 0 var(--s1);',
      // The header's step, which the Runsheet text size never scales.
      'font-size: var(--t-badge);',
      'font-weight: 400;',
      'line-height: 1.1;',
      'white-space: nowrap;',
    ]) {
      expect(base).toContain(declaration);
    }
    expect(tokens).toMatch(/--t-badge: 11px;/);
    expect(rules(".v3 .v3-wsbar-li[aria-pressed='true']")[0]).toContain('font-weight: 700;');
  });

  it('are 44 high with an 18 px icon under 900, and 40 high with a 16 px icon from 900', () => {
    const [phoneIcon, wideIcon] = rules('.v3 .v3-wsbar-li .v3-ic');
    expect(phoneIcon).toContain('width: var(--badge);');
    expect(wideIcon).toContain('width: var(--ic-s);');
    const [, wide] = rules('.v3 .v3-wsbar-li');
    expect(wide.trim()).toBe('height: var(--cell);');
    expect(tokens).toMatch(/--badge: 18px;/);
    expect(tokens).toMatch(/--touch: 44px;/);
    expect(tokens).toMatch(/--cell: 40px;/);
  });
});
