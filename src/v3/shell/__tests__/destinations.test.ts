import { CalendarDaysIcon, HomeIcon, MusicalNoteIcon, QueueListIcon } from '@heroicons/react/24/outline';
import { DESTINATIONS, destinationFor } from '../destinations';

describe('destinations', () => {
  it('lists Home, Roster, Services and Songs in order, with no Runsheet tab', () => {
    expect(DESTINATIONS.map((d) => [d.label, d.href])).toEqual([
      ['Home', '/'],
      ['Roster', '/roster'],
      ['Services', '/services'],
      ['Songs', '/songs'],
    ]);
  });

  it('uses the Heroicons outline set, Songs with the music note', () => {
    expect(DESTINATIONS.map((d) => d.Icon)).toEqual([HomeIcon, CalendarDaysIcon, QueueListIcon, MusicalNoteIcon]);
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
    // An open service and the old /runsheet tab path both highlight Services.
    ['/services/123', 'services'],
    ['/services/123/', 'services'],
    ['/services/123?from=home', 'services'],
    ['/runsheet', 'services'],
    ['/runsheet?service=4', 'services'],
    ['/songs', 'songs'],
    ['/songs?song=12', 'songs'],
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
