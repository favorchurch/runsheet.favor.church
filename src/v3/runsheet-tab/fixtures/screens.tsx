'use client';

import { useMemo, useState } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/workspace/workspace.css';
import { FIXTURE_SONGS, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import type { TeamViewId } from '@/v3/workspace/model';
import '../runsheet-tab.css';
import { RunsheetTab, type RunsheetTabProps } from '../RunsheetTab';
import { NoServiceToday } from '../states';

const BEA = { name: 'Bea Villanueva', initials: 'BV', campus: 'Manila', email: 'bea.villanueva@example.org' };

/** Sunday 13 Dec 2026, Manila. The fixture clock never moves. */
const TODAY = '2026-12-13';
const SERVICE = { title: 'Sunday Service', time: '9:00 AM', dateKey: TODAY, timeZone: 'Asia/Manila', campusName: 'Manila' };
const CHOICES = [
  { id: 2291, time: '9:00 AM', title: 'Sunday Service' },
  { id: 2292, time: '11:00 AM', title: 'Sunday Service' },
];

const at = (hour: number, minute: number) => ({ dateKey: TODAY, minutes: hour * 60 + minute });

interface Screen {
  clock: ReturnType<typeof at>;
  initial?: RunsheetTabProps['initial'];
  revealNow?: boolean;
}

function RunsheetScreen({ clock, initial, revealNow }: Screen) {
  const plan = useMemo(() => fixturePlan({ canEdit: false, entitled: false }), []);
  const [seen, setSeen] = useState(false);
  const [picked, setPicked] = useState(CHOICES[0].id);
  return (
    <AppShell user={BEA} rosterCount={3} current="runsheet">
      <RunsheetTab
        plan={{ ...plan, channelId: picked }}
        service={SERVICE}
        clock={clock}
        choices={CHOICES}
        onPickService={setPicked}
        songs={FIXTURE_SONGS}
        changes={seen ? undefined : fixtureChanges(() => setSeen(true))}
        offline={false}
        frozenClock
        revealNow={revealNow}
        initial={initial}
      />
    </AppShell>
  );
}

const view = (id: TeamViewId) => ({ view: id });

/** M29 "Runsheet, during service": 9:47 AM, Earlier shown, scrolled to the campus time line. */
export function M29RunsheetDuring() {
  return <RunsheetScreen clock={at(9, 47)} revealNow />;
}

/** M30 "Runsheet, Audio view": the same moment with the Audio team view. */
export function M30RunsheetAudioView() {
  return <RunsheetScreen clock={at(9, 47)} initial={view('audio')} revealNow />;
}

/** M31 "Runsheet, before service": 7:15 AM, nothing has elapsed, so no Earlier band and no time line. */
export function M31RunsheetBefore() {
  return <RunsheetScreen clock={at(7, 15)} />;
}

/** M56 and D20 "Earlier collapsed": the past rows fold into the header, the timeline starts at the time line. */
export function M56EarlierCollapsed() {
  return <RunsheetScreen clock={at(9, 47)} initial={{ hideEarlier: true }} />;
}

/** M57 and D09 "Earlier shown": the default, from the top of the page. */
export function M57EarlierShown() {
  return <RunsheetScreen clock={at(9, 47)} />;
}

/** M32 "No service today": names the next one. */
export function M32NoneToday() {
  return (
    <AppShell user={BEA} rosterCount={3} current="runsheet">
      <NoServiceToday next={{ title: 'Sunday Service', dateKey: '2026-12-20', time: '9:00 AM' }} />
    </AppShell>
  );
}
