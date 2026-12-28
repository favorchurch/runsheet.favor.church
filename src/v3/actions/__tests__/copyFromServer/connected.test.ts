import { describe, expect, it, jest } from '@jest/globals';

jest.mock('../../server/copyRows', () => Object.fromEntries(
  ['previewCopyRows', 'applyCopyRows', 'listCopySources', 'loadCopySource', 'previewCopyFrom', 'applyCopyFrom']
    .map((name) => [name, jest.fn(async () => name)]),
));

import { connectServiceActions } from '../../connected';

describe('copy from another service, as the app is connected', () => {
  it('reaches its own server actions, not those of copy to', async () => {
    const api = connectServiceActions();

    expect([
      await api.listCopySources(2),
      await api.loadCopySource({ sourceId: 1, targetId: 2 }),
      await api.previewCopyFrom({ sourceId: 1, targetId: 2, itemIds: [3], includePeople: false }),
      await api.applyCopyFrom({ sourceId: 1, targetId: 2, itemIds: [3], includePeople: false, fingerprint: '', replaceFields: [] }),
    ]).toEqual(['listCopySources', 'loadCopySource', 'previewCopyFrom', 'applyCopyFrom']);
  });
});
