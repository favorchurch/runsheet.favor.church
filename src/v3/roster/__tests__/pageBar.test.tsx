/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { render } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { RosterScreen } from '../RosterScreen';

const css = fs.readFileSync(path.resolve(__dirname, '../roster.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('Roster page bar (F5)', () => {
  it('is the first element of the screen, ahead of the calendar, so it can stay pinned', () => {
    const { container } = render(
      <RosterScreen today={FIXTURE_TODAY} data={{ state: 'ready', assignments: volunteerAssignments() }} respond={fixtureRespond} online />,
    );
    const screen = container.querySelector('.v3-roster-screen');
    expect(screen).not.toBeNull();
    expect(screen?.firstElementChild).toHaveClass('v3-top');
    const header = screen?.querySelector('.v3-top');
    const calendar = screen?.querySelector('.v3-roster-cal');
    expect(header?.compareDocumentPosition(calendar as Node)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('pins the bar at the top of the screen under 900 px, above the scrolling content', () => {
    const block = css.match(/@media \(max-width: 899px\) \{\s*\.v3 \.v3-roster-screen > \.v3-top \{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block?.[1]).toMatch(/position:\s*sticky;/);
    expect(block?.[1]).toMatch(/top:\s*0;/);
    expect(block?.[1]).toMatch(/z-index:\s*var\(--z-bar\);/);
  });

  it('keeps the offline strip ahead of the bar and the bar ahead of the page when offline', () => {
    const { container } = render(
      <RosterScreen today={FIXTURE_TODAY} data={{ state: 'ready', assignments: volunteerAssignments() }} respond={fixtureRespond} online={false} />,
    );
    const [strip, bar, page] = Array.from(container.querySelector('.v3-roster-screen')?.children ?? []);
    expect(strip).toHaveClass('v3-offline-strip');
    expect(bar).toHaveClass('v3-top');
    expect(page).toHaveClass('v3-page');
  });
});
