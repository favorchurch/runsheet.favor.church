/**
 * The heading row's rules that no jsdom render can see (runsheet 255).
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const read = (file: string) => readFileSync(join(__dirname, '../../..', file), 'utf8');
/** The body of the rule whose selector list is exactly this. */
function rule(selector: string): string {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return read('sections/sections.css').match(new RegExp(`(?:^|[}\\n/])\\s*${escaped}\\s*\\{([^}]*)\\}`))?.[1] ?? '';
}
const HEADING = '.v3 .v3-ws .v3-ws-list';

it('reaches the workspace through its stylesheet', () => {
  expect(read('workspace/workspace.css')).toContain("@import '../sections/sections.css';");
});

it('gives a condensed heading the handle\'s width, so the set time never sits under it', () => {
  const grip = read('workspace/workspace.css').match(/\.v3 \.v3-act-grip \{[^}]*?\bwidth: ([^;]+);/)![1];
  expect(rule(`${HEADING} .v3-sec.v3-act-condensed .v3-act-h`)).toContain(`grid-template-columns: minmax(0, 1fr) auto ${grip};`);
});

it('gives the title the width of a heading swiped to Duplicate and Delete, and drops the set time', () => {
  expect(rule(`${HEADING} .v3-ws-item.v3-sec[data-swipe='end'] .v3-act-h`)).toContain('grid-template-columns: minmax(0, 1fr);');
  expect(rule(".v3 .v3-ws-item.v3-sec[data-swipe='end'] .v3-sec-t")).toContain('display: none;');
});

it('leaves a heading held by the editor, a selection or a drag to their own ground', () => {
  expect(rule(`${HEADING} .v3-ws-item.v3-sec:not([data-selected], [data-lifted], [data-held]) .v3-ws-slide`)).toContain('background: var(--bg);');
});
