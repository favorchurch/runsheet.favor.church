import fs from 'fs';
import path from 'path';
import { THEME_COLOR } from './theme-color';
import { viewport } from '@/app/layout';

jest.mock('../app/globals.css', () => ({}), { virtual: true });

const tokensCss = fs.readFileSync(path.resolve(__dirname, '../v3/styles/tokens.css'), 'utf8');

describe('browser theme colour', () => {
  it('equals the --nav-bg header token', () => {
    const match = tokensCss.match(/--nav-bg:\s*(#[0-9a-fA-F]{6})\s*;/);
    expect(match).not.toBeNull();
    expect(THEME_COLOR.toLowerCase()).toBe(match![1].toLowerCase());
  });

  it('is what the root layout exports as the viewport theme colour', () => {
    expect(viewport.themeColor).toBe(THEME_COLOR);
  });
});
