import { formatMinutesToTimeWithSeconds, parseTimeToMinutes } from '@/lib/runsheetTime';
import type { ChangePrepStartResult, PrepStartState, StoredPrepStart } from '@/server-actions/v3/prep/types';
import type { PrepClient } from '../types';

export interface FixturePrep {
  /** The runsheet's start with nothing stored, on its own clock. */
  start: number;
  event: number | null;
  /** How the next save is answered. `unsure`: Rock takes it and no answer comes. */
  answer?: 'ok' | 'fail' | 'clash' | 'unsure';
  delayMs?: number;
}

const PAOLO = { personId: 102, displayName: 'Paolo Reyes', changedAt: '2026-12-13T01:40:00.000Z' };

/** The prep start of a made-up runsheet, held in memory and answered as the server actions answer. */
export function fixturePrepClient({ start, event, answer = 'ok', delayMs = 0 }: FixturePrep) {
  let held: StoredPrepStart = null;
  let next = answer;
  const wait = () => new Promise<void>((resolve) => setTimeout(resolve, delayMs));
  const stateOf = (stored: StoredPrepStart): PrepStartState => ({ stored, startMinutes: stored ? parseTimeToMinutes(stored) : start });

  const change = async (baseValue: StoredPrepStart, value: StoredPrepStart): Promise<ChangePrepStartResult> => {
    await wait();
    const how = next;
    next = 'ok';
    if (how === 'fail') return { status: 'failed', reason: 'rock-error', error: 'Could not save the prep start.' };
    if (how === 'clash') held = '7:45:00 AM';
    const before = held;
    if (before === value) return { status: 'saved', ...stateOf(before), previous: baseValue, history: { recorded: false, reason: 'unchanged' } };
    if (before !== baseValue) return { status: 'conflict', mine: stateOf(value), theirs: stateOf(before), by: PAOLO };
    held = value;
    if (how === 'unsure') throw new Error('No answer');
    return { status: 'saved', ...stateOf(value), previous: before, history: { recorded: true } };
  };

  const client: PrepClient = {
    read: async () => ({ status: 'ready', ...stateOf(held), eventMinutes: event, global: false }),
    save: ({ start: typed, baseValue }) => {
      const [hours, minutes] = typed.split(':').map(Number);
      return change(baseValue, formatMinutesToTimeWithSeconds(hours * 60 + minutes));
    },
    undo: ({ baseValue, restore }) => change(baseValue, restore),
  };
  return {
    ...client,
    /** What the made-up Rock holds now. */
    held: () => held,
    /** Someone else stores a start. */
    someoneElse: (stored: StoredPrepStart) => {
      held = stored;
    },
    /** How the next change is answered. */
    answerNext: (how: NonNullable<FixturePrep['answer']>) => {
      next = how;
    },
  };
}
