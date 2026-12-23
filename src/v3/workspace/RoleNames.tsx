'use client';

import { Fragment, useContext } from 'react';
import type { KeyRolePerson } from '@/lib/v3/keyRoles';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { initialsFromName } from '@/lib/v3/roster/viewer/viewerRules';
import { PersonFace } from '@/v3/ui';
import { KeyRoleSourceContext, splitNames } from './rolePicker/source';

/** Someone shown on a role: from Rock with an id, or a name typed on the runsheet. */
type Shown = Partial<KeyRolePerson> & { name: string };

/**
 * Who a role's value names. Rock's people are used only while the value is exactly their names, so a
 * typed or since-changed value is never given someone's picture.
 */
export function rolePeople(role: PlanKeyRole): Shown[] {
  if (role.people?.map((p) => p.name).join(', ') === role.value) return role.people!;
  return splitNames(role.value).map((name) => ({ name }));
}

/**
 * One person's picture on a role: the photo of someone Rock has one for, otherwise the initials. A
 * name typed on the runsheet never asks for a picture. `teamRole` is given by the role picker, whose
 * people are checked against that role's team.
 */
export function RoleFace({ person, teamRole }: { person: Shown; teamRole?: string }) {
  const photoSrc = useContext(KeyRoleSourceContext)?.photoSrc;
  const { personId, hasPhoto, initials, name } = person;
  return (
    <PersonFace
      initials={initials ?? initialsFromName(name)}
      src={hasPhoto && personId !== undefined ? photoSrc?.(personId, teamRole) : undefined}
    />
  );
}

/** A role's names, each with its picture. The text reads as the names joined by commas. */
export function RoleNames({ role }: { role: PlanKeyRole }) {
  const people = rolePeople(role);
  return (
    <>
      {people.map((person, index) => (
        <Fragment key={person.personId ?? `${person.name}-${index}`}>
          {index > 0 ? ' ' : null}
          <span className="v3-named">
            <RoleFace person={person} />
            <span>{index < people.length - 1 ? `${person.name},` : person.name}</span>
          </span>
        </Fragment>
      ))}
    </>
  );
}
