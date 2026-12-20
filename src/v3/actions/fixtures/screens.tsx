'use client';

import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/workspace/workspace.css';
import '../actions.css';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges } from '@/v3/workspace/fixtures/data';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ServiceActionsHost, type ActionSheet, type SongRef } from '../ServiceActions';
import { useCompareSet } from '../useCompareSet';
import { diffServiceApi, diffSourcePlan, DIFF_SERVICES } from './compareDiff';
import { FIXTURE_NOW, fixtureServiceApi, sourcePlan } from './data';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const JUN = { name: 'Jun Dela Cruz', initials: 'JD', campus: 'Manila', email: 'jun.delacruz@example.org' };
const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };
const STEADFAST_REF: SongRef = { id: 's4', title: 'Steadfast', key: 'D', bpm: 68 };
const noNavigation = () => undefined;

function Screen({ canEdit = true, sheet, song }: { canEdit?: boolean; sheet?: ActionSheet; song?: SongRef }) {
  const plan = useMemo(() => sourcePlan(canEdit), [canEdit]);
  const api = useMemo(() => fixtureServiceApi(), []);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  return (
    <AppShell user={canEdit ? MARA : JUN} rosterCount={canEdit ? 1 : 3} current="services">
      <ServiceActionsHost
        plan={plan}
        api={api}
        time={HEADING.time}
        savedAt="9:46 AM"
        now={FIXTURE_NOW}
        origin="https://runsheet.favor.church"
        offline={false}
        navigate={noNavigation}
        initialSheet={sheet}
        initialSong={song}
      >
        {({ moreItems, headerTools, compare }) => (
          <ServiceWorkspace
            compare={compare}
            plan={plan}
            {...HEADING}
            savedAt="9:46 AM"
            songs={FIXTURE_SONGS}
            changes={fixtureChanges()}
            actions={actions}
            offline={false}
            moreItems={moreItems}
            headerTools={headerTools}
            roleOptions={ROLE_OPTIONS}
            initial={{ expanded: song ? [ACT.slowSongs] : [] }}
          />
        )}
      </ServiceActionsHost>
    </AppShell>
  );
}

/** M37 "Song": the song detail sheet for Steadfast. */
export function M37Song() {
  return <Screen song={STEADFAST_REF} canEdit={false} />;
}

/** M38 "Share": link and QR with the sign-in note. */
export function M38Share() {
  return <Screen sheet="share" />;
}

/** M41 "Copy rows": source activities and two existing targets. */
export function M41CopyChanges() {
  return <Screen sheet="copy" />;
}

/**
 * D11 workspace (Rico: more than two services a day): the workspace's own compare on the design
 * fixture, 9AM with 11AM, 4PM and 6:30PM toggled on. Query with=b,c,d (b 11AM, c 4PM, d 6:30PM, e last week, f BNE); view=1 for a
 * view-only person.
 */
export function D11WorkspaceCompare() {
  const [query, setQuery] = useState<URLSearchParams | null>(null);
  useEffect(() => setQuery(new URLSearchParams(window.location.search)), []);
  if (!query) return null;
  const letters = (query.get('with') ?? 'b,c,d').split(',').filter(Boolean);
  const ids = letters.map((x) => DIFF_SERVICES['abcdef'.indexOf(x)]?.channelId).filter((id): id is number => Boolean(id));
  return <WorkspaceCompareScreen ids={ids} canEdit={query.get('view') !== '1'} />;
}

function WorkspaceCompareScreen({ ids, canEdit }: { ids: number[]; canEdit: boolean }) {
  const plan = useMemo(() => ({ ...diffSourcePlan(), canEdit }), [canEdit]);
  const api = useMemo(() => diffServiceApi(''), []);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  const compare = useCompareSet({ plan, api, now: FIXTURE_NOW, offline: false, initial: ids });
  return (
    <AppShell user={canEdit ? MARA : JUN} rosterCount={1} current="services">
      <ServiceWorkspace compare={compare} plan={plan} {...HEADING} savedAt="9:46 AM" actions={actions} offline={false} navigate={noNavigation} />
    </AppShell>
  );
}

/** Export PDF, Duplicate and Delete service sheets, for the gallery. */
export function ExportSheetScreen() {
  return <Screen sheet="export" />;
}
export function DuplicateSheetScreen() {
  return <Screen sheet="duplicate" />;
}
export function DeleteSheetScreen() {
  return <Screen sheet="delete" />;
}
