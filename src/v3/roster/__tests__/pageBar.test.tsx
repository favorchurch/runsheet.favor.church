/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { render } from '@testing-library/react';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { RosterScreen } from '../RosterScreen';

// The shell lays the page bar and the offline strip out as direct children of .v3-main (its
// .v3-main:has(> .v3-offline-strip) rule), so Roster must not wrap them.
describe('Roster page bar and offline strip', () => {
  it.each([
    ['offline', false, ['v3-offline-strip', 'v3-top', 'v3-page']],
    ['online', true, ['v3-top', 'v3-page']],
  ])('%s: the strip, the bar and the page are direct children of main', (_name, online, classes) => {
    const { container } = render(
      <main className="v3-main">
        <RosterScreen today={FIXTURE_TODAY} data={{ state: 'ready', assignments: volunteerAssignments() }} respond={fixtureRespond} online={online} />
      </main>,
    );
    const main = container.querySelector('main') as HTMLElement;
    const children = Array.from(main.children).filter((el) => !el.matches('[role="dialog"]'));
    expect(children.slice(0, classes.length).map((el) => classes.find((c) => el.classList.contains(c)))).toEqual(classes);
    expect(main.querySelector(':scope > header.v3-top')).not.toBeNull();
    expect(main.querySelector(':scope > .v3-page')).not.toBeNull();
  });
});
