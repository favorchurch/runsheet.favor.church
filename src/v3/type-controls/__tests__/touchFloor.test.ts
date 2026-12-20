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
