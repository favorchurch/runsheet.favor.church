'use client';

import { ChevronDownIcon } from '@heroicons/react/24/outline';
import type { ReactNode } from 'react';
import { phaseWord, type ServicePhase } from './lifecycle';
import { Menu } from '@/v3/ui';

export interface PickerService {
  id: number;
  title: string;
  /** "9:00 AM". */
  time?: string;
  phase: ServicePhase;
}

function optionLabel(service: PickerService): ReactNode {
  const word = phaseWord(service.phase);
  return (
    <>
      {service.time ? `${service.title} · ${service.time}` : service.title}
      {word ? <span className="v3-muted"> · {word}</span> : null}
    </>
  );
}

/**
 * The Runsheet tab's title when the campus has more than one service today (SPEC 13.1): the title
 * itself opens "Today · <campus>", each option marked Live or Ended after its time, the open one
 * checked. With one service there is no picker. Only services the person may open are offered:
 * the server leaves out any runsheet it refuses.
 */
export function ServicePicker({
  services,
  selectedId,
  campusName,
  onPick,
  children,
}: {
  services: readonly PickerService[];
  selectedId: number;
  campusName: string;
  onPick: (id: number) => void;
  /** The title as shown: name, and the time at 1180 and up. */
  children: ReactNode;
}) {
  const current = services.find((service) => service.id === selectedId);
  if (services.length < 2 || !current) return <>{children}</>;
  return (
    <Menu
      label={`${current.time ? `${current.title}, ${current.time}` : current.title}. Choose another service today`}
      triggerClassName="v3-ws-pick"
      placement="start"
      selectable
      caption={`Today · ${campusName}`}
      trigger={
        <>
          <span className="v3-ws-pick-t">{children}</span>
          <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
        </>
      }
      items={services.map((service) => ({
        id: String(service.id),
        label: optionLabel(service),
        selected: service.id === selectedId,
        onSelect: () => onPick(service.id),
      }))}
    />
  );
}
