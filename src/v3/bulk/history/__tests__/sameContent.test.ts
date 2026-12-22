/**
 * @jest-environment jsdom
 */
import { sameContent } from '../sameContent';

describe('sameContent', () => {
  it('reads list items with and without paragraphs, and a trailing empty paragraph, as the same content', () => {
    expect(sameContent('<p>Pray</p><ul><li>Tithes</li></ul>', '<p>Pray</p><ul><li><p>Tithes</p></li></ul><p></p>')).toBe(true);
  });

  it('tells different text, marks and structure apart', () => {
    expect(sameContent('<p>Pray</p>', '<p>Pray more</p>')).toBe(false);
    expect(sameContent('<p>Pray</p>', '<p><strong>Pray</strong></p>')).toBe(false);
    expect(sameContent('<p>Pray</p>', '<ul><li>Pray</li></ul>')).toBe(false);
  });

  it('treats identical strings as the same without parsing', () => {
    expect(sameContent('', '')).toBe(true);
    expect(sameContent('<p>a</p>', '<p>a</p>')).toBe(true);
  });
});
