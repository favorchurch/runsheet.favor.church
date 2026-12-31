import { ArrowPathIcon } from '@heroicons/react/24/outline';
import type { MenuItem } from '@/v3/ui';

/** "Reset to template" at the top of the menu's last group, above Delete service. `blocked`: why it waits, said beside it. */
export function withReset(items: MenuItem[], blocked: string | null, onSelect: () => void): MenuItem[] {
  return items.flatMap((item) =>
    item.id === 'delete'
      ? [
          {
            id: 'reset',
            label: blocked ? (
              <>
                Reset to template <span className="v3-act-small v3-muted">{blocked}</span>
              </>
            ) : (
              'Reset to template'
            ),
            icon: <ArrowPathIcon aria-hidden="true" className="v3-ic" />,
            disabled: blocked !== null,
            separatorBefore: true,
            onSelect,
          },
          { ...item, separatorBefore: false },
        ]
      : [item],
  );
}
