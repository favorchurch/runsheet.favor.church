'use client';

import { ArrowDownTrayIcon, ClockIcon, ShareIcon } from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import { DURATION_FIELD_KEY, type SaveFieldResult } from '@/lib/v3/plan/types';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { FieldSaveRequest, FieldSaveTransport } from '@/v3/sync/fieldSync';
import type { MenuItem } from '@/v3/ui';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import '@/v3/workspace/workspace.css';
import type { WorkspaceSong } from '@/v3/workspace/types';
import '../editor.css';
import '@/v3/bulk/bulk.css';
import '@/v3/sync/sync.css';
import type { EditorServices } from '../types';
import { useActivityEditing, type UseActivityEditingOptions } from '../useActivityEditing';

/** Editor and bulk edit renders (SPEC section 9). Fixture data only: nothing leaves the browser. */

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const SUNDAY_9 = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };
const DETAIL = 'DESCRIPTION';
const PAOLO = { personId: 2, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:47:00.000Z' };

const icon = (Icon: typeof ShareIcon) => <Icon aria-hidden="true" className="v3-ic" />;
const MORE: MenuItem[] = [
  { id: 'share', label: 'Share', icon: icon(ShareIcon) },
  { id: 'pdf', label: 'Export PDF', icon: icon(ArrowDownTrayIcon) },
  { id: 'history', label: 'Version history', icon: icon(ClockIcon) },
];

const PEOPLE = ['Mara Santos', 'Paolo Reyes', 'Carlo Mendoza', 'Hannah Lim', 'Liza Ramos', 'Migs Fernandez', 'Ana Lopez', 'Ptr. Noel Aquino'];
const LIBRARY: WorkspaceSong[] = [
  ...Object.values(FIXTURE_SONGS).flat(),
  { id: 's7', title: 'Great Is Your Faithfulness', key: 'D' },
  { id: 's8', title: 'Living Hope', key: 'C' },
].map((song, index) => ({ ...song, id: 9000 + index }));

const SERVICES: EditorServices = {
  searchPeople: async (query) =>
    PEOPLE.filter((name) => name.toLowerCase().includes(query.toLowerCase())).map((name, index) => ({ id: index + 1, name })),
  searchSongs: async (query) => LIBRARY.filter((song) => song.title.toLowerCase().includes(query.toLowerCase())),
};

type SaveMode = 'ok' | 'pending' | 'fail' | 'conflict';

/** In-memory saveField: confirms, never answers (to hold "Saving"), refuses, or reports Paolo's edit. */
function fixtureSave(mode: SaveMode): FieldSaveTransport {
  return (request: FieldSaveRequest): Promise<SaveFieldResult> => {
    if (mode === 'pending') return new Promise(() => undefined);
    if (mode === 'fail') return Promise.resolve({ status: 'failed', reason: 'rock-error', error: 'Failed to save changes to Rock.' });
    if (mode === 'conflict' && request.field === DETAIL) {
      return Promise.resolve({
        status: 'conflict',
        itemId: request.itemId,
        field: request.field,
        theirs: '<p><strong>Rooted, part 3: Deep water.</strong> One video clip only, after point 2.</p>',
        by: PAOLO,
      });
    }
    return new Promise((resolve) =>
      setTimeout(
        () => resolve({ status: 'saved', itemId: request.itemId, field: request.field, value: request.value, history: { recorded: false, reason: 'unconfigured' } }),
        400,
      ),
    );
  };
}

function EditingWorkspace({
  mode,
  offline = false,
  quiet = false,
  initial,
  viewer = false,
}: {
  mode: SaveMode;
  /** #305: a view-only person (no edit right, no actions). */
  viewer?: boolean;
  offline?: boolean;
  /** The timeline as the motion renders draw it: changes already seen, no preacher notes row. */
  quiet?: boolean;
  initial: UseActivityEditingOptions['initial'];
}) {
  const plan = useMemo(() => fixturePlan({ canEdit: !viewer, entitled: !quiet }), [quiet, viewer]);
  const actions = useMemo(() => (viewer ? undefined : fixtureActions(plan)), [plan, viewer]);
  const save = useMemo(() => fixtureSave(mode), [mode]);
  const [seen, setSeen] = useState(quiet);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM', offline, services: SERVICES, initial });
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <ServiceWorkspace
        plan={plan}
        {...SUNDAY_9}
        savedAt="9:46 AM"
        songs={FIXTURE_SONGS}
        changes={seen ? undefined : fixtureChanges(() => setSeen(true))}
        actions={actions}
        moreItems={MORE}
        roleOptions={ROLE_OPTIONS}
        offline={offline}
        {...editing}
      />
    </AppShell>
  );
}

/** D06 "Editor, duration ripple" (also M21, T02, T04 at their widths): Sermon 45 to 47 min, saving. */
/** #305: a view-only person reading the timeline, with the Timeline / Table switch. */
export function V305ViewerTimeline() {
  return <EditingWorkspace mode="ok" viewer initial={{}} />;
}

/** #305: a view-only person on the read-only table. */
export function V305ViewerTable() {
  return <EditingWorkspace mode="ok" viewer initial={{ layout: 'bulk' }} />;
}

export function D06EditorRipple() {
  return <EditingWorkspace mode="pending" initial={{ editingId: ACT.sermon, edits: [{ itemId: ACT.sermon, field: DURATION_FIELD_KEY, value: '47' }] }} />;
}

/** M21 "Editor" on a phone: Sermon 45 to 46 min, saving. */
export function M21Editor() {
  return <EditingWorkspace mode="pending" initial={{ editingId: ACT.sermon, edits: [{ itemId: ACT.sermon, field: DURATION_FIELD_KEY, value: '46' }] }} />;
}

/** M22 "Editor offline". This gallery page keeps no device copy, so it asks to keep the page open. */
export function M22EditorOffline() {
  return (
    <EditingWorkspace mode="ok" offline initial={{ editingId: ACT.sermon, edits: [{ itemId: ACT.sermon, field: DURATION_FIELD_KEY, value: '46' }] }} />
  );
}

/** D12 "Field conflict": Paolo changed Detail while Mara was typing. */
export function D12FieldConflict() {
  return (
    <EditingWorkspace
      mode="conflict"
      initial={{
        editingId: ACT.sermon,
        edits: [
          {
            itemId: ACT.sermon,
            field: DETAIL,
            value:
              '<p><strong>Rooted, part 3: Deep water.</strong> Scripture slides in ProPresenter folder "Rooted 3". Two video clips, cued by the preacher saying "let\'s watch". Lights to 30% for clips.</p>',
          },
        ],
      }}
    />
  );
}

/**
 * Editor-as-the-same-object renders (SPEC 14.6, 14.15): Fast Songs open beside or over the timeline.
 * The transition is drawn as one frozen frame (a pose), so a screenshot never catches it moving.
 * The widths come from the capture: under 600 the clip, 600 to 1179 the panel and scrim, 1180 and up the column.
 */
const FAST_SONGS = { editingId: ACT.fastSongs } as const;

/** MG-32 "Editor growing from the row, mid-transition". */
export function MG32EditorGrowMid() {
  return <EditingWorkspace quiet mode="ok" initial={{ ...FAST_SONGS, pose: { kind: 'grow', progress: 0.63, opacity: 1 } }} />;
}

/** MG-33, MG-D6, MG-T3 "Editor open", the row held on the sunk colour beside the panel or column. */
export function MG33EditorOpen() {
  return <EditingWorkspace quiet mode="ok" initial={{ ...FAST_SONGS, pose: { kind: 'grow', progress: 1, opacity: 1 } }} />;
}

/** MG-T3 at 834 px, gallery only: the panel half way across from the right, the scrim half in. Not a reference render. */
export function MGT3PanelSlideMid() {
  return <EditingWorkspace quiet mode="ok" initial={{ ...FAST_SONGS, pose: { kind: 'grow', progress: 0.5, opacity: 1 } }} />;
}

/** MG-34 "Editor collapsing back into the row, mid-transition", content already fading. */
export function MG34EditorReturnMid() {
  return <EditingWorkspace quiet mode="ok" initial={{ ...FAST_SONGS, pose: { kind: 'collapse', progress: 0.8, opacity: 0.35 } }} />;
}

/** D07 "Bulk edit": the same plan as a grid, everything saved. */
export function D07BulkEdit() {
  return <EditingWorkspace mode="ok" initial={{ layout: 'bulk' }} />;
}

/** D08 "Bulk save failed": one Detail cell did not save; tinted, Retry in the header. */
export function D08BulkSaveFailed() {
  return (
    <EditingWorkspace
      mode="fail"
      initial={{ layout: 'bulk', edits: [{ itemId: 3, field: DETAIL, value: '<p>Final checks. Hosts to stations. Ushers at doors.</p>' }] }}
    />
  );
}
