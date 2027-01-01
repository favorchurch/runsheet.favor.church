/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { render } from '@testing-library/react';
import { PageHeader } from '../PageHeader';

it('marks only the page that asks for one row, and every rule for it is under that mark', () => {
  const header = (slim?: boolean) => render(<PageHeader title="Songs" sub="35 songs" slim={slim} />).container.querySelector('header')!;
  expect(header().className).toBe('v3-top');
  expect(header(true).className).toBe('v3-top v3-top-slim');
  const css = fs.readFileSync(path.resolve(__dirname, '../shell.css'), 'utf8');
  expect(css).toMatch(/\.v3 \.v3-main:has\(> \.v3-top-slim\) \{\s*--bar-h: calc\(var\(--page-bar-h-row\) \+ env\(safe-area-inset-top\)\);/);
});
