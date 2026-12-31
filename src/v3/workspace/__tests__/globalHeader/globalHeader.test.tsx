/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { render, screen } from '@testing-library/react';
import { fixturePlan } from '../../fixtures/data';
import { F543SheetBrisbane, F543SheetEditor, F543SheetViewer } from '../../fixtures/global';
import { ServiceWorkspace } from '../../ServiceWorkspace';

jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('../../workspace.css', () => ({}));
jest.mock('@/v3/editor/styles', () => ({}));
jest.mock('@/v3/draft/ui/styles', () => ({}));
jest.mock('next/navigation', () => ({
  useRouter: () => ({ prefetch: jest.fn(), refresh: jest.fn(), push: jest.fn(), replace: jest.fn() }),
  usePathname: () => '/services/2400',
}));

beforeAll(() => {
  window.scrollTo = () => undefined;
});

const header = () => document.querySelector('.v3-ws-top')!;
const sub = () => header().querySelector('.v3-ws-sub')!;

describe('the header of a Global runsheet', () => {
  it('carries the mark in its second line, written once, with the time and date', () => {
    render(<F543SheetViewer />);
    expect(header()).toHaveAttribute('data-global');
    expect(sub()).toHaveClass('v3-ws-sub-global');
    expect(sub().querySelector('.v3-gm')).toHaveTextContent('Global');
    expect(sub()).toHaveTextContent(/^6PM · Wed 20 Jan · Global$/);
  });

  it('keeps "Updated" for a screen reader apart from the time, which a phone shows alone', () => {
    render(<F543SheetBrisbane />);
    const word = header().querySelector('.v3-ws-upd-word')!;
    expect(word).toHaveTextContent('Updated');
    expect(word.parentElement).toHaveTextContent(/^Updated 9:46 AM$/);
  });

  it('gives a viewer Share and Export PDF, and nothing to edit, restore or read in preacher notes', () => {
    render(<F543SheetViewer />);
    expect(screen.queryByText('Preacher notes')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Add activity' })).toBeNull();
    expect(screen.queryByRole('button', { name: /^Edit/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Table' })).toBeInTheDocument();
  });

  it('leaves the editor’s "Saved" as it was', () => {
    render(<F543SheetEditor />);
    expect(header()).toHaveTextContent('Saved');
    expect(header().querySelector('.v3-ws-upd-word')).toBeNull();
    expect(sub().querySelector('.v3-gm')).not.toBeNull();
  });

  it('leaves every other runsheet’s header without any of it', () => {
    render(<ServiceWorkspace plan={fixturePlan({ canEdit: false })} title="Sunday Service" time="9AM" date="Sun 20 Dec" sub="Manila" savedAt="9:46 AM" songs={{}} />);
    expect(header()).not.toHaveAttribute('data-global');
    expect(sub()).not.toHaveClass('v3-ws-sub-global');
    expect(header().querySelector('.v3-gm')).toBeNull();
    expect(header().querySelector('.v3-ws-upd-word')).toBeNull();
    expect(header()).toHaveTextContent('Updated 9:46 AM');
  });
});

describe('the header styles (S5)', () => {
  const css = fs.readFileSync(path.join(__dirname, '../../workspace.css'), 'utf8');

  it('wraps a Global title and second line instead of cutting them', () => {
    expect(css).toMatch(/\.v3 \.v3-ws-top\[data-global\] \.v3-svc-ttl h1,\s*\.v3 \.v3-ws-top\[data-global\] \.v3-ws-pick-t \{\s*white-space: normal;/);
    expect(css).toMatch(/\.v3 \.v3-ws-sub-global \.v3-gm \{\s*order: -1;/);
  });

  it('hides the word "Updated" from sight under 600 only', () => {
    expect(css).toMatch(/@media \(max-width: 599px\) \{\s*\.v3 \.v3-ws-upd-word \{\s*position: absolute;/);
  });
});
