'use client';

import { useEffect } from 'react';
import ServicesLoading from '@/app/(v3)/services/loading';
import { AppShell } from '@/v3/shell/AppShell';
import { GLOBAL_ROCK_REFUSED, GLOBAL_LOAD_ERROR, type GlobalEventView, type GlobalListData, type ViewerZone } from '../global/model';
import type { GlobalActions } from '../global/types';
import { ServicesScreen, type ServicesScreenProps } from '../ServicesScreen';
import { GLOBAL_EVENT_KEY, TEMPLATES, createdEvent, globalEvent } from './globalData';
import { FIXTURE_NOW, fixtureData, fixtureServiceActions, fixtureTemplateActions } from './data';
import '@/v3/shell/shell.css';
import '../services.css';
import '@/v3/templates/templates.css';

/*
 * G286-<id> renders (issue 286, coverage map M01 to M24, D01 to D10, T01): Services → Global. The
 * viewer's zone is explicit, so a Brisbane render shows the "6PM MNL" lines whatever zone the
 * machine running the gallery is in. The clock is the Services fixtures' clock.
 */

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const JOY = { name: 'Joy Villanueva', initials: 'JV', campus: 'Manila', email: 'joy.villanueva@example.org' };
const BEN = { name: 'Ben Carter', initials: 'BC', campus: 'Brisbane', email: 'ben.carter@example.org' };

const fakeActions: GlobalActions = {
  createGlobalRunsheet: async () => ({ ok: true, status: 'created', channelId: 7001, title: 'Global Prayer Night', guid: 'x', createdBy: 'Mara Santos' }),
};

type ListProps = NonNullable<NonNullable<ServicesScreenProps['global']>['listProps']>;

interface ScreenProps {
  user?: typeof MARA;
  zone?: ViewerZone;
  canCreate?: boolean;
  events?: GlobalEventView[];
  error?: string;
  campuses?: Array<'MNL' | 'BNE' | 'SEL'>;
  /** Start on the campus list instead of Global (the menu then offers Global). */
  campusFirst?: boolean;
  menuOpen?: boolean;
  listProps?: ListProps;
}

function Screen({
  user = MARA,
  zone = 'MNL',
  canCreate = true,
  events = [globalEvent()],
  error,
  campuses = ['MNL', 'BNE'],
  campusFirst = false,
  menuOpen = false,
  listProps,
}: ScreenProps) {
  useEffect(() => {
    if (menuOpen) document.querySelector<HTMLButtonElement>('.v3-campus-btn')?.click();
  }, [menuOpen]);
  const data: GlobalListData = { events, canCreate, templates: canCreate ? TEMPLATES : [], viewerZone: zone, ...(error ? { error } : {}) };
  const campusData = { ...fixtureData(true), campuses, initialCampus: campuses[0] };
  return (
    <AppShell user={user} rosterCount={1} current="services">
      <ServicesScreen
        data={canCreate || campusFirst ? campusData : { ...campusData, canPlan: false, groups: [], planning: [], templates: [] }}
        serviceActions={fixtureServiceActions(true)}
        templateActions={fixtureTemplateActions}
        now={FIXTURE_NOW}
        global={{
          data,
          actions: fakeActions,
          initialGlobal: !campusFirst,
          listProps: { now: FIXTURE_NOW, ...listProps },
        }}
      />
    </AppShell>
  );
}

const sheetFor = (sheetProps: ListProps['sheetProps'] = {}, eventKey: string | null = GLOBAL_EVENT_KEY): ListProps => ({
  initialSheet: { eventKey },
  sheetProps: { onOpenRunsheet: () => undefined, ...sheetProps },
});

/** M01, D01, T01: an editor in Manila, the event has no runsheet yet. */
export const GlobalEditorNoRunsheet = () => <Screen />;
/** M02, D02: the campus menu open, Global chosen. */
export const GlobalMenuOpen = () => <Screen menuOpen />;
/** M19: a Manila campus list with the menu open: the same menu with Global under a divider. */
export const ManilaListMenuWithGlobal = () => <Screen campusFirst menuOpen />;
/** M03, D03: Create runsheet sheet. */
export const GlobalCreateSheet = () => <Screen listProps={sheetFor()} />;
/** M04: creating, field and both buttons disabled. */
export const GlobalCreateSheetCreating = () => <Screen listProps={sheetFor({ initialBusy: true })} />;
/** M05, D08: someone else created it first. */
export const GlobalCreateSheetTaken = () => (
  <Screen listProps={sheetFor({ initialTaken: { channelId: 7001, createdBy: 'Paolo Reyes' } })} />
);
/** M06: Rock refused; the choice is kept. */
export const GlobalCreateSheetRockError = () => (
  <Screen listProps={sheetFor({ initialAlert: GLOBAL_ROCK_REFUSED })} />
);
/** M09, D04: the runsheet exists. */
export const GlobalEditorCreated = () => <Screen events={[createdEvent()]} />;
/** M10: Global Staff, no runsheet yet: a plain row with no plus, no New service. */
export const GlobalStaffNoRunsheet = () => <Screen user={JOY} canCreate={false} campuses={['MNL', 'BNE', 'SEL']} />;
/** M11: Global Staff, created. */
export const GlobalStaffCreated = () => (
  <Screen user={JOY} canCreate={false} campuses={['MNL', 'BNE', 'SEL']} events={[createdEvent()]} />
);
/** M13, D10: a Brisbane volunteer rostered on the event, runsheet created. */
export const GlobalVolunteerBrisbane = () => (
  <Screen user={BEN} zone="BNE" canCreate={false} campuses={['BNE']} events={[createdEvent({ youServe: true, youServeRole: 'Prayer Team' })]} />
);
/** M23: the same volunteer before the runsheet exists. */
export const GlobalVolunteerNoRunsheet = () => (
  <Screen user={BEN} zone="BNE" canCreate={false} campuses={['BNE']} events={[globalEvent()]} />
);
/** M16: no upcoming Global events (editor). */
export const GlobalEmpty = () => <Screen events={[]} />;
/** M17: Rock could not be read. */
export const GlobalError = () => <Screen error={GLOBAL_LOAD_ERROR} events={[]} />;
/** M18: the shipped Services loading screen. */
export const GlobalLoading = () => (
  <AppShell user={MARA} rosterCount={1} current="services">
    <ServicesLoading />
  </AppShell>
);
/** M20: Create runsheet sheet for an editor whose zone is Brisbane. */
export const GlobalCreateSheetBrisbane = () => <Screen zone="BNE" listProps={sheetFor()} />;
/** M21: the list at 360 wide, Brisbane editor. */
export const GlobalList360Brisbane = () => <Screen zone="BNE" />;
/** M22: the first create row (the whole row is the button) with keyboard focus. */
export const GlobalCreateButtonFocus = () => <Screen listProps={{ focusCreate: true }} />;
/** M24: the sheet opened from New service: the Event field is added. */
export const GlobalCreateSheetFromNewService = () => <Screen zone="BNE" listProps={sheetFor({}, null)} />;

export { BEN, JOY, MARA };
