'use client';

import { CheckCircleIcon, ClockIcon, ListBulletIcon, MapPinIcon } from '@heroicons/react/24/outline';
import { AssignmentRow, DateTile, Tag } from '@/v3/ui';
import { AppShell } from '../AppShell';
import { PageHeader } from '../PageHeader';
import '../shell.css';
import './m01.css';

const VOLUNTEER = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };

const NEEDS_RESPONSE = [
  { id: 'a2', weekday: 'FRI', day: 18, label: 'Friday 18 December', title: 'Favor Youth Night · 7:00 PM', meta: 'Monitor Engineer · Audio' },
  { id: 'a3', weekday: 'SUN', day: 20, label: 'Sunday 20 December', title: 'Sunday Service · 11:00 AM', meta: 'FOH Engineer · Audio' },
  {
    id: 'a4',
    weekday: 'THU',
    day: 24,
    label: 'Thursday 24 December',
    title: 'Christmas Eve Candlelight Service · 6:00 PM',
    meta: 'Audio Assistant, Wireless and Stage Patch · Audio',
  },
];

const COMING_UP = [
  { id: 'a5', weekday: 'SUN', day: 3, label: 'Sunday 3 January', title: 'Kids Church · 9:00 AM', meta: 'Kids Tech · Kids Production' },
  { id: 'a6', weekday: 'SUN', day: 10, label: 'Sunday 10 January', title: 'Sunday Service · 4:00 PM', meta: 'FOH Engineer · Audio' },
];

/**
 * M01 "Home, volunteer" (390 wide; also captured at tablet and desktop): the app shell with Home
 * current and a Roster count of 3, around a fixture Home body. Fixture data only.
 */
export function M01HomeVolunteer() {
  return <HomeVolunteer collapsed={false} />;
}

/** D22: the same screen with the rail collapsed to 72, at rest. */
export function D22SidebarCollapsed() {
  return <HomeVolunteer collapsed />;
}

function HomeVolunteer({ collapsed }: { collapsed: boolean }) {
  return (
    <AppShell user={VOLUNTEER} rosterCount={3} current="home" initialCollapsed={collapsed}>
      <PageHeader title="Home" sub="Sunday 13 December · Manila" />
      <div className="v3-page">
        <section className="v3-fx-sec" aria-labelledby="fx-serving">
          <div className="v3-fx-sec-h">
            <h2 id="fx-serving">Your serving</h2>
            <a href="#roster">Roster</a>
          </div>
          <article className="v3-fx-next" aria-label="Your next assignment">
            <div className="v3-fx-next-k">
              <b>Today · 9:00 AM</b>
              <Tag tone="ok" icon={<CheckCircleIcon aria-hidden="true" className="v3-ic-s" />}>
                Confirmed
              </Tag>
            </div>
            <h3>Sunday Service</h3>
            <p className="v3-fx-next-role">FOH Engineer · Audio</p>
            <div className="v3-fx-next-meta">
              <span>
                <ClockIcon aria-hidden="true" className="v3-ic-s" />
                Call time 7:30 AM
              </span>
              <span>
                <MapPinIcon aria-hidden="true" className="v3-ic-s" />
                Main Auditorium, Manila
              </span>
            </div>
            <div className="v3-btns">
              <a className="v3-btn v3-btn-primary" href="#runsheet">
                <ListBulletIcon aria-hidden="true" className="v3-ic" />
                Open runsheet
              </a>
              <button type="button" className="v3-btn v3-btn-quiet">
                Details
              </button>
            </div>
          </article>

          <h3 className="v3-fx-group-h">Needs your response ({NEEDS_RESPONSE.length})</h3>
          <ul className="v3-rows v3-fx-rows">
            {NEEDS_RESPONSE.map((a) => (
              <AssignmentRow
                key={a.id}
                state="needsResponse"
                date={<DateTile weekday={a.weekday} day={a.day} month={a.label.endsWith('January') ? 'Jan' : 'Dec'} label={a.label} />}
                title={a.title}
                meta={a.meta}
                onAccept={() => undefined}
                onDecline={() => undefined}
              />
            ))}
          </ul>

          <h3 className="v3-fx-group-h">Coming up</h3>
          <ul className="v3-rows v3-fx-rows">
            {COMING_UP.map((a) => (
              <AssignmentRow
                key={a.id}
                state="confirmed"
                date={<DateTile weekday={a.weekday} day={a.day} month="Jan" label={a.label} />}
                title={a.title}
                meta={a.meta}
              />
            ))}
          </ul>
        </section>
      </div>
    </AppShell>
  );
}
