'use client';

import type { V3PresenceEntry } from '@/lib/v3/store/types';
import { Avatar } from '@/v3/ui';
import { initials } from './model';

const SHOWN = 3;

/** Other people on this service, as initials in the service header (SPEC "Collaboration"). */
export function PresenceAvatars({ people }: { people: readonly V3PresenceEntry[] }) {
  if (people.length === 0) return null;
  const shown = people.slice(0, SHOWN);
  const more = people.length - shown.length;
  return (
    <div className="v3-presence" role="group" aria-label="Also on this service">
      {shown.map((person) => (
        <Avatar
          key={person.personId}
          small
          initials={initials(person.displayName)}
          name={person.mode === 'editing' ? `${person.displayName}, editing` : person.displayName}
        />
      ))}
      {more > 0 ? <Avatar small initials={`+${more}`} name={`${more} more`} /> : null}
    </div>
  );
}
