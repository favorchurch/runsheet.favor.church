'use client';

import { useRouter } from 'next/navigation';
import { Button, Dialog } from '@/v3/ui';
import { leavingWithOverlay } from '@/v3/ui/overlayHistory';
import { formatClock, formatShortDate, serviceRowTitle, type ServiceRowView } from '../model';

/**
 * Issue 638: asked before a runsheet is started for an event that may have been moved in Rock. It names the
 * runsheet of the same name that is on a date or time Rock no longer has. The app cannot know that it is the
 * same event, so a new one can still be made.
 */
export function EarlierRunsheet({ row, onNew, onClose }: { row: ServiceRowView; onNew: () => void; onClose: () => void }) {
  const router = useRouter();
  const earlier = row.awaiting?.earlier ?? [];
  const zone = row.global && row.global.campus !== 'MNL' ? ' MNL' : '';
  const when = ({ date, time }: { date: string; time: string }) => `${formatShortDate(date)}${time ? `, ${formatClock(time)}${zone}` : ''}`;
  const open = (id: number) => {
    leavingWithOverlay();
    onClose();
    router.push(`/services/${id}`);
  };
  return (
    <Dialog open onClose={onClose} title="Was this event moved?" footer={<Button onClick={onNew}>Create a new runsheet</Button>}>
      <p>
        {row.name} already has a runsheet on a date or time that Rock no longer lists. If {serviceRowTitle(row)}
        {row.date ? ` on ${formatShortDate(row.date)}` : ''} is the same event, open that runsheet and do not make a second one.
      </p>
      <div className="v3-aw-earlier">
        {earlier.map((runsheet) => (
          <Button key={runsheet.id} variant="primary" wide onClick={() => open(runsheet.id)}>
            Open the runsheet of {when(runsheet)}
          </Button>
        ))}
      </div>
    </Dialog>
  );
}
