'use client';

import { ArrowTopRightOnSquareIcon, LinkIcon, LinkSlashIcon, UsersIcon } from '@heroicons/react/24/outline';
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { computePlanPlatformRoles } from '@/lib/v3/plan/platformRoles';
import type { PlanActivity, PlanKeyRole } from '@/lib/v3/plan/types';
import { isRockLinkedCampus } from '@/lib/rockRosterRoles';
import { plainText } from '@/v3/actions/fieldModel';
import { stickyBottom } from '@/v3/bulk/stickyTop';
import { cx, Note } from '@/v3/ui';
import { Disclosure } from './Disclosure';
import { filledSummary, RosterMarkLine, type KeyRolesProps } from './KeyRoles';
import { isRoleFilled, rosterLink, type RosterLink } from './model';
import { RoleNames } from './RoleNames';
import { RolePicker } from './RolePicker';
import { splitNames } from './rolePicker/source';
import { rosterMarkText, useRosterMark } from './useCurrentRoster';

/** Open or closed, remembered on the device as the old view's "Show Roster" was. */
const STORE_KEY = 'runsheet.rosterStrip.v1';
const MARK_MS = 1800;
const MARK = 'data-kr-jump';
/** Set on the footer while its two parts wrap onto different lines: the separator dot is then hidden. */
const WRAPPED = 'data-kr-wrapped';

export interface KeyRolesStripProps extends KeyRolesProps {
  /** The runsheet's channel name, which says whether Rock rosters its campus. */
  service: string;
  /** Every activity of the plan: the platform roles are read from their rows. */
  activities: readonly PlanActivity[];
  /** Fixtures: open or closed whatever the device remembers. */
  initialOpen?: boolean;
  /** A link on the strip's heading row. */
  aside?: ReactNode;
  /** Runsheet 542: the Table has a draft open, so the foot says that key roles are not part of its Save. */
  draftOpen?: boolean;
}

/** The platform roles the strip shows, each with the row it was read from (null when no row matches). */
function platformRoles(activities: readonly PlanActivity[]) {
  const roles = computePlanPlatformRoles(activities, plainText);
  // The same matching rules, asked which row each role came from: every row's only person is its id.
  const sources = computePlanPlatformRoles(
    activities.map((activity) => ({ ...activity, people: [{ key: 'id', label: 'id', names: [String(activity.id)] }] })),
    plainText,
  );
  return roles
    .map((role, index) => ({ ...role, rowId: Number(sources[index].value) || null }))
    .filter((role) => role.label !== 'Wrap/Up Announcements');
}

/** The choice made since the page loaded, for a device that blocks storage. */
let lastChoice = false;

function readOpen(): boolean {
  try {
    return window.localStorage.getItem(STORE_KEY) === 'open';
  } catch {
    return lastChoice;
  }
}

function storeOpen(open: boolean) {
  lastChoice = open;
  try {
    window.localStorage.setItem(STORE_KEY, open ? 'open' : 'closed');
  } catch {
    // Storage blocked: lastChoice keeps it until the page is left.
  }
}

function CellText({ label, value, warn }: { label: string; value: ReactNode; warn?: boolean }) {
  return (
    <>
      <span className="v3-rp-cell-r">{label}</span>
      <span className={cx('v3-rp-cell-v', warn && 'v3-unfilled', !warn && !value && 'v3-kr-none')}>{value || '–'}</span>
    </>
  );
}

/**
 * CSS cannot see where a footer wraps. When its two parts fall on different lines the dot would hang alone at a
 * line's end or start, so it is hidden. Measured with the dot shown, so the answer does not depend on the dot's space.
 */
function fitSeparator(foot: HTMLElement) {
  const separator = foot.querySelector('.v3-kr-sep');
  const before = separator?.previousElementSibling;
  const after = separator?.nextElementSibling;
  if (!before || !after) return;
  foot.removeAttribute(WRAPPED);
  const a = before.getBoundingClientRect();
  const b = after.getBoundingClientRect();
  const laidOut = a.height > 0 && b.height > 0;
  const shared = b.top < a.bottom && a.top < b.bottom;
  foot.toggleAttribute(WRAPPED, laidOut && !shared);
}

function Foot({ link, campus, rosterUrl, draftOpen }: { link: RosterLink; campus?: string; rosterUrl?: string; draftOpen?: boolean }) {
  const footRef = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const foot = footRef.current;
    if (!foot) return;
    const fit = () => fitSeparator(foot);
    fit();
    if (typeof ResizeObserver === 'undefined') return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(fit);
    });
    observer.observe(foot);
    return () => {
      observer.disconnect();
      window.cancelAnimationFrame(frame);
    };
  }, [link, campus, rosterUrl]);
  const separator = (
    <span className="v3-kr-sep" aria-hidden="true">
      ·
    </span>
  );
  return (
    <p className="v3-kr-foot" ref={footRef}>
      {link === 'linked' ? (
        <>
          <LinkIcon aria-hidden="true" className="v3-ic-s" />
          {rosterUrl ? (
            <a
              className="v3-ws-rock"
              href={rosterUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="From Rock roster. Opens the Rock roster for this service in a new tab"
            >
              From Rock roster <ArrowTopRightOnSquareIcon aria-hidden="true" className="v3-ic-s" />
            </a>
          ) : (
            <span>From Rock roster</span>
          )}
          {separator}
        </>
      ) : null}
      {link === 'not-linked' ? (
        <>
          <LinkSlashIcon aria-hidden="true" className="v3-ic-s" />
          <span>{campus ? `${campus} roles are` : 'These roles are'} not linked to Rock. Names are typed here.</span>
          {separator}
        </>
      ) : null}
      <span>Huddle, MC and Preacher come from their rows.</span>
      {draftOpen ? (
        <span>
          {' · '}
          <b>Key roles are stored when picked.</b> They are not part of Save.
        </span>
      ) : null}
    </p>
  );
}

/**
 * The key roles above the table in Bulk edit and the view-only Table (issue 301): one line, and when
 * open the roster as cells, the platform roles from their rows, and where the names come from. A role
 * cell is a picker on the same terms as in the Timeline's Key roles; otherwise it is plain text.
 */
export function KeyRolesStrip({
  roles,
  canEdit,
  offline,
  campus,
  rosterUrl,
  onChangeRole,
  roleOptions,
  service,
  activities,
  initialOpen,
  aside,
  draftOpen,
}: KeyRolesStripProps) {
  const [open, setOpen] = useState(initialOpen ?? false);
  useLayoutEffect(() => {
    if (initialOpen === undefined) setOpen(readOpen());
  }, [initialOpen]);
  const rootRef = useRef<HTMLDivElement>(null);
  const marked = useRef<{ row: Element; timer: number } | null>(null);
  const unmark = () => {
    if (!marked.current) return;
    window.clearTimeout(marked.current.timer);
    marked.current.row.removeAttribute(MARK);
    marked.current = null;
  };
  useEffect(() => unmark, []);

  const mark = useRosterMark();
  const link = rosterLink(roles);
  // Rock rosters this campus but has nothing for this service: no strip, as in the old view.
  if (roles.length === 0 || (link === 'not-linked' && isRockLinkedCampus(service))) return null;

  const editable = canEdit && !offline && link !== 'unavailable' && (!mark || mark.failed);
  const unfilled = roles.filter((role) => !isRoleFilled(role)).map((role) => role.role);

  const toggle = () => {
    setOpen(!open);
    storeOpen(!open);
  };

  /** Brings an activity's row to the top of the table and marks it for a moment. */
  const jump = (id: number) => {
    const row = rootRef.current?.closest('.v3-ws-bulk')?.querySelector(`[data-start="${id}"]`)?.closest('tr');
    const frame = row?.closest<HTMLElement>('.v3-bk-wrap');
    if (!row || !frame) return;
    const top = frame.scrollTop + row.getBoundingClientRect().top - stickyBottom(frame);
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    frame.scrollTo?.({ top, behavior: still ? 'auto' : 'smooth' });
    unmark();
    row.setAttribute(MARK, '');
    marked.current = { row, timer: window.setTimeout(unmark, MARK_MS) };
  };

  const cell = (role: PlanKeyRole) =>
    editable && onChangeRole ? (
      <RolePicker role={role} variant="cell" onChange={onChangeRole} options={roleOptions?.[role.role]} />
    ) : (
      <div className="v3-rp-cell">
        <CellText
          label={role.role}
          value={!isRoleFilled(role) ? 'Unfilled' : offline ? splitNames(role.value).join(', ') : <RoleNames role={role} />}
          warn={!isRoleFilled(role)}
        />
      </div>
    );

  return (
    <div className="v3-kr" ref={rootRef}>
      <Disclosure
        icon={<UsersIcon aria-hidden="true" className="v3-ic" />}
        title="Key roles"
        summary={mark ? rosterMarkText(mark) : (
          <>
            {filledSummary(roles, Boolean(aside))}
            {unfilled.length > 0 ? <span className="v3-kr-un"> · Unfilled: {unfilled.join(', ')}</span> : null}
          </>
        )}
        open={open}
        onToggle={toggle}
        aside={aside}
      >
        <RosterMarkLine />
        {link === 'unavailable' ? (
          <div className="v3-ws-note" role="status">
            <Note tone="warn">
              The Rock roster could not be read. These names were last saved on the runsheet and may be out of date.
              {canEdit ? ' Roles can be changed again when Rock responds.' : ''}
            </Note>
          </div>
        ) : null}
        <ul className="v3-kr-grid" aria-label="Key roles">
          {roles.map((role) => (
            <li key={role.role}>{cell(role)}</li>
          ))}
        </ul>
        <ul className="v3-kr-grid v3-kr-plat" aria-label="Platform roles, from their rows">
          {platformRoles(activities).map(({ label, value, rowId }) => (
            <li key={label}>
              {rowId === null ? (
                <div className="v3-rp-cell">
                  <CellText label={label} value={value} />
                </div>
              ) : (
                <button
                  type="button"
                  className="v3-rp-cell"
                  aria-label={`${label}: ${value || 'nobody'}. Show in the table`}
                  onClick={() => jump(rowId)}
                >
                  <CellText label={label} value={value} />
                </button>
              )}
            </li>
          ))}
        </ul>
        {canEdit && offline ? (
          <p className="v3-kr-foot">Roles cannot be changed offline. Rock has to confirm roster changes.</p>
        ) : null}
        <Foot link={link} campus={campus} rosterUrl={rosterUrl} draftOpen={draftOpen} />
      </Disclosure>
    </div>
  );
}
