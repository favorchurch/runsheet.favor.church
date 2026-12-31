import type { StepResetResult } from '@/lib/v3/reset/types';
import { runSteps } from '../run';

const ROCK = { status: 'stopped', reason: 'rock', changed: true, error: 'Rock stopped answering.' } as const;
const BUSY = { status: 'stopped', reason: 'busy', changed: true, error: 'Someone else is resetting this runsheet.' } as const;

/** Plays the answers in turn, the last one again and again; an Error is a call without an answer. */
function play(answers: Array<StepResetResult | Error>) {
  let sent = 0;
  const step = jest.fn(async (_revision: number): Promise<StepResetResult> => {
    sent += 1;
    const answer = answers[Math.min(sent, answers.length) - 1];
    if (answer instanceof Error) throw answer;
    return answer;
  });
  return { step, run: (resumed = false) => runSteps({ step }, 7, resumed, async () => undefined) };
}

it('steps until the answer is no longer working', async () => {
  const { step, run } = play([{ status: 'working', done: 1, total: 3 }, { status: 'working', done: 2, total: 3 }, { status: 'done' }]);
  expect(await run()).toEqual({ how: 'done' });
  expect(step.mock.calls).toEqual([[7], [7], [7]]);
});

it('sends a step again when it got no answer, and waits for one still running', async () => {
  const { step, run } = play([new Error('gone'), BUSY, BUSY, { status: 'done' }]);
  expect(await run()).toEqual({ how: 'done' });
  expect(step).toHaveBeenCalledTimes(4);
});

it('never says nothing changed after a call without an answer', async () => {
  expect(await play([new Error('gone')]).run()).toEqual({ how: 'stopped' });
  expect(await play([new Error('gone'), { status: 'failed', reason: 'unauthorized', error: 'No edit access.' }]).run()).toEqual({ how: 'stopped', error: 'No edit access.' });
});

it('tells a stop with nothing written from one part way', async () => {
  expect(await play([{ ...ROCK, changed: false }]).run()).toEqual({ how: 'unchanged' });
  expect(await play([ROCK]).run()).toEqual({ how: 'stopped' });
  expect(await play([{ status: 'stopped', reason: 'edited', activity: 'Sermon', changed: true, error: '"Sermon" was changed.' }]).run()).toEqual({ how: 'stopped', error: '"Sermon" was changed.' });
  expect(await play([{ status: 'stopped', reason: 'replaced', changed: true, error: 'x' }]).run()).toEqual({ how: 'stopped', replaced: true });
});

it('a refusal is nothing changed at first, and part way once something was written', async () => {
  const refused = { status: 'failed', reason: 'unauthorized', error: 'No edit access.' } as const;
  expect(await play([refused]).run()).toEqual({ how: 'unchanged', error: 'No edit access.' });
  expect(await play([refused]).run(true)).toEqual({ how: 'stopped', error: 'No edit access.' });
  expect(await play([{ status: 'working', done: 1, total: 2 }, refused]).run()).toEqual({ how: 'stopped', error: 'No edit access.' });
});

it('names the activities that differ', async () => {
  expect(await play([{ status: 'differs', activities: ['Sermon'] }]).run()).toEqual({ how: 'differs', activities: ['Sermon'] });
});

it('gives up on steps that get no further, and on someone else who never ends', async () => {
  const stalled = play([{ status: 'working', done: 1, total: 3 }]);
  expect(await stalled.run()).toEqual({ how: 'stopped' });
  expect(stalled.step.mock.calls.length).toBeLessThan(20);
  expect(await play([BUSY]).run()).toEqual({ how: 'stopped', error: BUSY.error });
});
