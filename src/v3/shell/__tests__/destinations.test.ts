import { CalendarDaysIcon, DocumentTextIcon, HomeIcon, QueueListIcon } from '@heroicons/react/24/outline';
import { DESTINATIONS, destinationFor } from '../destinations';

describe('destinations (SPEC section 5)', () => {
  it('lists Home, Roster, Services and Runsheet in order', () => {
    expect(DESTINATIONS.map((d) => [d.label, d.href])).toEqual([
      ['Home', '/'],
      ['Roster', '/roster'],
      ['Services', '/services'],
      ['Runsheet', '/runsheet'],
    ]);
  });

  it('loads only the Runsheet tab ahead of the first tap', () => {
    expect(DESTINATIONS.map((d) => [d.id, d.prefetch])).toEqual([
      ['home', undefined],
      ['roster', undefined],
      ['services', undefined],
      ['runsheet', true],
    ]);
  });

  it('uses the Heroicons outline set, with the document icon for the Runsheet tab', () => {
    expect(DESTINATIONS.map((d) => d.Icon)).toEqual([HomeIcon, CalendarDaysIcon, QueueListIcon, DocumentTextIcon]);
  });

  it.each([
    ['/', 'home'],
    ['', 'home'],
    [null, 'home'],
    ['/?x=1', 'home'],
    ['/roster', 'roster'],
    ['/roster/', 'roster'],
    ['/services', 'services'],
    ['/services/templates', 'services'],
    ['/services/templates/9', 'services'],
    // Revision 6 (SPEC 13.1): an open service highlights the Runsheet tab, whichever entry was used.
    ['/services/123', 'runsheet'],
    ['/services/123/', 'runsheet'],
    ['/services/123?from=home', 'runsheet'],
    ['/runsheet', 'runsheet'],
    ['/runsheet?service=4', 'runsheet'],
  ])('%p belongs to %p', (path, id) => {
    expect(destinationFor(path)).toBe(id);
  });

  it.each(['/signin', '/create', '/rosters', '/servicesx', '/runsheets/1', '/dev/v3/M01'])(
    '%p has no current destination',
    (path) => {
      expect(destinationFor(path)).toBeNull();
    },
  );
});
