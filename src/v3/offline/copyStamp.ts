import { createContext } from 'react';

/**
 * The access stamp the runsheet on screen was read under, when it is the one this load confirmed. A
 * device copy saved with it may be shown before fresh data; without it the copy is for offline
 * reading only.
 */
export const CopyStampContext = createContext<string | undefined>(undefined);
