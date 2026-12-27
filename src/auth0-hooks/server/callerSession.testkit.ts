import type { ApprovedChange } from './callerSession';

/** An approved change that names these people, for tests. */
export const approval = (...personIds: number[]): ApprovedChange => ({
  id: 'change-1',
  recipients: personIds.map((id) => ({ id: String(id), name: `Test Person${id}`, how: 'email', when: 'now' })),
});
