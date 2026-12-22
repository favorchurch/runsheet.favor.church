'use client';

import { ArrowTopRightOnSquareIcon, LinkIcon, UsersIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';
import { KEY_ROLE_REFUSAL } from '@/lib/v3/keyRoles';
import { computePlanPlatformRoles } from '@/lib/v3/plan/platformRoles';
import type { PlanActivity, PlanKeyRole, SaveFieldResult } from '@/lib/v3/plan/types';
import '@/v3/actions/actions.css';
import { plainText } from '@/v3/actions/fieldModel';
import { FIXTURE_NOW, fixtureServiceApi } from '@/v3/actions/fixtures/data';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { serviceWindow } from '@/v3/live-edit/lifecycle';
import { useLiveService } from '@/v3/live-edit/useLiveService';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import '@/v3/sync/sync.css';
import type { FieldSaveTransport } from '@/v3/sync/fieldSync';
import { Disclosure } from '../../Disclosure';
import { isRoleFilled } from '../../model';
import { RolePicker } from '../../RolePicker';
import { KeyRoleSourceContext, localKeyRoleSource, type KeyRoleSource } from '../../rolePicker/source';
import { ServiceWorkspace } from '../../ServiceWorkspace';
import '../../workspace.css';
import { FIXTURE_SONGS, ROLE_OPTIONS, SERVICE_ROSTER_URL, fixtureActions, fixturePlan } from '../data';
import './keyRoles.css';

/**
 * Issue 301 role picker renders: Sunday 20 December, 9:00 AM Manila, in Bulk edit with the Key roles
 * open, or in the Timeline. Fixture data only; Rock is played by the source below.
 */
const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const SCHEDULE = { dateKey: '2026-12-20', timeZone: 'Asia/Manila', campusName: 'Manila' };
const CLOCK = { dateKey: '2026-12-13', minutes: 9 * 60 + 47 };

type Rock = 'answers' | 'reading' | 'refuses';

const save: FieldSaveTransport = async (request): Promise<SaveFieldResult> => ({
  status: 'saved',
  itemId: request.itemId,
  field: request.field,
  value: request.value,
  history: { recorded: false, reason: 'unconfigured' },
});

function rockSource(rock: Rock, roles: readonly PlanKeyRole[]): KeyRoleSource {
  const sources = new Map(roles.map((role) => [role.role, localKeyRoleSource(ROLE_OPTIONS[role.role] ?? [], role.value)]));
  const of = (role: string) => sources.get(role) ?? localKeyRoleSource([], '');
  return {
    readTeam: (role) => (rock === 'reading' ? new Promise(() => undefined) : of(role).readTeam(role)),
    change: async (role, op, person) =>
      rock === 'refuses' ? { status: 'failed', reason: 'rock-error', error: KEY_ROLE_REFUSAL } : of(role).change(role, op, person),
    searchPeople: (query) => of('').searchPeople(query),
    saveTyped: (role, op, name) => of(role).saveTyped(role, op, name),
  };
}

/** The strip the table shows its key roles in, enough of it to open the picker from a role cell. */
function Strip({ roles, rows, onChange }: { roles: readonly PlanKeyRole[]; rows: PlanActivity[]; onChange: (role: string, value: string) => void }) {
  const [open, setOpen] = useState(true);
  const unfilled = roles.filter((role) => !isRoleFilled(role)).map((role) => role.role);
  const platform = computePlanPlatformRoles(rows, plainText).filter((entry) => entry.label !== 'Wrap/Up Announcements');
  return (
    <div className="kr-strip">
      <Disclosure
        icon={<UsersIcon aria-hidden="true" className="v3-ic" />}
        title="Key roles"
        summary={
          <>
            {roles.length - unfilled.length} of {roles.length} filled
            {unfilled.length > 0 ? <span className="kr-unfilled"> · Unfilled: {unfilled.join(', ')}</span> : null}
          </>
        }
        open={open}
        onToggle={() => setOpen((was) => !was)}
      >
        <ul className="kr-grid">
          {roles.map((role) => (
            <li key={role.role}>
              <RolePicker role={role} variant="cell" onChange={onChange} />
            </li>
          ))}
        </ul>
        <ul className="kr-grid kr-plat" aria-label="Platform roles, from their rows">
          {platform.map((entry) => (
            <li key={entry.label}>
              <div className="v3-rp-cell">
                <span className="v3-rp-cell-r">{entry.label}</span>
                <span className="v3-rp-cell-v">{entry.value || '–'}</span>
              </div>
            </li>
          ))}
        </ul>
        <p className="kr-foot">
          <LinkIcon aria-hidden="true" className="v3-ic-s" />
          <a className="v3-ws-rock" href={SERVICE_ROSTER_URL} target="_blank" rel="noopener noreferrer">
            From Rock roster <ArrowTopRightOnSquareIcon aria-hidden="true" className="v3-ic-s" />
          </a>
          <span className="kr-foot-sep" aria-hidden="true">
            ·
          </span>
          <span>Huddle, MC and Preacher come from their rows.</span>
        </p>
      </Disclosure>
    </div>
  );
}

/** Opens a role's picker once the page is laid out, then presses one of its rows. */
function useOpenPicker(role: string, press?: string) {
  useEffect(() => {
    const shown = (selector: string) => [...document.querySelectorAll<HTMLElement>(selector)].find((el) => el.getClientRects().length > 0);
    let pressed = false;
    const timer = window.setInterval(() => {
      const panel = shown(`[role="dialog"][aria-label="${role}"]`);
      if (!panel) {
        shown(`button[aria-haspopup="dialog"][aria-label^="${role}: "]`)?.click();
        return;
      }
      if (press && !pressed) {
        const row = [...panel.querySelectorAll<HTMLElement>('.v3-rp-opts button')].find((el) => el.textContent === press);
        if (!row) return;
        pressed = true;
        row.click();
      }
      window.clearInterval(timer);
    }, 100);
    return () => window.clearInterval(timer);
  }, [role, press]);
}

interface Scene {
  layout: 'bulk' | 'timeline';
  role: string;
  rock?: Rock;
  press?: string;
}

function Workspace({ layout, role, rock = 'answers', press }: Scene) {
  const plan = useMemo(() => fixturePlan({ canEdit: true, startMinutes: 8 * 60, channelId: 2300, entitled: false }), []);
  const [roles, setRoles] = useState(plan.keyRoles);
  const source = useMemo(() => rockSource(rock, plan.keyRoles), [rock, plan]);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  const api = useMemo(() => fixtureServiceApi(), []);
  const span = useMemo(() => serviceWindow(plan.activities, plan.serviceStartMinutes), [plan]);
  const editing = useActivityEditing({ plan, save, songs: FIXTURE_SONGS, savedAt: '9:46 AM', initial: { layout: layout === 'bulk' ? 'bulk' : undefined } });
  const live = useLiveService({ serviceId: 2300, canEdit: true, schedule: SCHEDULE, window: span, clock: CLOCK, frozenClock: true, initialEditing: true });
  const onChangeRole = (name: string, value: string) => setRoles((was) => was.map((r) => (r.role === name ? { ...r, value } : r)));
  useOpenPicker(role, press);

  const { renderBulk } = editing;
  return (
    <KeyRoleSourceContext.Provider value={source}>
      <ServiceActionsHost
        plan={plan}
        api={api}
        time="9:00 AM"
        savedAt="9:46 AM"
        now={FIXTURE_NOW}
        origin="https://runsheet.favor.church"
        navigate={() => undefined}
        readFirst={live.readFirst}
      >
        {(parts) => (
          <ServiceWorkspace
            plan={{ ...plan, keyRoles: roles }}
            title="Sunday Service"
            time="9:00 AM"
            date="Sun 20 Dec"
            sub="Manila · Main Auditorium"
            savedAt="9:46 AM"
            songs={FIXTURE_SONGS}
            actions={actions}
            offline={false}
            onChangeRole={onChangeRole}
            {...editing}
            renderBulk={
              renderBulk
                ? (rows, controls) => (
                    <>
                      <Strip roles={roles} rows={rows} onChange={onChangeRole} />
                      {renderBulk(rows, controls)}
                    </>
                  )
                : undefined
            }
            live={live}
            headerTools={parts.headerTools}
            moreItems={parts.moreItems}
            initial={{ disclosures: ['roles'] }}
          />
        )}
      </ServiceActionsHost>
    </KeyRoleSourceContext.Provider>
  );
}

function Screen(scene: Scene) {
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <Workspace {...scene} />
    </AppShell>
  );
}

/** 301-picker-open-on-worship-leaders */
export function PickerOnWorshipLeaders() {
  return <Screen layout="bulk" role="Worship Leaders" />;
}

/** 301-picker-on-an-unfilled-role */
export function PickerOnUnfilledRole() {
  return <Screen layout="bulk" role="Security Lead" />;
}

/** 301-added-toast: the scene kept its first name; the result is the caption with Undo, not a toast. */
export function PickerAfterAdding() {
  return <Screen layout="bulk" role="Worship Leaders" press="Paolo Reyes" />;
}

/** 301-timeline-same-picker-in-the-key-roles-column (the disclosure under 1180px) */
export function PickerInTimeline() {
  return <Screen layout="timeline" role="Worship Leaders" />;
}

/** 301-rock-is-reading-the-team-loading */
export function PickerReadingTeam() {
  return <Screen layout="bulk" role="Worship Leaders" rock="reading" />;
}

/** 301-rock-refuses-a-change-add-someone-to-see-it */
export function PickerRefused() {
  return <Screen layout="bulk" role="Worship Leaders" rock="refuses" press="Paolo Reyes" />;
}
