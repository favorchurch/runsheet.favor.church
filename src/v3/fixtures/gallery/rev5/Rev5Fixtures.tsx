'use client';

import { AppShell } from '@/v3/shell/AppShell';
import { ServicesScreen } from '@/v3/services/ServicesScreen';
import { FIXTURE_NOW, fixtureData, fixtureServiceActions, fixtureTemplateActions } from '@/v3/services/fixtures/data';
import { HomePlannerServes } from '@/v3/home/fixtures';
import { RosterDefault } from '@/v3/roster/fixtures';
import { D05Timeline } from '@/v3/workspace/fixtures/screens';
import '@/v3/shell/shell.css';
import '@/v3/services/services.css';
import { RailState } from './RailStates';

const COLLAPSE = ['collapse'] as const;
const MIDWAY = ['collapse-midway'] as const;
const FOCUS_TOGGLE = ['collapse', 'focus-toggle'] as const;
const OPEN_ACCOUNT = ['open-account'] as const;
const JUN = { name: 'Jun Dela Cruz', initials: 'JD', campus: 'Manila', email: 'jun.delacruz@example.org' };

/** D17: the service workspace at 1440 with the rail collapsed to 72. */
export const D17WorkspaceRailCollapsed = () => (
  <RailState steps={COLLAPSE}>
    <D05Timeline />
  </RailState>
);

/** D21: Home while the rail is collapsing, frozen halfway through the transition. */
export const D21RailCollapsingMid = () => (
  <RailState steps={MIDWAY}>
    <HomePlannerServes />
  </RailState>
);

/** D23: Home with the rail collapsed and the logo folding into the expand button (keyboard focus). */
export const D23RailCollapsedLogoHover = () => (
  <RailState steps={FOCUS_TOGGLE}>
    <HomePlannerServes />
  </RailState>
);

/** T06: Roster at 1024 with the rail collapsed to 72. */
export const T06RosterRailCollapsed = () => (
  <RailState steps={COLLAPSE}>
    <RosterDefault />
  </RailState>
);

/** M42: Home on a phone with the Account dialog open. The prototype's own test controls are not part of the design and are not rebuilt. */
export const M42AccountDialog = () => (
  <RailState steps={OPEN_ACCOUNT}>
    <HomePlannerServes />
  </RailState>
);

/** M35: Services when the list could not be loaded: the alert and Try again. */
export const M35ServicesError = () => (
  <AppShell user={JUN} rosterCount={0} current="services">
    <ServicesScreen
      data={{
        ...fixtureData(false),
        campuses: ['MNL'],
        error: 'Services could not be loaded. Rock did not respond. Nothing was changed.',
      }}
      serviceActions={fixtureServiceActions(false)}
      templateActions={fixtureTemplateActions}
      initialSheet={null}
      now={FIXTURE_NOW}
    />
  </AppShell>
);
