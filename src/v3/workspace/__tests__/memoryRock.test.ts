import { DURATION_FIELD_KEY, SONG_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { memoryRock } from '../fixtures/memoryRock';
import { ACT, fixturePlan } from '../fixtures/data';
import { workspaceFixtures } from '../fixtures';
import { fixtureRegistry } from '@/v3/fixtures/registry';

/* Issue 307: the in-memory Rock behind /dev/v3/R307-* keeps what it is given. */

const plan = fixturePlan({ canEdit: true });
const save = (rock: ReturnType<typeof memoryRock>, itemId: number, field: string, value: string) =>
  rock.save({ itemId, field, value, baseValue: '' } as Parameters<typeof rock.save>[0]);

it('brings an activity back holding what it held when it was taken out, saves since the plan loaded included', async () => {
  const rock = memoryRock(plan);
  await save(rock, ACT.sermon, TITLE_FIELD_KEY, 'Message');
  await save(rock, ACT.sermon, DURATION_FIELD_KEY, '50');
  await save(rock, ACT.sermon, SONG_FIELD_KEY, '77');
  await save(rock, ACT.sermon, 'LIGHTING', 'Low');

  const removed = await rock.actions.deleteActivity({ itemId: ACT.sermon });
  if (removed.status !== 'saved') throw new Error('not deleted');
  const held = { title: 'Message', durationMinutes: 50, songItemId: 77 };
  expect(removed.restore).toEqual(expect.objectContaining({ ...held, attributeValues: expect.objectContaining({ LIGHTING: 'Low' }) }));
  expect(await save(rock, ACT.sermon, TITLE_FIELD_KEY, 'Late')).toEqual(expect.objectContaining({ status: 'failed' }));

  const back = await rock.actions.restoreActivity({ snapshot: removed.restore });
  if (back.status !== 'saved') throw new Error('not restored');
  expect(rock.read(back.itemId)).toEqual(expect.objectContaining(held));
});

it('copies a duplicated activity and holds an added one', async () => {
  const rock = memoryRock(plan);
  await save(rock, ACT.mc2, TITLE_FIELD_KEY, 'Offering');
  const copied = await rock.actions.duplicateActivity({ itemId: ACT.mc2 });
  const added = await rock.actions.addActivity({ afterItemId: null, title: 'New activity', durationMinutes: 5 });
  if (copied.status !== 'saved' || added.status !== 'saved') throw new Error('not saved');
  await save(rock, copied.itemId, TITLE_FIELD_KEY, 'Copy');
  expect(rock.read(ACT.mc2)?.title).toBe('Offering');
  expect(rock.read(copied.itemId)?.title).toBe('Copy');
  expect(rock.read(added.itemId)).toEqual(expect.objectContaining({ title: 'New activity', durationMinutes: 5 }));
});

it('registers the Green renders with the workspace and the Classic one with the look fixtures', () => {
  for (const id of ['R307-timeline', 'R307-timeline-toggles']) expect(fixtureRegistry[id]).toBe(workspaceFixtures[id]);
  expect(fixtureRegistry['R307-classic-timeline-toggles']).toBeDefined();
});
