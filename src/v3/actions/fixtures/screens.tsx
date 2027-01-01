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
import { diffServiceApi, diffSourcePlan, DIFF_SERVICES, type DiffColumns } from './compareDiff';
import { copySongApi, copySongSourcePlan, FIXTURE_NOW, fixtureServiceApi, sourcePlan } from './data';
import type { ServicePlan } from '@/lib/v3/plan/types';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const JUN = { name: 'Jun Dela Cruz', initials: 'JD', campus: 'Manila', email: 'jun.delacruz@example.org' };
const HEADING = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };
const STEADFAST_REF: SongRef = { id: 's4', title: 'Steadfast', key: 'D', bpm: 68 };
const noNavigation = () => undefined;

interface ScreenProps {
  canEdit?: boolean;
  sheet?: ActionSheet;
  song?: SongRef;
  planFor?: typeof sourcePlan;
  apiFor?: typeof fixtureServiceApi;
}

function Screen({ canEdit = true, sheet, song, planFor = sourcePlan, apiFor = fixtureServiceApi }: ScreenProps) {
  const plan = useMemo(() => planFor(canEdit), [planFor, canEdit]);
  const api = useMemo(() => apiFor(), [apiFor]);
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

/** The rows and services ticked before the song preview, by part of their checkbox label. */
const COPY_SONG_TICKS = ['Fast Songs', 'Slow Songs', '11:00 AM', '4:00 PM'];

/** actions-copy-song: Copy rows taken to its preview, two activities' songs going to 11 AM and 4 PM. */
export function CopySongPreview() {
  useEffect(() => {
    // The sheet keeps its picks to itself, so tick them as a person would, one per tick, then preview.
    const timer = window.setInterval(() => {
      if (document.querySelector('.v3-act-copy-review')) {
        window.clearInterval(timer);
        document.documentElement.setAttribute('data-copy-song-ready', 'true');
        return;
      }
      const labels = [...document.querySelectorAll<HTMLLabelElement>('.v3-act-check')];
      const boxes = COPY_SONG_TICKS.map((text) => labels.find((label) => label.textContent?.includes(text))?.querySelector('input'));
      if (boxes.some((box) => !box)) return;
      const unticked = boxes.find((box) => !box!.checked);
      if (unticked) unticked.click();
      else [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Preview copy')?.click();
    }, 50);
    return () => {
      window.clearInterval(timer);
      document.documentElement.removeAttribute('data-copy-song-ready');
    };
  }, []);
  return <Screen sheet="copy" planFor={copySongSourcePlan} apiFor={copySongApi} />;
}

/**
 * D11 workspace (Rico: more than two services a day): the workspace's own compare on the design
 * fixture, 9AM with 11AM, 4PM and 6:30PM toggled on. Query with=b,c,d (b 11AM, c 4PM, d 6:30PM, e last week, f BNE); view=1 for a
 * view-only person. loading=b and failed=c (the same letters) leave those columns reading or failed;
 * notes=long gives long made-up notes.
 */
export function D11WorkspaceCompare() {
  const [query, setQuery] = useState<URLSearchParams | null>(null);
  useEffect(() => setQuery(new URLSearchParams(window.location.search)), []);
  if (!query) return null;
  const letters = (query.get('with') ?? 'b,c,d').split(',').filter(Boolean);
  const idsOf = (list: string[]) => list.map((x) => DIFF_SERVICES['abcdef'.indexOf(x)]?.channelId).filter((id): id is number => Boolean(id));
  const columns = {
    loading: idsOf((query.get('loading') ?? '').split(',')),
    failed: idsOf((query.get('failed') ?? '').split(',')),
    long: query.get('notes') === 'long',
  };
  return <WorkspaceCompareScreen ids={idsOf(letters)} columns={columns} canEdit={query.get('view') !== '1'} songKeys={query.get('songKeys') === '1'} />;
}

const madeUpNames = ['Dancing in Daylight', 'Morning Lantern', 'Open Skies', 'Quiet River'];
function madeUpSongs(plan: ServicePlan): ServicePlan {
  const names = ['Joy to the World', 'Manger Throne', 'O Come All Ye Faithful', 'Silent Night'];
  return { ...plan, activities: plan.activities.map((activity) => {
    const index = names.findIndex((name) => activity.titleText.startsWith(name));
    if (index < 0) return activity;
    const key = activity.titleText.match(/\(([^)]+)\)$/)?.[1] ?? '';
    return { ...activity, title: madeUpNames[index], titleText: madeUpNames[index], songItemId: index + 1, songKeys: key, fields: { ...activity.fields, SONGITEMID: String(index + 1), SONGKEYS: key } };
  }) };
}

function WorkspaceCompareScreen({ ids, columns, canEdit, songKeys = false }: { ids: number[]; columns: DiffColumns; canEdit: boolean; songKeys?: boolean }) {
  const plan = useMemo(() => ({ ...(songKeys ? madeUpSongs(diffSourcePlan(columns.long)) : diffSourcePlan(columns.long)), canEdit }), [columns.long, canEdit, songKeys]);
  // The query is read once, so the columns never change under the api.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const api = useMemo(() => {
    const base = diffServiceApi('', undefined, columns);
    return songKeys ? { ...base, loadPlan: async (id: number) => { const result = await base.loadPlan(id); return result.success ? { ...result, plan: madeUpSongs(result.plan) } : result; } } : base;
  }, []);
  const actions = useMemo(() => (canEdit ? fixtureActions(plan) : undefined), [canEdit, plan]);
  const compare = useCompareSet({ plan, api, now: FIXTURE_NOW, offline: false, initial: ids });
  return (
    <AppShell user={canEdit ? MARA : JUN} rosterCount={1} current="services">
      <ServiceWorkspace compare={songKeys ? { ...compare, songTitle: (id) => madeUpNames[id - 1] ?? '' } : compare} plan={plan} {...HEADING} savedAt="9:46 AM" actions={actions} offline={false} navigate={noNavigation} />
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
