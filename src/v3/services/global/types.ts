import type { CreateGlobalRunsheetInput, CreateGlobalRunsheetResult } from '@/server-actions/v3/global/createGlobalRunsheet';

export type { CreateGlobalRunsheetInput, CreateGlobalRunsheetResult };

/** The server action the Global create sheet calls. Fixtures and tests pass a fake. */
export interface GlobalActions {
  createGlobalRunsheet: (input: CreateGlobalRunsheetInput) => Promise<CreateGlobalRunsheetResult>;
}
