'use client';

import { BuildingOffice2Icon, ChevronDownIcon } from '@heroicons/react/24/outline';
import { Menu } from '../Menu';

/** `C` is the page's campus code type, e.g. RunsheetCampusCode. */
export interface CampusMenuProps<C extends string> {
  campuses: C[];
  value: C;
  onChange: (campus: C) => void;
  /** Each campus's name, e.g. CAMPUS_NAMES from the page's model. */
  names: Record<C, string>;
}

/**
 * The header campus switch Services uses (building icon, campus, chevron). Services shows it for a
 * person with more than one campus; Roster shows it for every leader. Load campus-menu.css with the page. It sits in the page bar before the avatar;
 * on desktop the rail keeps the account.
 */
export function CampusMenu<C extends string>({ campuses, value, onChange, names }: CampusMenuProps<C>) {
  return (
    <Menu
      label={`Campus: ${names[value]}`}
      triggerClassName="v3-btn v3-campus-btn"
      selectable
      trigger={
        <>
          <BuildingOffice2Icon aria-hidden="true" className="v3-ic" />
          <span>{names[value]}</span>
          <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
        </>
      }
      items={campuses.map((c) => ({ id: c, label: names[c], selected: c === value, onSelect: () => onChange(c) }))}
    />
  );
}
