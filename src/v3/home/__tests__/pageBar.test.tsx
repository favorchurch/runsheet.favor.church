/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '@/v3/roster/fixtureData';
import { HomeScreen } from '../HomeScreen';

// The shell lays the page bar and the offline strip out as direct children of .v3-main (its
// .v3-main:has(> .v3-offline-strip) rule), so Home must not wrap them.
describe('Home page bar and offline strip', () => {
  it.each([
    ['offline', false, ['v3-offline-strip', 'v3-top', 'v3-page']],
    ['online', true, ['v3-top', 'v3-page']],
  ])('%s: the strip, the bar and the page are direct children of main', (_name, online, classes) => {
    const { container } = render(
      <main className="v3-main">
        <HomeScreen
          today={FIXTURE_TODAY}
          campusName="Manila"
          canPlan={false}
          roster={{ state: 'ready', assignments: volunteerAssignments() }}
          respond={fixtureRespond}
          services={{ state: 'ready', items: [] }}
          changes={{ state: 'ready', items: [] }}
          online={online}
        />
      </main>,
    );
    const main = container.querySelector('main') as HTMLElement;
    const children = Array.from(main.children).filter((el) => !el.matches('[role="dialog"]'));
    expect(children.slice(0, classes.length).map((el) => classes.find((c) => el.classList.contains(c)))).toEqual(classes);
    expect(main.querySelector(':scope > header.v3-top')).not.toBeNull();
    expect(main.querySelector(':scope > .v3-page')).not.toBeNull();
  });
});
