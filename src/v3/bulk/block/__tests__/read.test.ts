/**
 * @jest-environment jsdom
 */
import { BLOCK_ATTR, blockHtml, type ClipBlock } from '../format';
import { readBlock } from '../read';

/* Issue 671: the block on the clipboard is untrusted input, because any web page can put it there. */

const BLOCK: ClipBlock = {
  v: 1,
  columns: [
    { key: 'ACTIVITYTITLE', label: 'Activity', kind: 'title' },
    { key: 'DURATION', label: 'Duration', kind: 'minutes' },
    { key: 'PEOPLE', label: 'People', kind: 'people' },
    { key: 'LED WALL', label: 'LED / Live screens', kind: 'rich' },
  ],
  rows: [
    {
      cells: [
        { kind: 'title', title: 'Fast Songs', song: { id: 911, title: 'Morning Mercies', key: 'Bb-B', original: 'G' } },
        { kind: 'minutes', text: '2:30' },
        { kind: 'people', values: [{ key: 'PLATFORM', value: 'Ana Lopez' }] },
        { kind: 'rich', html: '<p><strong>Wide</strong></p><a href="https://example.org/" data-cell-url="https://example.org/" target="_blank" rel="noopener noreferrer" class="runsheet-cell-link">https://example.org/</a>' },
      ],
    },
    {
      section: true,
      cells: [
        { kind: 'title', title: 'Worship' },
        { kind: 'minutes', text: '' },
        { kind: 'people', values: [] },
        { kind: 'rich', html: '' },
      ],
    },
  ],
};

const html = (value: unknown) => '<table ' + BLOCK_ATTR + '="' + encodeURIComponent(typeof value === 'string' ? value : JSON.stringify(value)) + '"><tr><td>x</td></tr></table>';
/** The block with one thing changed. */
const bent = (change: (block: any) => void) => {
  const copy = JSON.parse(JSON.stringify(BLOCK));
  change(copy);
  return html(copy);
};

describe('readBlock', () => {
  it('reads back what was written, also once the browser has wrapped it', () => {
    expect(readBlock(blockHtml(BLOCK))).toEqual(BLOCK);
    expect(readBlock('<html><body><!--StartFragment-->' + blockHtml(BLOCK) + '<!--EndFragment--></body></html>')).toEqual(BLOCK);
  });

  it('is no block for other HTML or text', () => {
    expect(readBlock('')).toBeNull();
    expect(readBlock('<table><tr><td>Sheets</td></tr></table>')).toBeNull();
    expect(readBlock('<p>' + BLOCK_ATTR + '</p>')).toBeNull();
  });

  it('refuses what is not encoded JSON', () => {
    expect(readBlock('<table ' + BLOCK_ATTR + '="%E0%A4%A"></table>')).toBeNull();
    expect(readBlock(html('{not json'))).toBeNull();
    for (const value of ['null', '[]', '"v"', '7']) expect(readBlock(html(value))).toBeNull();
  });

  it.each<[string, (block: any) => void]>([
    ['another version', (b) => (b.v = 2)],
    ['no rows', (b) => (b.rows = [])],
    ['no columns', (b) => (b.columns = [])],
    ['too many rows', (b) => (b.rows = Array.from({ length: 501 }, () => b.rows[1]))],
    ['a row with a cell too few', (b) => b.rows[0].cells.pop()],
    ['a row with a cell too many', (b) => b.rows[0].cells.push(b.rows[0].cells[0])],
    ['a cell of another kind than its column', (b) => (b.rows[0].cells[1] = { kind: 'title', title: 'x' })],
    ['an unknown kind', (b) => (b.columns[3].kind = 'script')],
    ['a column key that is a prototype', (b) => (b.columns[3].key = '__proto__')],
    ['a column key with markup', (b) => (b.columns[3].key = '"><img>')],
    ['two columns of one key', (b) => (b.columns[3] = { ...b.columns[1], kind: 'rich' })],
    ['a title under another key', (b) => (b.columns[0].key = 'DESCRIPTION')],
    ['a person column key that is a prototype', (b) => (b.rows[0].cells[2].values[0].key = 'constructor')],
    ['a name that is no text', (b) => (b.rows[0].cells[2].values[0].value = { toString: 1 })],
    ['a song id that is text', (b) => (b.rows[0].cells[0].song.id = '911')],
    ['a song id below one', (b) => (b.rows[0].cells[0].song.id = -1)],
    ['a song id with a fraction', (b) => (b.rows[0].cells[0].song.id = 1.5)],
    ['a key that is no key', (b) => (b.rows[0].cells[0].song.key = 'G) <b>')],
    ['a title too long', (b) => (b.rows[0].cells[0].title = 'x'.repeat(100_001))],
  ])('refuses %s', (_, change) => {
    expect(readBlock(bent(change))).toBeNull();
  });

  it.each<[string, unknown]>([
    ['"yes"', 'yes'],
    ['false', false],
    ['1', 1],
    ['null', null],
    ['{}', {}],
  ])('refuses the whole block for a row whose section is %s', (_, section) => {
    expect(readBlock(bent((b) => (b.rows[0].section = section)))).toBeNull();
    // Also on the row that is a heading: one bad row is enough.
    expect(readBlock(bent((b) => (b.rows[1].section = section)))).toBeNull();
  });

  it.each<[string, unknown]>([
    ['a number', 7],
    ['an object', { toString: 1 }],
    ['empty', ''],
    ['blank', '   '],
    ['too long', 'G'.repeat(101)],
    ['a line break', 'G' + String.fromCharCode(10) + 'https://evil.example'],
    ['a zero byte', 'G' + String.fromCharCode(0)],
    ['a C1 control', 'G' + String.fromCharCode(0x85)],
  ])('drops only the label of an original key that is %s', (_, original) => {
    const read = readBlock(bent((b) => (b.rows[0].cells[0].song.original = original)));
    expect(read?.rows[0].cells[0]).toEqual({ kind: 'title', title: 'Fast Songs', song: { id: 911, title: 'Morning Mercies', key: 'Bb-B' } });
    expect(read?.rows).toHaveLength(2);
  });

  it('reads a block copied before songs carried their original key', () => {
    const read = readBlock(bent((b) => delete b.rows[0].cells[0].song.original));
    expect(read?.rows[0].cells[0]).toEqual({ kind: 'title', title: 'Fast Songs', song: { id: 911, title: 'Morning Mercies', key: 'Bb-B' } });
  });

  it('puts rich text through the sanitiser', () => {
    const read = readBlock(bent((b) => (b.rows[0].cells[3].html = '<p onclick="alert(1)">Hi<img src=x onerror="alert(1)"><script>alert(1)</script></p><iframe src="https://evil.example"></iframe>')));
    expect(read?.rows[0].cells[3]).toEqual({ kind: 'rich', html: '<p>Hi</p>' });
  });

  it('keeps no cell link that the link field would refuse or that could leave its attribute', () => {
    for (const url of ['javascript:alert(1)', 'data:text/html,x', "https://a.example/'onmouseover='x", 'https://a.example/<b>']) {
      const read = readBlock(bent((b) => (b.rows[0].cells[3].html = '<p>Hi</p><a data-cell-url="' + url.replace(/"/g, '&quot;') + '">link</a>')));
      const kept = read?.rows[0].cells[3];
      expect(kept?.kind === 'rich' && kept.html).not.toMatch(/javascript:|data:text|onmouseover='x"|<b>/);
    }
  });

  const rich = (html: string) => {
    const cell = readBlock(bent((b) => (b.rows[0].cells[3].html = html)))?.rows[0].cells[3];
    return cell?.kind === 'rich' ? cell.html : undefined;
  };

  it('keeps a cell link with an apostrophe in its address', () => {
    expect(rich('<p>Hi</p><a data-cell-url="https://a.example/O\'Brien">link</a>')).toContain('data-cell-url="https://a.example/O%27Brien"');
  });

  it('escapes words from before the editor once', () => {
    expect(rich('Stage < 5 mins')).toBe('<p>Stage &lt; 5 mins</p>');
  });

  it('keeps every word after a "<" that opens no whole tag, and leaves a tag a tag', () => {
    expect(rich('a <band b')).toBe('<p>a &lt;band b</p>');
    expect(rich('2 < 3')).toBe('<p>2 &lt; 3</p>');
    expect(rich('<p><strong>Wide</strong> shot</p>')).toBe('<p><strong>Wide</strong> shot</p>');
  });

  it('runs nothing and loads nothing while reading', () => {
    const spy = jest.fn();
    (window as unknown as { pwned: () => void }).pwned = spy;
    readBlock('<img src=x onerror="pwned()"><script>pwned()</script>' + blockHtml(BLOCK));
    expect(spy).not.toHaveBeenCalled();
    expect(document.body.innerHTML).toBe('');
  });
});
