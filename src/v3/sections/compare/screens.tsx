'use client';

import { useMemo } from 'react';
import { SOURCE_ID, FIXTURE_NOW } from '@/v3/actions/fixtures/data';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import { AppShell } from '@/v3/shell/AppShell';
import { fixtureActions } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import '@/v3/actions/actions.css';
import '@/v3/shell/shell.css';
import '@/v3/workspace/workspace.css';
import { headingsDifferPlan, sectionsCompareApi, sectionsComparePlan } from './data';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };
const ONE_MORE = [2292];
const THREE_MORE = [2292, 2293, 2290];
const noNavigation = () => undefined;

/** The workspace's own compare, the 9AM service with the named ones toggled on. */
function Screen({ others, planFor }: { others: readonly number[]; planFor?: typeof sectionsComparePlan }) {
  const plan = useMemo(() => sectionsComparePlan(SOURCE_ID), []);
  const api = useMemo(() => sectionsCompareApi(planFor), [planFor]);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const compare = useCompareSet({ plan, api, now: FIXTURE_NOW, offline: false, initial: others });
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <ServiceWorkspace compare={compare} plan={plan} {...HEADING} savedAt="9:46 AM" actions={actions} offline={false} navigate={noNavigation} />
    </AppShell>
  );
}

export function SectionsCompareTwo() {
  return <Screen others={ONE_MORE} />;
}

export function SectionsCompareFour() {
  return <Screen others={THREE_MORE} />;
}

export function SectionsCompareDiffers() {
  return <Screen others={ONE_MORE} planFor={headingsDifferPlan} />;
}
