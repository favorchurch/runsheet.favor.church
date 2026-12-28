/**
 * @jest-environment jsdom
 */
import { copyFromServer, PERSON_KEY } from '@/v3/actions/fixtures/copyFromServer';
import { ACT } from '@/v3/workspace/fixtures/data';

/* Issue 543 M8: the made-up Rock has to differ between stored and shown values where Rock does, or Undo's tests
   pass over what breaks on the real one. */

const rowOf = (server: ReturnType<typeof copyFromServer>, id: number) => server.plan().activities.find((row) => row.id === id)!;
const save = (server: ReturnType<typeof copyFromServer>, itemId: number, field: string, value: string, baseValue: string) =>
  server.client.save({ itemId, field, value, baseValue, restoring: true });

async function removed(server: ReturnType<typeof copyFromServer>, id: number) {
  const result = await server.client.remove(id);
  if (result.status !== 'saved') throw new Error(result.error);
  return result.restore;
}

it("gives a removed row's snapshot the shape Rock's has: length and song apart, stored values, no empty ones", async () => {
  const server = copyFromServer({ stored: { [ACT.slowSongs]: { PLATFORM: PERSON_KEY } } });
  expect(rowOf(server, ACT.slowSongs).fields.PLATFORM).toBe('Liza Ramos');
  const snapshot = await removed(server, ACT.slowSongs);
  expect(snapshot).toMatchObject({ title: 'Slow Songs', durationMinutes: 20, songItemId: 4 });
  expect(snapshot.attributeValues.PLATFORM).toBe(PERSON_KEY);
  expect(Object.keys(snapshot.attributeValues)).not.toEqual(expect.arrayContaining(['DURATION']));
  expect(Object.keys(snapshot.attributeValues)).not.toEqual(expect.arrayContaining(['SONGITEMID']));
  expect(Object.values(snapshot.attributeValues)).not.toContain('');
});

it('brings a row back with the length and song of the snapshot', async () => {
  const server = copyFromServer();
  const snapshot = await removed(server, ACT.slowSongs);
  const result = await server.client.restore({ snapshot, requestKey: 'one' });
  if (result.status !== 'saved') throw new Error(result.error);
  expect(rowOf(server, result.itemId).fields).toMatchObject({ DURATION: '20', SONGITEMID: '4' });
});

it('shows no length as 0 and refuses an empty one', async () => {
  const server = copyFromServer({ stored: { [ACT.sermon]: { DURATION: '' } } });
  expect(rowOf(server, ACT.sermon).fields.DURATION).toBe('0');
  await expect(save(server, ACT.sermon, 'DURATION', '', '0')).resolves.toMatchObject({ status: 'failed', reason: 'rejected' });
  await expect(save(server, ACT.sermon, 'DURATION', '5', '0')).resolves.toMatchObject({ status: 'saved' });
});

it("shows music with no song picked as no song, and takes only the stored 0 as its base", async () => {
  const server = copyFromServer({ stored: { [ACT.slowSongs]: { SONGITEMID: '0' } } });
  expect(rowOf(server, ACT.slowSongs).fields.SONGITEMID).toBe('');
  expect(rowOf(server, ACT.slowSongs).songItemId).toBeNull();
  await expect(save(server, ACT.slowSongs, 'SONGITEMID', '7', '')).resolves.toMatchObject({ status: 'conflict' });
  await expect(save(server, ACT.slowSongs, 'SONGITEMID', '7', '0')).resolves.toMatchObject({ status: 'saved' });
});

it('leaves one read, remove or restore unanswered when told to', async () => {
  const server = copyFromServer();
  server.fail('read');
  await expect(server.client.read()).resolves.toBeNull();
  await expect(server.client.read()).resolves.not.toBeNull();

  server.fail('remove', 1);
  const snapshot = await removed(server, ACT.fastSongs);
  await expect(server.client.remove(ACT.sermon)).resolves.toMatchObject({ status: 'failed' });
  expect(rowOf(server, ACT.sermon)).toBeDefined();

  server.fail('restore');
  await expect(server.client.restore({ snapshot, requestKey: 'one' })).resolves.toMatchObject({ status: 'failed' });
  await expect(server.client.restore({ snapshot, requestKey: 'one' })).resolves.toMatchObject({ status: 'saved' });
});
