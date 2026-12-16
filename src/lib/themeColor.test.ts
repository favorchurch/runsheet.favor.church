import fs from 'fs';
import path from 'path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { THEME_COLOR } from './theme-color';
import RootLayout, { viewport } from '@/app/layout';

jest.mock('../app/globals.css', () => ({}), { virtual: true });

const tokensCss = fs.readFileSync(path.resolve(__dirname, '../v3/styles/tokens.css'), 'utf8');
const v3Css = fs.readFileSync(path.resolve(__dirname, '../v3/styles/v3.css'), 'utf8');

describe('browser theme colour', () => {
  it('equals the --nav-bg header token', () => {
    const match = tokensCss.match(/--nav-bg:\s*(#[0-9a-fA-F]{6})\s*;/);
    expect(match).not.toBeNull();
    expect(THEME_COLOR.toLowerCase()).toBe(match![1].toLowerCase());
  });

  it('is the phone root background (Android Chrome colours its bottom nav bar from it), on screen and off iOS only', () => {
    const rule = v3Css.match(
      /@supports not \(-webkit-touch-callout: none\) \{\s*@media screen and \(hover: none\) and \(pointer: coarse\) \{\s*:root:has\(> body > \.v3\),\s*:root:has\(> body > \.v3\) body \{\s*background-color: var\(--nav-bg\) !important;/,
    );
    expect(rule).not.toBeNull();
  });

  it('keeps V3 screens from panning sideways onto the green root', () => {
    expect(v3Css).toMatch(/\.v3 \{[^}]*overflow-x: clip;/);
  });

  it('is what the root layout exports as the viewport theme colour', () => {
    expect(viewport.themeColor).toBe(THEME_COLOR);
  });

  it('is also in the markup of the root layout, not only in the viewport export Next ties to each page', () => {
    const html = renderToStaticMarkup(createElement(RootLayout, null, 'page'));
    const head = html.slice(html.indexOf('<head>'), html.indexOf('</head>'));
    expect(head).toContain(`<meta name="theme-color" content="${THEME_COLOR}"/>`);
  });
});
