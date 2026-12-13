/** Fixture data for the desktop service workspace renders (D05, D16). All names are fictional. */

export interface FixtureActivity {
  id: string;
  start: string;
  duration: string;
  title: string;
  people?: string;
  sub?: string;
  change?: string;
}

export interface FixtureRole {
  role: string;
  person?: string;
}

export interface ServiceFixture {
  title: string;
  sub: string;
  savedAt: string;
  presence: Array<{ initials: string; name: string }>;
  changes: { count: number; latest: string };
  viewer: { name: string; initials: string; campus: string };
  rosterCount: number;
  activities: FixtureActivity[];
  roles: FixtureRole[];
}

export const SERVICE_FIXTURE: ServiceFixture = {
  title: 'Sunday Service · 9:00 AM',
  sub: 'Sun 13 Dec · Manila · Main Auditorium',
  savedAt: '9:46 AM',
  presence: [
    { initials: 'PR', name: 'Paolo Reyes' },
    { initials: 'HL', name: 'Hannah Lim' },
  ],
  changes: { count: 4, latest: '12 min ago' },
  viewer: { name: 'Mara Santos', initials: 'MS', campus: 'Manila' },
  rosterCount: 1,
  activities: [
    {
      id: 'a1',
      start: '8:00 AM',
      duration: '10 min',
      title: 'Runsheet Huddle',
      people: 'Mara Santos',
      sub: 'Service Producer walks the full flow with all team heads at the tech booth.',
    },
    {
      id: 'a2',
      start: '8:10 AM',
      duration: '15 min',
      title: 'All-In Huddle',
      people: 'Paolo Reyes',
      sub: 'Vision, prayer and reminders. Everyone in the main auditorium.',
    },
    { id: 'a3', start: '8:25 AM', duration: '5 min', title: 'All Teams Prep, Doors Open', sub: 'Final checks. Hosts to stations.' },
    { id: 'a4', start: '8:30 AM', duration: '26 min', title: 'Doors Open' },
    { id: 'a5', start: '8:56 AM', duration: '4 min', title: 'Pre-roll Starts' },
    {
      id: 'a6',
      start: '9:00 AM',
      duration: '15 min',
      title: 'Fast Songs',
      people: 'Ana Lopez, Carlo Mendoza',
      sub: 'Morning Mercies · Higher Than the Hills · Alive in Us',
    },
    { id: 'a7', start: '9:15 AM', duration: '3 min', title: 'MC1', people: 'Liza Ramos', sub: 'Welcome and invite for prayer.' },
    {
      id: 'a8',
      start: '9:18 AM',
      duration: '20 min',
      title: 'Slow Songs',
      people: 'Ana Lopez, Hannah Lim',
      sub: 'Steadfast · Anchor of My Soul · Even Here',
    },
    {
      id: 'a9',
      start: '9:38 AM',
      duration: '5 min',
      title: 'MC2',
      people: 'Migs Fernandez',
      sub: 'Pray out of worship Tithes and offerings New people welcome Next steps: Grow Class starts 10 January',
      change: 'Changed 29 min ago: Detail updated',
    },
    { id: 'a10', start: '9:43 AM', duration: '2 min', title: 'Just A Minute', people: 'Liza Ramos' },
  ],
  roles: [
    { role: 'Service Director', person: 'Paolo Reyes' },
    { role: 'Service Producer', person: 'Mara Santos' },
    { role: 'Assistant Service Producers' },
    { role: 'Stage Manager Captain', person: 'Carlo Mendoza' },
    { role: 'Assistant Stage Managers', person: 'Migs Fernandez' },
    { role: 'Music Director', person: 'Hannah Lim' },
    { role: 'Offstage Director', person: 'Tess Navarro-Villaseñor' },
    { role: 'Worship Leaders', person: 'Ana Lopez' },
    { role: 'Host Core Cap', person: 'Liza Ramos' },
    { role: 'Security Lead' },
  ],
};
