/**
 * Builds a review-ready propagation plan from a set of candidate cell
 * changes and the row matches for each target sibling. Every real edit shows
 * up here regardless of which column it's on — the only thing filtered out
 * is `SIBLINGKEY` itself, an internal bookkeeping attribute never surfaced
 * as an editable cell in the first place.
 *
 * Classic cannot make or change a section (runsheet 255), so the plan never
 * writes SECTION and never removes a heading from another service. A heading and
 * an activity are not the same row, even when their titles match them up.
 */
import { SECTION_ATTRIBUTE_KEY, SIBLINGKEY_ATTRIBUTE_KEY } from '@/constants/runsheetColumns';
import type { MatchResult } from '@/lib/runsheetMatch';
import type { SiblingChannel } from '@/lib/runsheetSiblings';
import type { DynamicAttributeColumn, RunsheetItemRow } from '@/types/Runsheet';
import { rowSection } from '@/v3/sections/read/classicTimes';

export interface CandidateCellChange {
  /** The source row's own id — the stable identity used for matching, since `itemTitle` can itself be one of the edited columns. */
  itemId: number;
  itemTitle: string;
  columnKey: string;
  columnName: string;
  newValue: string;
  previousValue: string;
  /** Present if this change represents an entirely new row to be inserted. */
  isNewRow?: boolean;
  /** The full row data, required if isNewRow is true */
  sourceRow?: RunsheetItemRow;
  /** Present if this change represents a source row deleted in the save. */
  isDeletedRow?: boolean;
}

export type CellStatus = 'clean' | 'diverged' | 'unmatched' | 'added' | 'exists' | 'removed';

/** Statuses with nothing to apply — never selectable in the review. */
export function isSkippedStatus(status: CellStatus): boolean {
  return status === 'unmatched' || status === 'exists';
}

export interface CellChange {
  itemTitle: string;
  columnKey: string;
  columnName: string;
  newValue: string;
  sourcePreviousValue: string;
  targetCurrentValue: string | null;
  /** The matched row's own id in the target sheet, used to locate it at execute time — title text is display-only and may not match (e.g. a rename hasn't landed on the target yet). */
  targetItemId: number | null;
  status: CellStatus;
  selected: boolean;
  isNewRow?: boolean;
  sourceRow?: RunsheetItemRow;
  isDeletedRow?: boolean;
}

export interface PropagationTarget {
  channel: SiblingChannel;
  changes: CellChange[];
}

export interface PropagationPlan {
  targets: PropagationTarget[];
}

function isExcludedColumn(columnKey: string): boolean {
  return columnKey === SIBLINGKEY_ATTRIBUTE_KEY || columnKey === SECTION_ATTRIBUTE_KEY;
}

export function buildPropagationPlan(
  candidateChanges: CandidateCellChange[],
  matchResultsByChannel: Map<number, MatchResult>,
  targets: SiblingChannel[],
  // Kept for call-site compatibility; no longer used to exclude columns —
  // every real edit is shown, regardless of its column.
  _columns: DynamicAttributeColumn[],
): PropagationPlan {
  const eligibleChanges = candidateChanges.filter((c) => !isExcludedColumn(c.columnKey));

  const planTargets: PropagationTarget[] = targets.map((channel) => {
    const matchResult = matchResultsByChannel.get(channel.channelId);
    const changes: CellChange[] = [];
    // The candidate row's match in this service, unless only one of the two is a section heading.
    const matchFor = (itemId: number) => {
      const match = matchResult?.matches.find((m) => m.sourceRow.id === itemId);
      if (!match?.targetRow || !rowSection(match.sourceRow) !== !rowSection(match.targetRow)) return undefined;
      return match.targetRow;
    };

    for (const candidate of eligibleChanges) {
      if (candidate.isNewRow) {
        // The new row is part of the matched source rows, so a target that
        // already has the same segment pairs up here — don't insert it twice.
        const existing = matchFor(candidate.itemId);
        changes.push({
          itemTitle: candidate.itemTitle,
          columnKey: candidate.columnKey,
          columnName: candidate.columnName,
          newValue: candidate.newValue,
          sourcePreviousValue: candidate.previousValue,
          targetCurrentValue: null,
          targetItemId: existing && typeof existing.id === 'number' ? existing.id : null,
          status: existing ? 'exists' : 'added',
          selected: !existing,
          isNewRow: true,
          sourceRow: candidate.sourceRow,
        });
        continue;
      }

      if (candidate.isDeletedRow) {
        // The deleted row is fed to the matcher alongside the remaining rows,
        // so its counterpart in each target pairs up by id like any edit.
        const counterpart = matchFor(candidate.itemId);
        const counterpartId =
          counterpart && !rowSection(counterpart) && typeof counterpart.id === 'number' ? counterpart.id : null;
        changes.push({
          itemTitle: candidate.itemTitle,
          columnKey: candidate.columnKey,
          columnName: candidate.columnName,
          newValue: candidate.newValue,
          sourcePreviousValue: candidate.previousValue,
          targetCurrentValue: null,
          targetItemId: counterpartId,
          status: counterpartId === null ? 'unmatched' : 'removed',
          selected: counterpartId !== null,
          isDeletedRow: true,
        });
        continue;
      }

      // Matched by id, not title text — the title itself may be one of the
      // columns that just changed, so it can't double as the join key.
      const targetRow = matchFor(candidate.itemId);

      if (!targetRow) {
        changes.push({
          itemTitle: candidate.itemTitle,
          columnKey: candidate.columnKey,
          columnName: candidate.columnName,
          newValue: candidate.newValue,
          sourcePreviousValue: candidate.previousValue,
          targetCurrentValue: null,
          targetItemId: null,
          status: 'unmatched',
          selected: false,
        });
        continue;
      }

      const targetCurrentValue = targetRow.attributeValues?.[candidate.columnKey] ?? '';
      const isClean = targetCurrentValue === candidate.previousValue;

      changes.push({
        itemTitle: candidate.itemTitle,
        columnKey: candidate.columnKey,
        columnName: candidate.columnName,
        newValue: candidate.newValue,
        sourcePreviousValue: candidate.previousValue,
        targetCurrentValue,
        targetItemId: typeof targetRow.id === 'number' ? targetRow.id : null,
        status: isClean ? 'clean' : 'diverged',
        selected: isClean,
      });
    }

    return { channel, changes };
  });

  return { targets: planTargets };
}
