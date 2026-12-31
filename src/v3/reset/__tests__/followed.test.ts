/**
 * @jest-environment jsdom
 */

/* Issue 309: a reset followed through what goes wrong around it. The modules are read in each test, so one that is
 * missing fails the test and not the file. */

const quick = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms / 400));
const until = async (check: () => unknown) => {
  for (let left = 400; !check(); left -= 1) {
    if (left === 0) throw new Error('It did not come.');
    await quick(2000);
  }
};
let rest: Array<() => void> = [];
function setup(options: object = {}) {
  /* eslint-disable @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires */
  const { createResetController } = require('../controller');
  const { fakeResetServer } = require('../fixtures/fakeServer');
  const { templateRows } = require('../fixtures/rows');
  const base = require('@/v3/actions/fixtures/data').sourcePlan(true).activities;
  /* eslint-enable @typescript-eslint/no-require-imports, @typescript-eslint/no-var-requires */
  const server = fakeResetServer({ rows: base, template: { name: 'Sunday Service', rows: templateRows(base[0]) }, ...options });
  const visit = () => {
    const reset = createResetController({ channelId: 2291, client: server.client, wait: quick });
    const changed = jest.fn();
    reset.setOnChanged(changed);
    rest.push(reset.rest);
    return { reset, changed, sheet: () => reset.getSnapshot().sheet, toast: () => reset.getSnapshot().toast };
  };
  return { server, visit, ...visit() };
}
type World = ReturnType<typeof setup>;
const resetNow = async ({ reset }: Pick<World, 'reset'>) => {
  await reset.ask();
  await reset.reset();
};
/** Another page stopped one part way, and is gone. */
const stoppedElsewhere = async () => {
  const world = setup({ next: 'stop' });
  await resetNow(world);
  world.reset.rest();
  return { ...world, ...world.visit() };
};
afterEach(() => {
  rest.forEach((stop) => stop());
  rest = [];
});

it('asked for over an open editor, the stopped reset is shown all the same', async () => {
  const { reset, sheet } = await stoppedElsewhere();
  reset.setQuiet(true);
  await reset.ask();
  await until(() => sheet()?.kind === 'stopped');
});

it('a second stop is still followed to its end by someone else', async () => {
  const { server, reset, changed, sheet } = await stoppedElsewhere();
  void reset.begin();
  await until(() => sheet()?.kind === 'stopped');
  // The look that follows the sheet has met the stopped reset by now.
  await quick(4000);
  const again = { status: 'stopped', reason: 'edited', activity: 'Sermon', changed: true, error: '"Sermon" was changed.' };
  jest.spyOn(server.client, 'step').mockResolvedValueOnce(again);
  await reset.tryAgain();
  expect(sheet()).toMatchObject({ kind: 'stopped', at: { error: again.error } });
  await quick(10_000);
  const before = changed.mock.calls.length;
  await server.client.step(6);
  await until(() => sheet() === null);
  expect(changed).toHaveBeenCalledTimes(before + 1);
});

it('a reset that ended while its answers were lost keeps its sheet, reads the runsheet again, and Try again tells the end', async () => {
  const { server, reset, changed, sheet, toast } = setup();
  const { step } = server.client;
  // Every answer is lost, though the server carries each step out.
  server.client.step = async (revision: number) => {
    await step(revision);
    throw new Error('offline');
  };
  await resetNow({ reset });
  expect(sheet()?.kind).toBe('stopped');
  await until(() => changed.mock.calls.length === 2);
  expect(sheet()?.kind).toBe('stopped');
  server.client.step = step;
  await reset.tryAgain();
  expect(toast()).toEqual({ message: 'Reset to Sunday Service.', undo: 6 });
});

it('one read that fails does not end the wait for someone who is editing', async () => {
  const { server, reset, sheet } = setup({ editing: { name: 'Paolo Reyes', activity: 'Sermon' } });
  await reset.ask();
  const read = jest.spyOn(server.client, 'read').mockRejectedValueOnce(new Error('gone'));
  await until(() => read.mock.calls.length > 1);
  expect(sheet()).toMatchObject({ off: false, note: null });
  server.setEditing(null);
  await until(() => sheet().facts.editing === null);
});

it('the wait for someone who is editing goes on after the connection was away', async () => {
  const { server, reset, sheet } = setup({ editing: { name: 'Paolo Reyes', activity: 'Sermon' } });
  await reset.ask();
  reset.rest();
  await quick(12_000);
  server.setEditing(null);
  void reset.begin();
  await until(() => sheet().facts.editing === null);
});

it('a stopped reset found before this page put the runsheet back is not shown after it', async () => {
  const { server, reset, sheet } = await stoppedElsewhere();
  reset.setQuiet(true);
  await reset.begin();
  const preview = await server.client.previewPutBack(6);
  expect(await reset.history.restore(6, preview)).toEqual({ how: 'done' });
  reset.setQuiet(false);
  await quick(4000);
  expect(sheet()).toBeNull();
});

it('a reset someone else is still stepping is never taken for a stopped one', async () => {
  const { server, reset, sheet, changed } = await stoppedElsewhere();
  server.setStepping(true);
  void reset.begin();
  await quick(40_000);
  expect(sheet()).toBeNull();
  await reset.ask();
  expect(sheet()).toMatchObject({ kind: 'ask', off: true, note: { lead: 'Mara Santos is resetting this runsheet.' } });
  server.setStepping(false);
  await until(() => sheet()?.kind === 'stopped');
  server.setStepping(true);
  await until(() => sheet() === null);
  await server.client.step(6);
  await until(() => changed.mock.calls.length === 1);
});

const facts = { activity: 'Sermon', reason: 'LIGHTING could not be written back.' };
it.each([
  [{ status: 'busy', by: 'Paolo Reyes' }, { off: true, note: { lead: 'Paolo Reyes is resetting this runsheet.' } }],
  [{ status: 'none' }, { off: true, note: { lead: 'There is no default template for this runsheet.' } }],
  [{ status: 'refused', ...facts }, { off: false, note: null, facts: { blocked: facts } }],
  [{ status: 'not-saved', error: 'x' }, { off: false, note: { lead: 'Could not reset.', rest: 'Nothing was changed. Try again.' } }],
  [{ status: 'failed', reason: 'unavailable', error: 'x' }, { off: false, note: { lead: 'Could not reset.' } }],
  [{ status: 'failed', reason: 'unauthorized', error: 'No edit access.' }, { off: false, note: { lead: 'No edit access.', rest: 'Nothing was changed.' } }],
])('a start answered with %o writes nothing and says why', async (answer, expected) => {
  const { server, reset, sheet, changed } = setup();
  server.client.start = jest.fn(async () => answer);
  const step = jest.spyOn(server.client, 'step');
  await reset.ask();
  // Read before the look that follows a busy answer finds that nothing is open.
  let after: unknown;
  const stop = reset.subscribe(() => {
    if (sheet()?.busy === false && !reset.getSnapshot().running && server.client.start.mock.calls.length > 0) after ??= sheet();
  });
  await reset.reset();
  stop();
  expect([after, sheet()]).toContainEqual(expect.objectContaining({ kind: 'ask', busy: false }));
  expect(after ?? sheet()).toMatchObject(expected);
  expect(step).not.toHaveBeenCalled();
  expect(changed).not.toHaveBeenCalled();
});

it.each([
  [{ status: 'busy', by: null }, 'Someone else is resetting this runsheet.'],
  [{ status: 'not-saved', error: 'x' }, 'Could not put it back.'],
  [{ status: 'failed', reason: 'unavailable', error: 'x' }, 'Could not put it back.'],
  [{ status: 'failed', reason: 'not-found', error: 'There is no saved runsheet for this version.' }, 'There is no saved runsheet for this version.'],
])('a put back answered with %o writes nothing and says why', async (answer, lead) => {
  const { server, reset, sheet } = setup();
  await resetNow({ reset });
  server.client.startPutBack = jest.fn(async () => answer);
  await reset.undo();
  expect(sheet()).toMatchObject({ kind: 'back', busy: false, note: { lead, rest: 'Nothing was changed. Try again.' } });
  expect(server.rows()).toHaveLength(18);
});

it('Undo while someone is editing asks first', async () => {
  const { server, reset, sheet } = setup();
  await resetNow({ reset });
  server.setEditing({ name: 'Paolo Reyes', activity: 'Sermon' });
  const start = jest.spyOn(server.client, 'startPutBack');
  await reset.undo();
  expect(sheet()).toMatchObject({ kind: 'back', busy: false, preview: { editing: { name: 'Paolo Reyes' }, changes: [] } });
  expect(start).not.toHaveBeenCalled();
  await reset.confirmBack();
  expect(server.rows()).toHaveLength(13);
});

it('a restore from version history that stops opens the stopped sheet, and one that differs is passed on', async () => {
  const { server, reset, sheet, changed } = setup();
  await resetNow({ reset });
  server.setNext('stop');
  expect(await reset.history.restore(6, await server.client.previewPutBack(6))).toEqual({ how: 'stopped' });
  expect(sheet()).toMatchObject({ kind: 'stopped', at: { kind: 'put-back', putBack: 6 } });
  expect(changed).toHaveBeenCalledTimes(2);
  server.setNext('differ');
  const end = await reset.history.restore(6, await server.client.previewPutBack(6));
  expect(end).toMatchObject({ how: 'differs' });
  expect(changed).toHaveBeenCalledTimes(3);
});
