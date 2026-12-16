/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { render, screen, within } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { RosterScreen } from '../RosterScreen';

const read = (file: string) => fs.readFileSync(path.resolve(__dirname, file), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const rosterCss = read('../roster.css');
const sharedCss = read('../../styles/v3.css');

describe('Sending button label in a narrow row (F23)', () => {
  it('swaps the long label for "Sending" in a row under 480 px, like the status tag', () => {
    expect(rosterCss).toMatch(/@container asg-rows \(max-width: 29\.9375em\) \{[^@]*?\.v3-busy-long[^{]*\{\s*display: none;/);
    expect(rosterCss).toMatch(/@container asg-rows \(max-width: 29\.9375em\) \{[^@]*?\.v3-busy-short[^{]*\{\s*display: inline;/);
  });

  it('a busy button keeps the full accessible name and shows both labels for the swap', () => {
    const assignments = volunteerAssignments();
    render(
      <RosterScreen
        today={FIXTURE_TODAY}
        data={{ state: 'ready', assignments }}
        respond={fixtureRespond}
        online
        initial={{ ui: { 102: { phase: 'sending', response: 'accept', reasonValueId: null } } }}
      />,
    );
    const busy = screen.getAllByRole('button', { name: 'Sending to Rock' })[0];
    expect(busy).toHaveAttribute('aria-busy', 'true');
    expect(within(busy).getByText('Sending')).toHaveClass('v3-busy-short');
    expect(within(busy).getByText('Sending to Rock')).toHaveClass('v3-busy-long');
  });
});

describe('Toast under 900 px (F20)', () => {
  it('rides above the tab bar', () => {
    const block = sharedCss.match(/@media \(max-width: 899px\) \{\s*\.v3-toast \{([^}]*)\}/);
    expect(block?.[1]).toMatch(/(^|\s)bottom:\s*calc\(var\(--tab-h\) \+ env\(safe-area-inset-bottom\) \+ var\(--s3\)\);/);
  });
});
