'use client';

import { useRouter } from 'next/navigation';
import type { ReactNode } from 'react';
import { Button, Dialog, MiniLoading, Streamed, type Streamable } from '@/v3/ui';
import { eventKey, toGlobalRow, type GlobalListData, type GlobalRowView } from '../global/model';
import { NewGlobalRunsheetSheet, type NewGlobalRunsheetSheetProps } from '../global/NewGlobalRunsheetSheet';
import type { GlobalActions } from '../global/types';
import type { ServiceRowView } from '../model';

/** The create sheet's place while what it needs is still being read. */
export function StartWaiting({ title, onClose }: { title: string; onClose: () => void }): ReactNode {
  return (
    <Dialog open onClose={onClose} title={title} footer={<Button onClick={onClose}>Cancel</Button>}>
      <MiniLoading label="Loading templates" rows={3} />
    </Dialog>
  );
}

/**
 * The pressed row as the Global sheet's event. The Global list knows more of it (its end, its category).
 * Without the list, the row alone names it.
 */
function sheetEvent({ awaiting, global, name }: ServiceRowView, data: GlobalListData, now: Date): GlobalRowView | null {
  if (awaiting?.kind !== 'global' || !global) return null;
  const { scheduleId, manilaDate, manilaTime24 } = awaiting;
  const listed = data.events.find((event) => eventKey(event.scheduleId, event.manilaDate) === eventKey(scheduleId, manilaDate));
  return toGlobalRow(
    {
      guid: '',
      scheduleName: name,
      manilaTimeLabel: global.manilaTime,
      canEdit: true,
      youServe: false,
      ...listed,
      scheduleId,
      manilaDate,
      manilaTime24,
      runsheetId: null,
      runsheetTitle: null,
      createdBy: null,
    },
    global.campus,
    now,
  );
}

/** Issue 625: the Global list's own create sheet, opened from an event's row in a campus's Services list. */
export function StartGlobalRunsheet({
  row,
  data,
  actions,
  onClose,
  now,
  sheetProps,
}: {
  row: ServiceRowView;
  /** The Global events and templates, or the read still in flight. */
  data: Streamable<GlobalListData>;
  actions: GlobalActions;
  onClose: () => void;
  now?: Date;
  /** Fixtures: extra sheet state. */
  sheetProps?: Partial<NewGlobalRunsheetSheetProps>;
}) {
  const router = useRouter();
  return (
    <Streamed value={data} fallback={<StartWaiting title="New Global runsheet" onClose={onClose} />}>
      {(global) => (
        <NewGlobalRunsheetSheet
          open
          onClose={onClose}
          event={sheetEvent(row, global, now ?? new Date())}
          choices={[]}
          templates={global.templates}
          viewerZone={row.global?.campus ?? global.viewerZone}
          actions={actions}
          onTaken={() => router.refresh()}
          {...sheetProps}
        />
      )}
    </Streamed>
  );
}
