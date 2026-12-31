/**
 * @jest-environment jsdom
 */
import { sourcePlan } from '@/v3/actions/fixtures/data';
import { createResetController, type ResetController } from '../controller';
import { fakeResetServer, type FakeResetOptions } from '../fixtures/fakeServer';
import { templateRows } from '../fixtures/rows';

const BASE = sourcePlan(true).activities;
const quick = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms / 400));
const opened: ResetController[] = [];

function setup(options: Partial<FakeResetOptions> = {}) {
  const server = fakeResetServer({ rows: BASE, template: { name: 'Sunday Service', rows: templateRows(BASE[0]) }, ...options });
  const visit = () => {
    const reset = createResetController({ channelId: 2291, client: server.client, wait: quick });
    const changed = jest.fn();
    reset.setOnChanged(changed);
    opened.push(reset);
    return { reset, changed, sheet: () => reset.getSnapshot().sheet, toast: () => reset.getSnapshot().toast };
  };
  return { server, visit, ...visit() };
}
const until = async (check: () => unknown) => {
  for (let left = 400; !check(); left -= 1) {
    if (left === 0) throw new Error('It did not come.');
    await quick(2000);
  }
};
const titles = (rows: ReadonlyArray<{ titleText: string }>) => rows.map((row) => row.titleText);

afterEach(() => opened.splice(0).forEach((reset) => reset.rest()));

it('resets, says so with Undo, and Undo puts every activity back without asking', async () => {
  const { server, reset, changed, sheet, toast } = setup();
  await reset.ask();
  expect(sheet()).toMatchObject({ kind: 'ask', facts: { activityCount: 13, template: { activityCount: 18 } }, note: null });
  await reset.reset();
  expect(server.rows()).toHaveLength(18);
  expect(sheet()).toBeNull();
  expect(toast()).toEqual({ message: 'Reset to Sunday Service.', undo: 6 });
  expect(changed).toHaveBeenCalledTimes(1);
  await reset.undo();
  expect(titles(server.rows())).toEqual(titles(BASE));
  expect(toast()).toEqual({ message: 'Your runsheet is back as it was.' });
  expect(changed).toHaveBeenCalledTimes(2);
});

it('Undo after another change shows it first, and Cancel leaves it', async () => {
  const { server, reset, sheet } = setup();
  await reset.ask();
  await reset.reset();
  server.rename(server.rows()[2].id, 'All Teams Prep and prayer');
  await reset.undo();
  expect(sheet()).toMatchObject({ kind: 'back', busy: false, preview: { changes: [{ kind: 'changed', activity: 'All Teams Prep and prayer' }] } });
  expect(server.rows()).toHaveLength(18);
  reset.close();
  expect(sheet()).toBeNull();
  expect(server.rows()).toHaveLength(18);
});

it('a change made while the list was on screen is shown before anything is put back', async () => {
  const { server, reset, sheet } = setup();
  await reset.ask();
  await reset.reset();
  server.rename(server.rows()[2].id, 'One');
  await reset.undo();
  server.rename(server.rows()[3].id, 'Two');
  await reset.confirmBack();
  expect(sheet()).toMatchObject({ kind: 'back', busy: false, note: { lead: 'The runsheet changed again.' }, preview: { changes: [{ activity: 'One' }, { activity: 'Two' }] } });
  expect(server.rows()).toHaveLength(18);
  await reset.confirmBack();
  expect(server.rows()).toHaveLength(13);
});

it('asks again when the runsheet changed between the sheet and the press', async () => {
  const { server, reset, sheet } = setup();
  await reset.ask();
  server.rename(BASE[0].id, 'Huddle');
  await reset.reset();
  expect(sheet()).toMatchObject({ kind: 'ask', busy: false, note: { lead: 'The runsheet or the template changed.' } });
  expect(server.rows()).toHaveLength(13);
  await reset.reset();
  expect(server.rows()).toHaveLength(18);
});

it('waits for someone who is editing, and may go on once they are done', async () => {
  const { server, reset, sheet } = setup({ editing: { name: 'Paolo Reyes', activity: 'Sermon' } });
  await reset.ask();
  await reset.reset();
  expect(server.rows()).toHaveLength(13);
  expect(server.entries()).toEqual([]);
  server.setEditing(null);
  await until(() => {
    const now = sheet();
    return now?.kind === 'ask' && now.facts?.editing === null;
  });
  await reset.reset();
  expect(server.rows()).toHaveLength(18);
});

it('someone who starts editing after the sheet opened stops the start', async () => {
  const { server, reset, sheet } = setup();
  await reset.ask();
  server.setEditing({ name: 'Paolo Reyes', activity: 'Sermon' });
  const over = reset.reset();
  await until(() => {
    const now = sheet();
    return now?.kind === 'ask' && now.facts?.editing;
  });
  server.setEditing(null);
  await over;
  expect(server.rows()).toHaveLength(13);
});

it('a stop with nothing written says so, and the next try is a new reset', async () => {
  const { server, reset, changed, sheet } = setup({ next: 'refuse' });
  await reset.ask();
  await reset.reset();
  expect(sheet()).toMatchObject({ kind: 'ask', busy: false, note: { lead: 'Could not reset.', rest: 'Nothing was changed. Try again.' } });
  expect(changed).not.toHaveBeenCalled();
  await reset.reset();
  expect(server.rows()).toHaveLength(18);
});

it('sends a start without an answer again under the same key', async () => {
  const { server, reset } = setup();
  const start = jest.spyOn(server.client, 'start').mockRejectedValueOnce(new Error('gone'));
  await reset.ask();
  await reset.reset();
  expect(start.mock.calls[1][0].requestKey).toBe(start.mock.calls[0][0].requestKey);
  expect(start.mock.calls[0][0].requestKey).toMatch(/^[A-Za-z0-9-]{8,64}$/);
  expect(server.rows()).toHaveLength(18);
});

describe('stopped part way', () => {
  it('Try again finishes it, and Undo still brings the runsheet back', async () => {
    const { server, reset, changed, sheet } = setup({ next: 'stop' });
    await reset.ask();
    await reset.reset();
    expect(sheet()).toMatchObject({ kind: 'stopped', at: { kind: 'reset', count: 13 } });
    expect(changed).toHaveBeenCalledTimes(1);
    await reset.tryAgain();
    expect(server.rows()).toHaveLength(18);
    await reset.undo();
    expect(titles(server.rows())).toEqual(titles(BASE));
  });

  it('is found by another visit, which can put it back', async () => {
    const { server, visit, reset } = setup({ next: 'stop' });
    await reset.ask();
    await reset.reset();
    reset.rest();
    expect(server.rows()).toHaveLength(22);
    const other = visit();
    void other.reset.begin();
    await until(() => other.sheet()?.kind === 'stopped');
    await until(() => {
      const now = other.sheet();
      return now?.kind === 'stopped' && now.at.count === 13;
    });
    await other.reset.putItBack();
    expect(titles(server.rows())).toEqual(titles(BASE));
    expect(other.toast()?.message).toBe('Your runsheet is back as it was.');
  });

  it('waits while changes are unsaved, and shows once they are not', async () => {
    const { visit, reset } = setup({ next: 'stop' });
    await reset.ask();
    await reset.reset();
    reset.rest();
    const other = visit();
    other.reset.setQuiet(true);
    await other.reset.begin();
    expect(other.sheet()).toBeNull();
    other.reset.setQuiet(false);
    await until(() => other.sheet()?.kind === 'stopped');
  });

  it('closed, it stays away until the menu is used, and then comes at once', async () => {
    const { reset, sheet } = setup({ next: 'stop' });
    await reset.ask();
    await reset.reset();
    reset.close();
    await reset.look();
    expect(sheet()).toBeNull();
    await reset.ask();
    expect(sheet()?.kind).toBe('stopped');
  });

  it('goes away when someone else finished it, and the plan is read again', async () => {
    const { server, visit, reset } = setup({ next: 'stop' });
    await reset.ask();
    await reset.reset();
    reset.rest();
    const other = visit();
    void other.reset.begin();
    await until(() => other.sheet()?.kind === 'stopped');
    await server.client.step(6);
    await until(() => other.sheet() === null);
    expect(other.changed).toHaveBeenCalledTimes(1);
  });

  it('a put back that stops can be tried again', async () => {
    const { server, reset, sheet } = setup();
    await reset.ask();
    await reset.reset();
    server.setNext('stop');
    await reset.undo();
    expect(sheet()).toMatchObject({ kind: 'stopped', at: { kind: 'put-back', putBack: 6 } });
    await reset.tryAgain();
    expect(titles(server.rows())).toEqual(titles(BASE));
  });
});

it('a put back that ends otherwise says which activities, never that all is well', async () => {
  const { server, reset, sheet, toast } = setup();
  await reset.ask();
  await reset.reset();
  jest.spyOn(server.client, 'step').mockResolvedValue({ status: 'differs', activities: ['Sermon'] });
  await reset.undo();
  expect(sheet()).toEqual({ kind: 'differs', activities: ['Sermon'] });
  expect(toast()).toBeNull();
});

it('cannot be closed while it runs, and holds the page’s saves until it is over', async () => {
  const { reset, sheet } = setup();
  const release = jest.fn();
  let let_in: (hold: () => void) => void = () => undefined;
  reset.setPage(() => new Promise((resolve) => (let_in = resolve)));
  await reset.ask();
  const over = reset.reset();
  expect(reset.getSnapshot().running).toBe(true);
  reset.close();
  expect(sheet()).toMatchObject({ kind: 'ask', busy: true });
  let_in(release);
  await over;
  expect(release).toHaveBeenCalledTimes(1);
  expect(reset.getSnapshot().running).toBe(false);
});

it('does not start when the page’s saves do not end', async () => {
  const { server, reset, sheet } = setup();
  reset.setPage(async () => null);
  await reset.ask();
  await reset.reset();
  expect(server.entries()).toEqual([]);
  expect(sheet()).toMatchObject({ busy: false, note: { lead: 'Could not reset.' } });
});

it('is offered only with a default template, and when that could not be read', async () => {
  const none = setup({ template: null });
  await none.reset.begin();
  expect(none.reset.getSnapshot().offered).toBe(false);
  const some = setup();
  await some.reset.begin();
  expect(some.reset.getSnapshot().offered).toBe(true);
  const unread = setup();
  jest.spyOn(unread.server.client, 'read').mockRejectedValue(new Error('gone'));
  await unread.reset.begin();
  expect(unread.reset.getSnapshot().offered).toBe(true);
});
