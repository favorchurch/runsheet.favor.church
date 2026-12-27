'use client';

/**
 * Convert to section and Section timing in the Table (runsheet 255, rule M4): the one section sheet over the
 * draft's rows. Done puts the change in the Table's draft as one step; nothing is sent before the bar's Save.
 */
import type { TableDraft } from '@/v3/bulk/tableDraft';
import type { SheetMode } from '../sheet/model';
import { SectionSheet } from '../sheet/SectionSheet';

export interface TableSheetAsk {
  id: number;
  mode: SheetMode;
}

export function TableSectionSheet({ ask, draft, serviceStart, onClose }: { ask: TableSheetAsk; draft: TableDraft; serviceStart: number; onClose: () => void }) {
  // A deleted row is struck through until Save: it takes no share and heads nothing.
  const rows = draft.rows.filter((row) => !draft.rowMarks.get(row.id)?.deleted);
  if (!rows.some((row) => row.id === ask.id)) return null;
  return (
    <SectionSheet
      key={ask.id + ':' + ask.mode}
      rows={rows}
      id={ask.id}
      mode={ask.mode}
      serviceStart={serviceStart}
      drafting
      // A heading not saved yet sets its own time only, as in Cards.
      fixedMinutes={draft.newHeading(ask.id)}
      save={async (change) => {
        // A reload can take a row the sheet still lists: its change would land somewhere else.
        const here = new Set(rows.map((row) => row.id));
        const named = [...change.fields.map((field) => field.itemId), ...(change.insert?.beforeItemId == null ? [] : [change.insert.beforeItemId])];
        if (!named.every((id) => here.has(id))) return { status: 'failed', unanswered: false, message: 'The runsheet changed. Close this and open it again.' };
        draft.section(change);
        onClose();
        return { status: 'saved' };
      }}
      onClose={onClose}
    />
  );
}
