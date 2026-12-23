import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.join(__dirname, '../workspace.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rule = (selector: string) => css.slice(css.indexOf(selector + ' {')).split('}')[0];

/** Issue 346 review F3: at the smallest text size a one-line row is shorter than its swipe buttons. */
describe('a swipeable row at the smallest text size', () => {
  it('is never shorter than the 44px swipe buttons', () => {
    expect(rule('.v3 .v3-ws-item:has(> .v3-ws-act) .v3-ws-slide')).toContain('min-height: var(--touch)');
  });

  it('hides the swipe buttons unless the row is open or moving, so no colour bleeds at its edge (377)', () => {
    expect(rule(".v3 .v3-ws-item:not([data-swipe], [data-moved]) .v3-ws-act")).toContain('visibility: hidden');
  });

  it('clips the button labels to the row, so none hang below it', () => {
    expect(rule('.v3 .v3-ws-act')).toContain('overflow: hidden');
  });
});
