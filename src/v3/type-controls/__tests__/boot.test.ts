/**
 * @jest-environment jsdom
 */
import { TYPE_PREFS_BOOT, TYPE_PREFS_KEY } from '../prefs';

const html = () => document.documentElement;
/** Runs the inline boot script as the V3 root does, before paint. */
const boot = (saved: unknown) => {
  if (saved === undefined) window.localStorage.removeItem(TYPE_PREFS_KEY);
  else window.localStorage.setItem(TYPE_PREFS_KEY, typeof saved === 'string' ? saved : JSON.stringify(saved));
  new Function(TYPE_PREFS_BOOT)();
};

beforeEach(() => {
  html().removeAttribute('data-tc-size');
  html().removeAttribute('data-tc-font');
  window.localStorage.clear();
});

describe('TYPE_PREFS_BOOT', () => {
  it('sets nothing when nothing is saved, so each surface shows its own default font', () => {
    boot(undefined);
    expect(html().hasAttribute('data-tc-size')).toBe(false);
    expect(html().hasAttribute('data-tc-font')).toBe(false);
  });

  it('sets a picked font from the current format, Favorvetica included', () => {
    boot({ v: 2, size: -2, font: 'favor' });
    expect(html().getAttribute('data-tc-size')).toBe('-2');
    expect(html().getAttribute('data-tc-font')).toBe('favor');
    html().removeAttribute('data-tc-font');
    boot({ v: 2, size: 0, font: 'inter' });
    expect(html().getAttribute('data-tc-font')).toBe('inter');
  });

  it('sets no font for a current record without one', () => {
    boot({ v: 2, size: 3 });
    expect(html().getAttribute('data-tc-size')).toBe('3');
    expect(html().hasAttribute('data-tc-font')).toBe(false);
  });

  it("keeps a first-release Inter and reads a first-release 'favor' as never picked", () => {
    boot({ size: 0, font: 'inter' });
    expect(html().getAttribute('data-tc-font')).toBe('inter');
    html().removeAttribute('data-tc-font');
    boot({ size: 1, font: 'favor' });
    expect(html().getAttribute('data-tc-size')).toBe('1');
    expect(html().hasAttribute('data-tc-font')).toBe(false);
  });

  it('ignores garbage and an unknown font without throwing', () => {
    for (const saved of ['{not json', 'null', '42', { v: 2, size: 9, font: 'Comic Sans' }]) {
      expect(() => boot(saved)).not.toThrow();
      expect(html().hasAttribute('data-tc-size')).toBe(false);
      expect(html().hasAttribute('data-tc-font')).toBe(false);
    }
  });
});
