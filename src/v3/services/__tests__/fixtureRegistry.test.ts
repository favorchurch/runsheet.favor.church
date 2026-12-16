import { fixtureRegistry } from '@/v3/fixtures/registry';
import { shellFixtures } from '@/v3/shell/fixtures';
import { workspaceFixtures } from '@/v3/workspace/fixtures';
import { actionFixtures } from '@/v3/actions/fixtures';
import { awarenessFixtures } from '@/v3/awareness/fixtures';
import { historyFixtures } from '@/v3/history/fixtures';
import { editorFixtures } from '@/v3/editor/fixtures';
import { runsheetTabFixtures } from '@/v3/runsheet-tab/fixtures';
import { liveEditFixtures } from '@/v3/live-edit/fixtures';
import { offlineFixtures } from '@/v3/offline/fixtures';
import { bulkFixtures } from '@/v3/bulk/fixtures';
import { servicesFixtures } from '@/v3/services/fixtures';
import { batchFixtures } from '@/v3/batch/fixtures';
import { homeRosterFixtures } from '@/v3/home/fixtureIndex';
import { rev5Fixtures } from '@/v3/fixtures/gallery/rev5';
import { motionFixtures } from '@/v3/motion/fixtures';
import { uiFixtures } from '@/v3/ui/fixtures';

describe('fixture registry', () => {
  const sources: Record<string, Record<string, unknown>> = {
    gallery: { primitives: 1, D16: 1 },
    shellFixtures,
    workspaceFixtures,
    actionFixtures,
    awarenessFixtures,
    historyFixtures,
    editorFixtures,
    runsheetTabFixtures,
    liveEditFixtures,
    offlineFixtures,
    bulkFixtures,
    servicesFixtures,
    batchFixtures,
    homeRosterFixtures,
    rev5Fixtures,
    motionFixtures,
    uiFixtures,
  };

  it('gives every render id to exactly one fixture map', () => {
    const owners = new Map<string, string[]>();
    for (const [name, map] of Object.entries(sources)) {
      for (const id of Object.keys(map)) owners.set(id, [...(owners.get(id) ?? []), name]);
    }
    const shared = [...owners].filter(([, names]) => names.length > 1);
    expect(shared).toEqual([]);
    expect(Object.keys(fixtureRegistry).sort()).toEqual([...owners.keys()].sort());
  });

  it('serves the services renders from the services fixtures', () => {
    for (const [id, screen] of Object.entries(servicesFixtures)) expect(fixtureRegistry[id]).toBe(screen);
  });
});
