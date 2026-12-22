'use client';

import { createContext } from 'react';
import type { TableHistory } from './tableHistory';

/** The service's undo history, for an editor outside the grid. Null where there is none (a gallery). */
export const HistoryContext = createContext<TableHistory | null>(null);
