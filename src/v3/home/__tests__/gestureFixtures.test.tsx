/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { act, render, screen, within } from '@testing-library/react';
import { fixtureRegistry } from '@/v3/fixtures/registry';
import { measureRows, ROW_WIDTH } from '@/v3/roster/__fixtures__/swipeHarness';
import { resetReadAccessForTests } from '@/v3/shell/readAccess';
import { setMotionMode } from '@/v3/ui/__fixtures__/animateHarness';
import * as fixtures from '../gestureFixtures';
import { homeRosterFixtures } from '../fixtureIndex';

jest.mock('@/v3/roster/roster.css', () => ({}));
jest.mock('@/v3/shell/shell.css', () => ({}));
jest.mock('../home.css', () => ({}));
jest.mock('next/navigation', () => ({ usePathname: () => '/roster', useRouter: () => ({ refresh: jest.fn() }) }));

const GESTURE_IDS = [
  'MG-19',
  'MG-20',
  'MG-21',
  'MG-22',
  'MG-23',
  'MG-24',
  'MG-25',
  'MG-26',
  'MG-27',
  'MG-28',
  'MG-29',
  'MG-30',
  'MG-31',
  'MG-44',
  'MG-D5',
  'MG-T4',
  'MG-T5',
];

let restoreWidth: () => void;
beforeEach(() => {
  restoreWidth = measureRows(ROW_WIDTH);
  window.scrollTo = jest.fn();
  window.localStorage.clear();
  resetReadAccessForTests();
});
afterEach(() => {
  restoreWidth();
  setMotionMode(undefined);
});

const row = (title: string) =>
  screen.getAllByRole('listitem').filter((li) => within(li).queryByText(title, { selector: '.v3-row-t' }))[0] as HTMLElement;
const travel = (li: HTMLElement) => (li.querySelector('.v3-asg-slide') as HTMLElement).style.translate;

async function show(Fixture: () => React.ReactElement) {
  render(<Fixture />);
  await act(async () => undefined);
}

describe('assignment gesture fixtures (MG-19 to MG-31, MG-44, MG-D5, MG-T4, MG-T5)', () => {
  it('serves every render id from the registry, each owned once', () => {
    for (const id of GESTURE_IDS) expect(fixtureRegistry[id]).toBe(homeRosterFixtures[id]);
    expect(GESTURE_IDS.filter((id) => !(id in homeRosterFixtures))).toEqual([]);
  });

  it('MG-19: the tip line is showing, with Got it', async () => {
    await show(fixtures.GestureTipAssignments);
    expect(screen.getByRole('note')).toHaveTextContent('Swipe right to accept. Swipe left to decline.');
    expect(screen.getByRole('button', { name: 'Got it' })).toBeInTheDocument();
  });

  it('MG-20: Accept is revealed at 104 px', async () => {
    await show(fixtures.AssignmentPartial);
    const li = row('Favor Youth Night · 7PM');
    expect(travel(li)).toBe('104px 0');
    expect(li.querySelector('.v3-asg-trk-l')).toHaveTextContent('Accept');
    expect(li.querySelector('.v3-asg-sw')).not.toHaveAttribute('data-armed');
  });

  it('MG-21: armed, the track reads Release to accept', async () => {
    await show(fixtures.AssignmentArmed);
    const li = row('Favor Youth Night · 7PM');
    expect(li.querySelector('.v3-asg-sw')).toHaveAttribute('data-armed', 'accept');
    expect(li.querySelector('.v3-asg-trk-l')).toHaveTextContent('Release to accept');
  });

  it('MG-T4: the tablet row is armed too', async () => {
    await show(fixtures.AssignmentArmedTablet);
    expect(row('Sunday Service · 11AM').querySelector('.v3-asg-sw')).toHaveAttribute('data-armed', 'accept');
  });

  it('MG-22 and MG-23: sending to Rock, at rest, with no tracks and no wash', async () => {
    await show(fixtures.AssignmentSending);
    const li = row('Favor Youth Night · 7PM');
    expect(within(li).getByText('Sending to Rock', { selector: '.v3-sending-long' })).toBeInTheDocument();
    expect(li.querySelector('.v3-asg-trk')).toBeNull();
    expect(travel(li)).toBe('');
  });

  it('MG-24: confirmed, with the toast', async () => {
    await show(fixtures.AssignmentConfirmed);
    expect(within(row('Favor Youth Night · 7PM')).getByText('Confirmed')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Accepted. Rock confirmed your response.');
  });

  it('MG-25: Response not sent, Needs response stays and the buttons remain', async () => {
    await show(fixtures.AssignmentFailed);
    const li = row('Favor Youth Night · 7PM');
    expect(within(li).getByText('Response not saved')).toBeInTheDocument();
    expect(within(li).getByText('Needs response')).toBeInTheDocument();
    expect(within(li).getByRole('button', { name: 'Accept' })).toBeEnabled();
    expect(within(li).getByRole('button', { name: 'Decline' })).toBeEnabled();
  });

  it('MG-26: Decline is revealed at 104 px on the left', async () => {
    await show(fixtures.AssignmentDeclineRevealed);
    const li = row('Christmas Eve Candlelight Service · 6PM');
    expect(travel(li)).toBe('-104px 0');
    expect(li.querySelector('.v3-asg-sw')).toHaveAttribute('data-dir', 'decline');
  });

  it('MG-27, MG-28, MG-29: the confirmation with reasons, with the refusal, and without reasons', async () => {
    await show(fixtures.DeclineWithReason);
    expect(within(screen.getByRole('dialog')).getAllByRole('radio')).toHaveLength(5);
    expect(screen.queryByRole('alert')).toBeNull();
    document.body.innerHTML = '';
    await show(fixtures.DeclineReasonRequired);
    expect(screen.getByRole('alert')).not.toBeEmptyDOMElement();
    document.body.innerHTML = '';
    await show(fixtures.DeclineNoReason);
    expect(within(screen.getByRole('dialog')).queryByRole('radio')).toBeNull();
  });

  it('MG-30: offline, the row is drawn over a grey Offline track and the buttons are disabled', async () => {
    await show(fixtures.AssignmentOfflineSwipe);
    const li = row('Favor Youth Night · 7PM');
    expect(li.querySelector('.v3-asg-trk-l')).toHaveTextContent('Offline');
    // The same 28 px cap a finger meets, not a pull the gesture can never reach.
    expect(parseFloat(travel(li))).toBe(28);
    expect(within(li).getByRole('button', { name: 'Accept' })).toBeDisabled();
  });

  it('MG-31: on Home a Needs your response row is swiped open', async () => {
    await show(fixtures.HomeSwipe);
    expect(travel(row('Sunday Service · 11AM'))).toBe('104px 0');
  });

  it('MG-44: reduced motion shows the tip line and marks the page reduced', async () => {
    await show(fixtures.ReducedMotionTip);
    expect(screen.getByRole('note')).toBeInTheDocument();
    expect(document.documentElement.dataset.motion).toBe('reduced');
  });

  it('a still never plays the real hint: nothing moves later', async () => {
    jest.useFakeTimers();
    try {
      await show(fixtures.AssignmentPartial);
      act(() => {
        jest.advanceTimersByTime(3000);
      });
      expect(travel(row('Favor Youth Night · 7PM'))).toBe('104px 0');
      expect(window.localStorage.getItem('rs-motion-hints')).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });
});
