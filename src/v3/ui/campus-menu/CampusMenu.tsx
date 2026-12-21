'use client';

import { BuildingOffice2Icon, ChevronDownIcon, GlobeAsiaAustraliaIcon } from '@heroicons/react/24/outline';
import { Menu } from '../Menu';

/** The Global entry (#286): under a divider after the campuses, for a person with Global access. */
export interface CampusMenuGlobal {
  /** Global is the chosen view: the button shows the globe and "Global", and no campus is checked. */
  selected: boolean;
  onSelect: () => void;
}

/** `C` is the page's campus code type, e.g. RunsheetCampusCode. */
export interface CampusMenuProps<C extends string> {
  campuses: C[];
  value: C | null;
  onChange: (campus: C) => void;
  /** Each campus's name, e.g. CAMPUS_NAMES from the page's model. */
  names: Record<C, string>;
  /** Adds the Global entry. Omit it for a person without Global access: the menu is then unchanged. */
  global?: CampusMenuGlobal;
}

const GLOBAL_NAME = 'Global';

/**
 * The header campus switch Services uses (building icon, campus, chevron). Services shows it for a
 * person with more than one campus, or with Global access; Roster shows it for every leader. Load campus-menu.css with the page. It sits in the page bar before the avatar;
 * on desktop the rail keeps the account.
 */
export function CampusMenu<C extends string>({ campuses, value, onChange, names, global }: CampusMenuProps<C>) {
  const inGlobal = Boolean(global?.selected);
  const current = inGlobal ? GLOBAL_NAME : value ? names[value] : '';
  const TriggerIcon = inGlobal ? GlobeAsiaAustraliaIcon : BuildingOffice2Icon;
  return (
    <Menu
      label={`Campus: ${current}`}
      triggerClassName="v3-btn v3-campus-btn"
      selectable
      trigger={
        <>
          <TriggerIcon aria-hidden="true" className="v3-ic" />
          <span>{current}</span>
          <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
        </>
      }
      items={[
        ...campuses.map((c) => ({ id: c, label: names[c], selected: !inGlobal && c === value, onSelect: () => onChange(c) })),
        ...(global
          ? [{ id: 'global', label: GLOBAL_NAME, selected: inGlobal, separatorBefore: true, onSelect: global.onSelect }]
          : []),
      ]}
    />
  );
}
