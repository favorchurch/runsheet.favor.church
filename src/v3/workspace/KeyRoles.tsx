'use client';

import type { ReactNode } from 'react';
import {
  ChevronDownIcon,
  ArrowTopRightOnSquareIcon,
  ExclamationTriangleIcon,
  LinkIcon,
  LinkSlashIcon,
  UsersIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { cx, Menu, Note, type MenuItem } from '@/v3/ui';
import { Disclosure } from './Disclosure';
import { isRoleFilled, rosterLink } from './model';

export interface KeyRolesProps {
  roles: readonly PlanKeyRole[];
  canEdit: boolean;
  offline: boolean;
  /** Campus name for the "not linked" note, e.g. "Brisbane". */
  campus?: string;
  /** Rock's Group Scheduler for this service. Shown as the "From Rock roster" link when present. */
  rosterUrl?: string;
  /**
   * Saves a role. Rendered as a picker only when given, for editors, online, and while Rock can be
   * read; otherwise names are plain text.
   */
  onChangeRole?: (role: string, value: string) => void;
  /** Names a role can be set to (Rock members of that role when linked). */
  roleOptions?: Readonly<Record<string, readonly string[]>>;
}

function filledLabel(roles: readonly PlanKeyRole[]): string {
  return `${roles.filter(isRoleFilled).length} of ${roles.length} filled`;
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
  const editable = Boolean(onChangeRole) && canEdit && !offline && link !== 'unavailable';

  const picker = (role: PlanKeyRole) => {
    const filled = isRoleFilled(role);
    const items: MenuItem[] = (roleOptions?.[role.role] ?? []).map((name) => ({
      id: `set-${name}`,
      label: name,
      selected: role.value === name,
      onSelect: () => onChangeRole?.(role.role, name),
    }));
    items.push({
      id: 'clear',
      label: 'Clear role',
      icon: <XMarkIcon aria-hidden="true" className="v3-ic" />,
      separatorBefore: items.length > 0,
      disabled: !filled,
      onSelect: () => onChangeRole?.(role.role, ''),
    });
    return (
      <Menu
        label={`${role.role}: ${filled ? role.value : 'Unfilled'}. Change`}
        triggerClassName={cx('v3-role-v', !filled && 'v3-unfilled')}
        trigger={
          <>
            <span>{filled ? role.value : 'Unfilled'}</span>
            <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
          </>
        }
        caption={
          role.state === 'linked' ? 'Members of this role in Rock. Saved to the Rock roster.' : 'Saved on the runsheet only.'
        }
        items={items}
      />
    );
  };

  return (
    <>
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
            {editable ? (
              <span>{picker(role)}</span>
            ) : (
              <span className={cx('v3-ws-role-n', !isRoleFilled(role) && 'v3-unfilled')}>
                {isRoleFilled(role) ? role.value : 'Unfilled'}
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
  return (
    <section className="v3-ctx" aria-label="Key roles">
      <h2>
        Key roles <span className="v3-n">{filledLabel(props.roles)}</span>
      </h2>
      <RolesBody {...props} />
    </section>
  );
}

/** Key roles as a disclosure above the timeline, under 1180. */
export function KeyRolesDisclosure(props: KeyRolesProps & { open: boolean; onToggle: () => void }) {
  const { open, onToggle, ...rest } = props;
  return (
    <Disclosure
      icon={<UsersIcon aria-hidden="true" className="v3-ic" />}
      title="Key roles"
      summary={filledLabel(rest.roles)}
      open={open}
      onToggle={onToggle}
    >
      <RolesBody {...rest} />
    </Disclosure>
  );
}
