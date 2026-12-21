import { safeHref } from './safeHref';

describe('safeHref', () => {
  it.each(['javascript:alert(1)', 'JaVaScRiPt:alert(1)', ' \tjavascript:alert(1)', '\u0001javascript:alert(1)', 'data:text/html,hello', 'vbscript:msgbox(1)', '/relative', 'relative.pdf'])('rejects %p', (url) => {
    expect(safeHref(url)).toBeNull();
  });

  it.each([['http://EXAMPLE.com', 'http://example.com/'], ['https://example.com/a b', 'https://example.com/a%20b']])('normalizes %p', (url, expected) => {
    expect(safeHref(url)).toBe(expected);
  });
});
