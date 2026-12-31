/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import { MG32EditorGrowMid, MG33EditorOpen, MG34EditorReturnMid, MGT3PanelSlideMid } from '../fixtures/screens';

jest.mock('../editor.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('@/v3/workspace/workspace.css', () => ({}));
jest.mock('@/v3/bulk/bulk.css', () => ({}));
jest.mock('@/v3/sync/sync.css', () => ({}));

const row = (top: number) => ({ top, bottom: top + 86, left: 0, right: 390, width: 390, height: 86, x: 0, y: top, toJSON: () => ({}) }) as DOMRect;

beforeEach(() => {
  // The rich text fields read scroll positions through elementFromPoint, which jsdom lacks.
  document.elementFromPoint = () => null;
  Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true, writable: true });
  Object.defineProperty(window, 'innerHeight', { value: 844, configurable: true, writable: true });
  HTMLElement.prototype.getBoundingClientRect = function getBoundingClientRect(this: HTMLElement) {
    if (this.classList.contains('v3-ed')) return { ...row(0), bottom: 844, height: 844 } as DOMRect;
    return this.dataset.flip ? row(540) : row(0);
  };
});

afterEach(() => {
  delete (document as { elementFromPoint?: unknown }).elementFromPoint;
  delete (HTMLElement.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
  delete (HTMLElement.prototype as { animate?: unknown }).animate;
});

function frame() {
  const calls: HTMLElement[] = [];
  HTMLElement.prototype.animate = function animate(this: HTMLElement) {
    calls.push(this);
    return { finished: Promise.resolve(), cancel: () => undefined } as unknown as Animation;
  };
  return {
    /** What the editor itself (not the timeline rows) animated. */
    animate: () => calls.filter((el) => el.closest('.v3-ed, .v3-ed-scrim') !== null || el.classList.contains('v3-ed-scrim')),
    section: () => document.querySelector('.v3-ed') as HTMLElement,
    held: () => document.querySelector('[data-flip="a6"]') as HTMLElement,
  };
}

describe('editor motion fixtures (MG-32, MG-33, MG-34, MG-D6, MG-T3)', () => {
  it('MG-32 draws the editor part-way out of the Fast Songs row, fully opaque, and plays nothing', () => {
    const { animate, section, held } = frame();
    render(<MG32EditorGrowMid />);
    // 63% of the way from the row's rectangle (top 540, bottom 218 from the end) to full screen.
    expect(section().style.clipPath).toBe('inset(199.8px 0px 80.66px 0px round 4.44px)');
    expect(section().style.opacity).toBe('1');
    expect(section().querySelector('input')).toHaveValue('Fast Songs');
    expect(held()).toHaveAttribute('data-held', 'true');
    expect(animate()).toEqual([]);
  });

  it('MG-33, MG-D6 and MG-T3 draw the open editor at rest, the same Fast Songs row held', () => {
    const { animate, section, held } = frame();
    render(<MG33EditorOpen />);
    expect(section().style.clipPath).toBe('inset(0px 0px 0px 0px round 0px)');
    expect(section().style.opacity).toBe('1');
    expect(section().querySelector('input')).toHaveValue('Fast Songs');
    expect(held()).toHaveAttribute('data-held', 'true');
    expect(animate()).toEqual([]);
  });

  it('the open editor lists the same three songs the Fast Songs row names', () => {
    frame();
    render(<MG33EditorOpen />);
    const songs = document.querySelectorAll('.v3-ed .v3-ed-songs li');
    expect([...songs].map((li) => li.textContent)).toEqual(['Morning MerciesOriginal key G', 'Higher Than the HillsOriginal key A', 'Alive in UsOriginal key B']);
    expect(document.querySelector('.v3-ed')).toHaveTextContent('Add song');
  });

  it('MG-T3-mid draws the 600 to 1179 panel half way in from the right, scrim half in, nothing playing', () => {
    Object.defineProperty(window, 'innerWidth', { value: 834, configurable: true, writable: true });
    const { animate, section, held } = frame();
    render(<MGT3PanelSlideMid />);
    expect(section().style.translate).toBe('50% 0');
    expect(section().style.opacity).toBe('1');
    expect(document.querySelector('.v3-ed-scrim')).toHaveStyle({ opacity: '0.5' });
    expect(held()).toHaveAttribute('data-held', 'true');
    expect(animate()).toEqual([]);
  });

  it.each([
    ['MG-32', MG32EditorGrowMid],
    ['MG-33', MG33EditorOpen],
    ['MG-34', MG34EditorReturnMid],
  ])('%s draws the timeline behind the editor without the change strip or the preacher notes row, so nothing crosses the clip edge', (_id, Screen) => {
    const { section } = frame();
    const { container } = render(<Screen />);
    expect(section()).toBeInTheDocument();
    expect(container.querySelector('.v3-chg-bar')).toBeNull();
    expect(container).not.toHaveTextContent(/changes since you last opened/i);
    expect(container).not.toHaveTextContent('Preacher notes');
  });

  it('MG-34 draws the editor mostly collapsed into the row with its content fading', () => {
    const { animate, section } = frame();
    render(<MG34EditorReturnMid />);
    // 80% of the way back to the row: 20% of the way open.
    expect(section().style.clipPath).toBe('inset(432px 0px 174.4px 0px round 9.6px)');
    expect(section().style.opacity).toBe('0.35');
    expect(animate()).toEqual([]);
  });
});
