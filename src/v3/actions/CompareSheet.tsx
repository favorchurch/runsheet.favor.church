'use client';

import { useState } from 'react';
import { Button, Dialog } from '@/v3/ui';
import { CheckRow } from './CheckRow';
import { COMPARE_MAX, type CompareSet } from './useCompareSet';

/**
 * Compare in the More menu (issue 670): the services to put beside this one, those of the same day. With one other
 * service it is chosen already.
 */
export function CompareSheet({ set, onCompare, onClose }: { set: CompareSet; onCompare: (channelIds: number[]) => void; onClose: () => void }) {
  const [chosen, setChosen] = useState<ReadonlySet<number>>(
    () => new Set(set.active ? set.toggles.filter((toggle) => toggle.on).map((toggle) => toggle.service.channelId) : set.toggles.length === 1 ? [set.toggles[0].service.channelId] : []),
  );
  const full = chosen.size >= COMPARE_MAX - 1;
  const check = (id: number, on: boolean) =>
    setChosen((was) => {
      const next = new Set(was);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  return (
    <Dialog
      open
      onClose={onClose}
      title="Compare with"
      footer={
        <Button variant="primary" disabled={chosen.size === 0 && !set.active} onClick={() => onCompare(set.toggles.map((toggle) => toggle.service.channelId).filter((id) => chosen.has(id)))}>
          Compare
        </Button>
      }
    >
      {set.toggles.map(({ service, text }) => (
        <CheckRow
          key={service.channelId}
          checked={chosen.has(service.channelId)}
          disabled={full && !chosen.has(service.channelId)}
          onChange={(on) => check(service.channelId, on)}
          hint={service.title}
        >
          {text}
        </CheckRow>
      ))}
    </Dialog>
  );
}
