'use client';

import type { ReactNode } from 'react';
import {
  ArrowTopRightOnSquareIcon,
  ExclamationTriangleIcon,
  LinkIcon,
  LinkSlashIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { cx, Note, Spinner } from '@/v3/ui';
import { Disclosure } from './Disclosure';
import { isRoleFilled, rosterLink } from './model';
import { RoleNames } from './RoleNames';
import { RolePicker } from './RolePicker';
import type { OnRoleSaved } from './rolePicker/useRolePicker';
import { rosterMarkText, useRosterMark } from './useCurrentRoster';

export interface KeyRolesProps {
  roles: readonly PlanKeyRole[];
  canEdit: boolean;
  offline: boolean;
  /** Campus name for the "not linked" note, e.g. "Brisbane". */
  campus?: string;
  /** Rock's Group Scheduler for this service. Shown as the "From Rock roster" link when present. */
  rosterUrl?: string;
  /**
   * Told a role's names after the picker saved a change. A role is a picker only when this is given,
   * for editors, online, and while Rock can be read; otherwise names are plain text.
   */
  onChangeRole?: OnRoleSaved;
  /** Each role's team when no KeyRoleSourceContext reads it from Rock (fixtures). */
  roleOptions?: Readonly<Record<string, readonly string[]>>;
}

function filledLabel(roles: readonly PlanKeyRole[]): string {
  return `${roles.filter(isRoleFilled).length} of ${roles.length} filled`;
}

/** "8 of 10 filled". Beside a link, "filled" leaves a narrow screen but stays for screen readers. */
export function filledSummary(roles: readonly PlanKeyRole[], besideLink: boolean): ReactNode {
  if (!besideLink) return filledLabel(roles);
  return (
    <>
      {filledLabel(roles).replace(/ filled$/, '')}
      <span className="v3-door-filled"> filled</span>
    </>
  );
}

/** Names over 30 seconds old at opening: when they are from, in the words of a saved copy. */
export function RosterMarkLine() {
  const mark = useRosterMark();
  if (!mark) return null;
  return (
    <p className="v3-ws-link" role="status">
      {mark.failed ? null : <Spinner />}
      {rosterMarkText(mark)}
    </p>
  );
}

/** Rock may ask for a login first. The link adds no login handling. */
function RockLink({ href, className, label, children }: { href: string; className?: string; label?: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className={cx('v3-ws-rock', className)} aria-label={label}>
      {children}
      <ArrowTopRightOnSquareIcon aria-hidden="true" className="v3-ic-s" />
    </a>
  );
}

function LinkTag({ link, rosterUrl }: { link: ReturnType<typeof rosterLink>; rosterUrl?: string }) {
  if (link === 'linked') {
    return (
      <p className="v3-ws-link">
        <LinkIcon aria-hidden="true" className="v3-ic-s" />
        {rosterUrl ? (
          <RockLink href={rosterUrl} label="From Rock roster. Opens the Rock roster for this service in a new tab">
            From Rock roster
          </RockLink>
        ) : (
          'From Rock roster'
        )}
      </p>
    );
  }
  if (link === 'not-linked') {
    return (
      <p className="v3-ws-link">
        <LinkSlashIcon aria-hidden="true" className="v3-ic-s" />
        Not linked to Rock
      </p>
    );
  }
  return (
    <p className="v3-ws-link v3-ws-link-warn">
      <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />
      Rock roster unavailable
    </p>
  );
}

function RolesBody({ roles, canEdit, offline, campus, rosterUrl, onChangeRole, roleOptions }: KeyRolesProps) {
  const link = rosterLink(roles);
  const mark = useRosterMark();
  const editable = canEdit && !offline && link !== 'unavailable' && (!mark || mark.failed);

  return (
    <>
      <RosterMarkLine />
      <LinkTag link={link} rosterUrl={rosterUrl} />
      {link === 'not-linked' ? (
        <div className="v3-ws-note">
          <Note>
            {campus ? `${campus} roles are` : 'These roles are'} not linked to the Rock roster yet. Names here are typed on
            the runsheet and are not checked against Rock.
          </Note>
        </div>
      ) : null}
      {link === 'unavailable' ? (
        <div className="v3-ws-note" role="status">
          <Note tone="warn">
            The Rock roster could not be read. These names were last saved on the runsheet and may be out of date.
            {canEdit ? ' Roles can be changed again when Rock responds.' : ''}
          </Note>
        </div>
      ) : null}
      <ul className="v3-roles v3-ws-roles">
        {roles.map((role) => (
          <li key={role.role}>
            {role.rosterUrl ? (
              <span className="v3-r">
                <RockLink href={role.rosterUrl} label={`${role.role}. Opens this team's Rock roster in a new tab`}>
                  {role.role}
                </RockLink>
              </span>
            ) : (
              <span className="v3-r">{role.role}</span>
            )}
            {editable && onChangeRole ? (
              <span>
                <RolePicker role={role} variant="inline" onChange={onChangeRole} options={roleOptions?.[role.role]} />
              </span>
            ) : (
              <span className={cx('v3-ws-role-n', !isRoleFilled(role) && 'v3-unfilled')}>
                {!isRoleFilled(role) ? 'Unfilled' : offline ? role.value : <RoleNames role={role} />}
              </span>
            )}
          </li>
        ))}
      </ul>
      {canEdit && offline ? (
        <p className="v3-small v3-muted v3-ws-after">Roles cannot be changed offline. Rock has to confirm roster changes.</p>
      ) : null}
    </>
  );
}

/** Key roles as the 1180+ context column section. */
export function KeyRolesSection(props: KeyRolesProps) {
  const mark = useRosterMark();
  return (
    <section className="v3-ctx" aria-label="Key roles">
      <h2>
        Key roles {mark ? null : <span className="v3-n">{filledLabel(props.roles)}</span>}
      </h2>
      <RolesBody {...props} />
    </section>
  );
}

/** Key roles as a disclosure above the timeline, under 1180. */
export function KeyRolesDisclosure(props: KeyRolesProps & { open: boolean; onToggle: () => void; aside?: ReactNode }) {
  const { open, onToggle, aside, ...rest } = props;
  const mark = useRosterMark();
  return (
    <Disclosure
      icon={<UsersIcon aria-hidden="true" className="v3-ic" />}
      title="Key roles"
      summary={mark ? rosterMarkText(mark) : filledSummary(rest.roles, Boolean(aside))}
      open={open}
      onToggle={onToggle}
      aside={aside}
    >
      <RolesBody {...rest} />
    </Disclosure>
  );
}
