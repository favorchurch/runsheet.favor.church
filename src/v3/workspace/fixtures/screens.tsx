'use client';

import {
  ArrowDownTrayIcon,
  ArrowTopRightOnSquareIcon,
  ClockIcon,
  DocumentDuplicateIcon,
  ShareIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { useMemo, useState } from 'react';
import { Button } from '@/v3/ui';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { MenuItem } from '@/v3/ui';
import { LostChangesNote } from '@/v3/draft/ui/LostChangesNote';
import '../workspace.css';
import { ServiceWorkspace, type ServiceWorkspaceProps } from '../ServiceWorkspace';
import { WorkspaceNoAccess, WorkspaceSkeleton } from '../states';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges, fixturePlan, type FixturePlanOptions } from './data';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const DAN = { name: 'Dan Whitaker', initials: 'DW', campus: 'Brisbane', email: 'dan.whitaker@example.org' };
const JUN = { name: 'Jun Dela Cruz', initials: 'JD', campus: 'Manila', email: 'jun.delacruz@example.org' };

const icon = (Icon: typeof ShareIcon) => <Icon aria-hidden="true" className="v3-ic" />;

const PLANNER_MORE: MenuItem[] = [
  { id: 'share', label: 'Share', icon: icon(ShareIcon) },
  { id: 'pdf', label: 'Export PDF', icon: icon(ArrowDownTrayIcon) },
  { id: 'history', label: 'Version history', icon: icon(ClockIcon) },
  { id: 'duplicate', label: 'Duplicate', icon: icon(DocumentDuplicateIcon), separatorBefore: true },
  { id: 'propagate', label: 'Copy rows to another service', icon: icon(ArrowTopRightOnSquareIcon) },
  { id: 'delete', label: 'Delete service', icon: icon(TrashIcon), danger: true, separatorBefore: true },
];
const VIEWER_MORE: MenuItem[] = [
  { id: 'share', label: 'Share', icon: icon(ShareIcon) },
  { id: 'pdf', label: 'Export PDF', icon: icon(ArrowDownTrayIcon) },
];

interface Screen {
  user: typeof MARA;
  rosterCount: number;
  plan: FixturePlanOptions;
  heading?: Pick<ServiceWorkspaceProps, 'title' | 'time' | 'sub' | 'campus'>;
  changes?: boolean;
  initial?: ServiceWorkspaceProps['initial'];
  notice?: ServiceWorkspaceProps['notice'];
}

const SUNDAY_9 = { title: 'Sunday Service', time: '9:00 AM', sub: 'Sun 13 Dec · Manila · Main Auditorium', campus: 'Manila' };

function Workspace({ user, rosterCount, plan: planOptions, heading = SUNDAY_9, changes = true, initial, notice }: Screen) {
  const plan = useMemo(() => fixturePlan(planOptions), [planOptions]);
  const actions = useMemo(() => (plan.canEdit ? fixtureActions(plan) : undefined), [plan]);
  const [seen, setSeen] = useState(false);
  const [roles, setRoles] = useState(plan.keyRoles);
  return (
    <AppShell user={user} rosterCount={rosterCount} current="services">
      <ServiceWorkspace
        plan={{ ...plan, keyRoles: roles }}
        {...heading}
        savedAt="9:46 AM"
        songs={FIXTURE_SONGS}
        changes={changes && !seen ? fixtureChanges(() => setSeen(true)) : undefined}
        actions={actions}
        moreItems={plan.canEdit ? PLANNER_MORE : VIEWER_MORE}
        roleOptions={ROLE_OPTIONS}
        onChangeRole={(role, value) => setRoles((prev) => prev.map((r) => (r.role === role ? { ...r, value } : r)))}
        initial={initial}
        notice={notice}
        renderEditor={plan.canEdit ? (activity, close) => <FixtureEditor title={activity.titleText} onDone={close} /> : undefined}
      />
    </AppShell>
  );
}

/** Stand-in for the activity editor, which is its own feature: enough to show Edit opens it. */
function FixtureEditor({ title, onDone }: { title: string; onDone: () => void }) {
  return (
    <section className="v3-ctx" aria-label="Edit activity">
      <h2>Edit activity</h2>
      <p className="v3-muted">{title}</p>
      <div className="v3-ws-after">
        <Button onClick={onDone}>Done</Button>
      </div>
    </section>
  );
}

const PLANNER: Screen = { user: MARA, rosterCount: 1, plan: { canEdit: true } };
const VIEWER: Screen = { user: JUN, rosterCount: 3, plan: { canEdit: false } };

/** M14 "Timeline" (also D05, T03, S02 at their widths): planner who also serves, Rock linked. */
export function M14Timeline() {
  return <Workspace {...PLANNER} />;
}

const RSVP_PLANNER: Screen = { ...PLANNER, plan: { canEdit: true, name: 'MNL Crowne // December 13, 2026 // 9AM' } };

/** runsheet#455: M14 on a dated Manila runsheet, for the link to RSVP (src/v3/fixtures/bridge). */
export function RsvpTimeline() {
  return <Workspace {...RSVP_PLANNER} />;
}

/** M15 "Activity expanded": Fast Songs open with songs, team notes and the planner controls. */
export function M15ActivityExpanded() {
  return <Workspace {...PLANNER} initial={{ expanded: [ACT.fastSongs] }} />;
}

/** D05 "Timeline" at 1440: MC2 expanded beside the context column. */
export function D05Timeline() {
  return <Workspace {...PLANNER} initial={{ expanded: [ACT.mc2] }} />;
}

/** M16 "View popover": view-only person; open the View button to see the popover. */
export function M16ViewPopover() {
  return <Workspace {...VIEWER} />;
}

const LOST_TEXT = 'Changes to Sunday Service · 9:00 AM that were not saved:\n- Sermon · Title: Sermon part 3\n- Sermon · Duration: 50 min';

/** Issue 555: someone who lost edit access, with changes of theirs still on the device. */
export function S555LostChanges() {
  const [gone, setGone] = useState(false);
  const remove = async () => {
    setGone(true);
    return true;
  };
  return <Workspace {...VIEWER} changes={false} notice={gone ? undefined : <LostChangesNote text={LOST_TEXT} onDelete={remove} />} />;
}

/** M17 "View: Lighting" with Fast Songs expanded: the Lighting row tinted, the rest muted. */
export function M17ViewLighting() {
  return <Workspace {...VIEWER} initial={{ view: 'lighting', expanded: [ACT.fastSongs] }} />;
}

/** D13 "View only, Broadcast". */
export function D13ViewOnlyBroadcast() {
  return <Workspace {...VIEWER} initial={{ view: 'broadcast' }} />;
}

/** M18 "Key roles, Rock linked", disclosure open. */
export function M18RolesLinked() {
  return <Workspace {...PLANNER} changes={false} initial={{ disclosures: ['roles'] }} />;
}

/** M19 "Key roles, not linked": Brisbane planner, names typed on the runsheet. */
export function M19RolesNotLinked() {
  return (
    <Workspace
      user={DAN}
      rosterCount={0}
      plan={{ canEdit: true, roles: 'not-linked', entitled: false, startMinutes: 8 * 60 + 30 }}
      heading={{ title: 'Sunday Service', time: '9:30 AM', sub: 'Sun 13 Dec · Brisbane · Kelvin Grove Hall', campus: 'Brisbane' }}
      changes={false}
      initial={{ disclosures: ['roles'] }}
    />
  );
}

/** M20 "Key roles, Rock unavailable": last saved names, a warning, no editing. */
export function M20RolesUnavailable() {
  return (
    <Workspace
      {...PLANNER}
      plan={{ canEdit: true, roles: 'unavailable', entitled: false, startMinutes: 17 * 60 }}
      heading={{ title: 'Christmas Eve Candlelight Service', time: '6:00 PM', sub: 'Thu 24 Dec · Manila · Main Auditorium', campus: 'Manila' }}
      changes={false}
      initial={{ disclosures: ['roles'] }}
    />
  );
}

/** M23 "More menu": the planner header menu (open it from the more button). */
export function M23MoreMenu() {
  return <Workspace {...PLANNER} />;
}

/** M39 "Delete activity": the confirmation for Just A Minute. */
export function M39DeleteActivity() {
  return <Workspace {...PLANNER} initial={{ confirmDelete: ACT.justAMinute }} />;
}

/** M33 "Loading": the service header and the timeline skeleton. */
export function M33Loading() {
  return (
    <AppShell user={JUN} rosterCount={3} current="services">
      <WorkspaceSkeleton title="Sunday Service" sub="9:00 AM · Sun 13 Dec · Manila · Main Auditorium" />
    </AppShell>
  );
}

/** M34 "Empty runsheet": a planner sees Add activity. */
export function M34EmptyRunsheet() {
  return (
    <Workspace
      {...PLANNER}
      rosterCount={0}
      plan={{ canEdit: true, empty: true, entitled: false, startMinutes: 18 * 60 }}
      heading={{ title: 'Favor Youth Night', time: '7:00 PM', sub: 'Fri 18 Dec · Manila · Level 2 Hall', campus: 'Manila' }}
      changes={false}
    />
  );
}

/** M36 "No access": a Kids runsheet opened by someone outside the Kids team. */
export function M36NoAccess() {
  return (
    <AppShell user={JUN} rosterCount={3} current="services">
      <WorkspaceNoAccess />
    </AppShell>
  );
}
