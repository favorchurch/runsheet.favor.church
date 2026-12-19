import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.join(__dirname, '../type-controls.css'), 'utf8');

/** iOS zooms into a focused field under 16px: on touch the cells being typed in never go below Default. */
describe('type-controls.css on touch screens', () => {
  it('keeps every editable grid field at 16px or more while the read view scales', () => {
    const block = /@media \(pointer: coarse\) \{([\s\S]*?)\n\}/.exec(css)?.[1] ?? '';
    for (const selector of [
      '.v3 .v3-bk-grid tbody input',
      '.v3 .v3-bk-grid tbody textarea',
      '.v3 .v3-bk-grid tbody .v3-bk-on .v3-rte-c',
      '.v3 .v3-bk-num .tc-dur .tc-dur-size input',
    ]) {
      expect(block).toContain(selector);
    }
    expect(block).toContain('font-size: max(var(--tc-b), var(--t-b))');
  });
});
