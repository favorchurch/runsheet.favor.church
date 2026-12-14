import { fixtureRegistry } from '@/v3/fixtures/registry';
import { actionFixtures } from '@/v3/actions/fixtures';
import { awarenessFixtures } from '@/v3/awareness/fixtures';
import { batchFixtures } from '@/v3/batch/fixtures';
import { bulkFixtures } from '@/v3/bulk/fixtures';
import { editorFixtures } from '@/v3/editor/fixtures';
import { historyFixtures } from '@/v3/history/fixtures';
import { homeRosterFixtures } from '@/v3/home/fixtureIndex';
import { liveEditFixtures } from '@/v3/live-edit/fixtures';
import { offlineFixtures } from '@/v3/offline/fixtures';
import { runsheetTabFixtures } from '@/v3/runsheet-tab/fixtures';
import { servicesFixtures } from '@/v3/services/fixtures';
import { shellFixtures } from '@/v3/shell/fixtures';
import { workspaceFixtures } from '@/v3/workspace/fixtures';

// The shared registry merges these with object spreads, so a render id two modules both
// register is silently shadowed by the later spread, and a dropped spread loses its renders.
const modules: Record<string, Record<string, unknown>> = {
  actionFixtures,
  awarenessFixtures,
  batchFixtures,
  bulkFixtures,
  editorFixtures,
  historyFixtures,
  homeRosterFixtures,
  liveEditFixtures,
  offlineFixtures,
  runsheetTabFixtures,
  servicesFixtures,
  shellFixtures,
  workspaceFixtures,
};

describe('gallery fixture registry', () => {
  it('registers each render id in only one fixture module', () => {
    const owners = new Map<string, string[]>();
    for (const [name, fixtures] of Object.entries(modules)) {
      for (const id of Object.keys(fixtures)) owners.set(id, [...(owners.get(id) ?? []), name]);
    }
    const duplicates = [...owners].filter(([, names]) => names.length > 1);
    expect(duplicates).toEqual([]);
  });

  it.each(Object.keys(modules))('keeps every %s render in the registry', (name) => {
    const fixtures = modules[name];
    const missing = Object.keys(fixtures).filter((id) => fixtureRegistry[id] !== fixtures[id]);
    expect(missing).toEqual([]);
  });
});
