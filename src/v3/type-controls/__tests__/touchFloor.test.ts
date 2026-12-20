import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.join(__dirname, '../type-controls.css'), 'utf8');

/** iOS zooms into a focused field under 16px: on touch the cells being typed in never go below Default. */
describe('type-controls.css on touch screens', () => {
  const at = css.indexOf('@media (pointer: coarse)');
  const block = css.slice(at);

  it('floors every editable grid field at the Default size while the read view scales', () => {
    expect(at).toBeGreaterThan(0);
    for (const selector of [
      '.v3 .v3-bk-grid tbody input',
      '.v3 .v3-bk-grid tbody textarea',
      '.v3 .v3-bk-grid tbody .v3-bk-on .v3-rte-c',
      '.v3 .v3-bk-num .tc-dur .tc-dur-size',
    ]) {
      expect(block).toContain(selector);
    }
    expect(block).toContain('font-size: max(var(--tc-b), var(--t-b))');
  });

  it('is the last rule in the file, so it wins over the rules that set those fields\' font', () => {
    expect(css.slice(0, at)).toContain('font: inherit');
    expect(block.slice(block.indexOf('}\n}') + 3).trim()).toBe('');
  });
});

describe('the Aa text sheet with reduced motion (issue 346 review F4)', () => {
  const open = css.slice(css.indexOf(".v3 [data-motion='reduced'] .tc-float[data-open] .tc-sheet {")).split('}')[0];

  it('drops the open clip-path, so the sheet fades in whole instead of staying cut to the circle', () => {
    expect(open).toContain('clip-path: none');
    expect(open).toContain('opacity: 1');
  });
});

describe('the Aa text sheet when closed (issue 346)', () => {
  const rule = (selector: string) => css.slice(css.indexOf(selector)).split('}')[0];

  it('is hidden, so it cannot be focused or read, and only after its shrink has finished', () => {
    const closed = rule('.v3 .tc-sheet {');
    expect(closed).toContain('visibility: hidden');
    expect(closed).toMatch(/visibility 0s linear var\(--m-exit-d\)/);
    expect(rule('.v3 .tc-float[data-open] .tc-sheet {')).toContain('visibility: visible');
  });

  it('grows and shrinks with the stamped motion tokens and animates no colour', () => {
    expect(rule('.v3 .tc-float[data-open] .tc-sheet {')).toContain('clip-path var(--m-effects-d) var(--m-effects)');
    expect(rule('.v3 .tc-sheet {')).toContain('clip-path var(--m-exit-d) var(--m-exit)');
    expect(rule('.v3 .tc-aa {')).toContain('transform var(--m-effects-fast-d) var(--m-effects-fast)');
    expect(rule('.v3 .tc-aa:active {')).toContain('transform var(--d-press) var(--ease)');
  });
});
