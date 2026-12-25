import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.resolve(__dirname, '../../styles/v3.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The bodies of the @media blocks with this query, to the brace that closes each. */
function media(query: string): string {
  return css
    .split(`@media ${query} {`)
    .slice(1)
    .map((rest) => {
      let depth = 1;
      let at = 0;
      for (; at < rest.length && depth > 0; at += 1) depth += rest[at] === '{' ? 1 : rest[at] === '}' ? -1 : 0;
      return rest.slice(0, at - 1);
    })
    .join('\n');
}

const ROUNDED = /\.v3-sheet:not\(\.v3-sheet-full\) \.v3-sheet-f \{\s*border-bottom-left-radius: inherit;\s*border-bottom-right-radius: inherit;\s*\}/;

describe("the dialog footer's corners (issue 521, S1)", () => {
  it('follow the rounded corners of every dialog from 600 up, and not of a full-size one', () => {
    expect(media('(min-width: 600px)')).toMatch(ROUNDED);
  });

  it('are set nowhere else, so sheets under 600 are unchanged', () => {
    expect(css.match(/border-bottom-(?:left|right)-radius/g)).toHaveLength(2);
    expect(media('(max-width: 599px)')).not.toMatch(/v3-sheet-f(?![\w-])/);
  });
});
