'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { PlanActivity } from '@/lib/v3/plan/types';
import type { CellAt } from '../cells';
import type { TableColumn } from '../layout';
import { blockRect, cellKeyAt, findCell, isOneCell, type CellBlock, type CellKey } from './model';

/** A press on these leaves a block as it is: they act on it, or only move the table. */
const KEEPS_BLOCK = '.v3-bk-menu, .v3-bk-dot, .v3-bk-more, .tc-pop';

export interface CellBlockOptions {
  rows: readonly PlanActivity[];
  table: readonly TableColumn[];
  /** The selected cell: a block is one only while it starts from it. */
  sel: { id: number; col: number } | null;
  editing: boolean;
  /** A question about the block is up (runsheet 756): a press on it, or beside it, leaves the block. */
  held: boolean;
  tableRef: RefObject<HTMLTableElement | null>;
  wrapRef: RefObject<HTMLDivElement | null>;
}

/** The block of cells and the copied mark of the grid (issue 671 A), both held by activity and column key. */
export function useCellBlock({ rows, table, sel, editing, held, tableRef, wrapRef }: CellBlockOptions) {
  const [block, setBlock] = useState<CellBlock | null>(null);
  const [copied, setCopied] = useState<CellBlock | null>(null);
  const startsHere = block !== null && sel !== null && !editing && block.anchor.id === sel.id && block.anchor.key === table[sel.col]?.key;
  const live = startsHere ? blockRect(block, rows, table) : null;
  /** Null for one cell alone: that is the selected cell. */
  const rect = live && !isOneCell(live) ? live : null;
  const corner: CellAt | null = live && block ? findCell(block.corner, rows, table) : null;

  const end = useCallback(() => setBlock(null), []);
  // A drag holds on to `span` from the press: the rows are read as they are when it calls.
  const latest = useRef({ rows, table });
  latest.current = { rows, table };
  const span = useCallback((from: CellKey, to: CellAt) => {
    const { rows, table } = latest.current;
    if (rows[to.row] && table[to.col]) setBlock({ anchor: from, corner: cellKeyAt(to, rows, table) });
  }, []);

  // A press anywhere but a cell ends the block; a press on a cell is that cell's own business.
  const shown = rect !== null;
  useEffect(() => {
    if (!shown || held) return;
    const onDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      // The frame itself is its scroll bar.
      if (!target?.closest || target === wrapRef.current || target.closest(KEEPS_BLOCK)) return;
      if (tableRef.current?.contains(target) && target.closest('[data-cell]')) return;
      setBlock(null);
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => document.removeEventListener('pointerdown', onDown, true);
  }, [shown, held, tableRef, wrapRef]);

  return { rect, corner, span, end, copied, setCopied, copiedRect: copied ? blockRect(copied, rows, table) : null };
}
