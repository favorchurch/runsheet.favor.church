/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import fs from 'fs';
import path from 'path';
import { render } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '@/v3/roster/fixtureData';
import { HomeScreen } from '../HomeScreen';

const css = fs.readFileSync(path.resolve(__dirname, '../home.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

describe('Home page bar', () => {
  it('is the first element of the screen so it can stay pinned', () => {
    const { container } = render(
      <HomeScreen
        today={FIXTURE_TODAY}
        campusName="Manila"
        canPlan={false}
        roster={{ state: 'ready', assignments: volunteerAssignments() }}
        respond={fixtureRespond}
        services={{ state: 'ready', items: [] }}
        changes={{ state: 'ready', items: [] }}
        online
      />,
    );
    const screen = container.querySelector('.v3-home-screen');
    expect(screen?.firstElementChild).toHaveClass('v3-top');
    expect(screen?.children[1]).toHaveClass('v3-page');
  });

  it('pins the bar at the top of the screen under 900 px, above the scrolling content', () => {
    const block = css.match(/@media \(max-width: 899px\) \{[^@]*?\.v3 \.v3-home-screen > \.v3-top \{([^}]*)\}/);
    expect(block).not.toBeNull();
    expect(block?.[1]).toMatch(/position:\s*sticky;/);
    expect(block?.[1]).toMatch(/top:\s*0;/);
    expect(block?.[1]).toMatch(/z-index:\s*var\(--z-bar\);/);
  });
});
