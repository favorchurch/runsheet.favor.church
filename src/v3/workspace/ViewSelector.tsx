'use client';

import { EyeIcon } from '@heroicons/react/24/outline';
import { Menu } from '@/v3/ui';
import { TEAM_VIEWS, teamView, type TeamViewId } from './model';

/**
 * Floating round View button (an eye), bottom-center of the timeline column on every width; its name
 * says the view ("View: All"), and a small dot marks a team view other than All (Rico's mobile
 * prototype, Dec 2026). It opens a small popover (a menu of radio options), not an accordion.
 * Choosing returns focus to the button.
 */
export function ViewSelector({ value, onChange }: { value: TeamViewId; onChange: (id: TeamViewId) => void }) {
  const current = teamView(value);
  return (
    <div className="v3-fab v3-ws-fab">
      <Menu
        label={`View: ${current.label}`}
        triggerClassName="v3-fab-btn v3-fab-eye"
        placement="up"
        selectable
        caption="Other teams stay in place, shown lighter."
        trigger={
          <>
            <EyeIcon aria-hidden="true" className="v3-ic" />
            {current.id !== 'all' ? <span className="v3-fab-dot" aria-hidden="true" /> : null}
          </>
        }
        items={TEAM_VIEWS.map((view) => ({
          id: view.id,
          label: view.label,
          selected: view.id === value,
          onSelect: () => onChange(view.id),
        }))}
      />
    </div>
  );
}
