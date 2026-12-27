'use client';

import { createContext } from 'react';

/** What the activity editor needs of a heading beside its draft (runsheet 255). The workspace provides it. */
export interface SectionEditor {
  /** Opens the section sheet on the heading being edited. Without it the timing is read-only. */
  openTiming?: () => void;
  /** Minutes from the runsheet's clock to the viewer's, for a Global runsheet. */
  clockShift: number;
}

export const SectionEditorContext = createContext<SectionEditor>({ clockShift: 0 });
