'use client';

import { ChevronDownIcon } from '@heroicons/react/24/outline';
import { Menu } from '@/v3/ui';
import type { TabService } from './schedule';

/** The label a service has in the picker: its start time, or its name when the name has none. */
export function serviceLabel(service: Pick<TabService, 'time' | 'title'>): string {
  return service.time ?? service.title;
}

/**
 * Chooses among today's services (SPEC "Runsheet tab": a picker when there are several). The
 * trigger shows the open service's start time; the options add the service name.
 */
export function ServicePicker({
  services,
  selectedId,
  onPick,
}: {
  services: readonly Pick<TabService, 'id' | 'time' | 'title'>[];
  selectedId: number;
  onPick: (id: number) => void;
}) {
  const current = services.find((service) => service.id === selectedId) ?? services[0];
  if (services.length < 2 || !current) return null;
  return (
    <Menu
      label={`Service: ${serviceLabel(current)}`}
      triggerClassName="v3-btn v3-rt-pick"
      selectable
      caption="Services on today's date."
      trigger={
        <>
          <span>{serviceLabel(current)}</span>
          <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
        </>
      }
      items={services.map((service) => ({
        id: String(service.id),
        label: service.time ? `${service.time} · ${service.title}` : service.title,
        selected: service.id === selectedId,
        onSelect: () => onPick(service.id),
      }))}
    />
  );
}
