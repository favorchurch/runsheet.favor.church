import { describe, expect, it } from '@jest/globals';
import { findDisallowedMarkup } from './richTextGuard';

describe('findDisallowedMarkup', () => {
  it.each([
    [''],
    ['plain text'],
    ['<p>Hello <strong>bold</strong> <em>it</em> <u>u</u> <s>s</s></p>'],
    ['<p style="text-align: center"><span style="color: rgb(255, 0, 0)">red</span></p>'],
    ['<ul><li>one</li></ul><ol><li>two</li></ol><br>'],
    ['<a href="https://favor.church" target="_blank" rel="noopener" class="runsheet-cell-link" data-cell-url="https://x.test">x</a>'],
    ['<p data-foo="1" aria-label="note">kept by DOMPurify</p>'],
    ['5 &lt; 6 and a &amp; b'],
  ])('accepts sanitised output %j', (html) => expect(findDisallowedMarkup(html)).toBeNull());

  it.each([
    ['<script>alert(1)</script>', /<script>/],
    ['<img src=x onerror=alert(1)>', /<img>/],
    ['<iframe src="https://x"></iframe>', /<iframe>/],
    ['<svg><g/></svg>', /<svg>/],
    ['<p onclick="alert(1)">x</p>', /onclick/],
    ['<a href="javascript:alert(1)">x</a>', /unsafe link/],
    ['<a href=" JaVaScRiPt:alert(1)">x</a>', /unsafe link/],
    ['<a href="&#106;avascript:alert(1)">x</a>', /unsafe link/],
    ['<a href="java\tscript:alert(1)">x</a>', /unsafe link/],
    ['<a href="data:text/html,x">x</a>', /unsafe link/],
    ['<span style="background: url(https://x)">x</span>', /unsafe style/],
    ['<!-- comment --><p>x</p>', /comments/],
    ['<p id="x">x</p>', /id attribute/],
  ])('rejects %j', (html, reason) => expect(findDisallowedMarkup(html)).toMatch(reason));
});
