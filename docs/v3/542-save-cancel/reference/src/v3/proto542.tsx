'use client';
import { createContext, useContext, type ReactNode } from 'react';
/** Prototype 542 only: what the mock tells the real editor and reorder bar to show. Not app code. */
export interface Proto542 {
  isNew?: boolean;
  /** Line under the editor title. */
  sub?: string;
  /** Field ids marked "Changed": title, duration, detail, or a column key. */
  changed?: string[];
  failed?: string[];
  saving?: boolean;
  clean?: boolean;
  saveLabel?: string;
  /** A note above the editor's buttons (failed, partly failed). */
  note?: ReactNode;
  /** Shown under the Length field: someone else saved it while it was changed here. */
  conflict?: ReactNode;
  onSave?: () => void;
  onCancel?: () => void;
  /** X, Escape, the scrim, Back. */
  onOutside?: () => void;
}
export const Proto542Context = createContext<Proto542>({});
export const useProto542 = () => useContext(Proto542Context);
