/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { installAnimate, setMotionMode } from '@/v3/ui/__fixtures__/animateHarness';
import { FIXTURE_TODAY, fixtureRespond, volunteerAssignments } from '../fixtureData';
import { RosterScreen } from '../RosterScreen';

const XMAS = 'Christmas Eve Candlelight Service · 6:00 PM';

function renderDecline(id = 104) {
  const respond = jest.fn(fixtureRespond);
  render(
    <RosterScreen
      today={FIXTURE_TODAY}
      data={{ state: 'ready', assignments: volunteerAssignments() }}
      respond={respond}
      online
      initial={{ sheet: { kind: 'decline', id, response: 'decline', from: 'row' }, tip: false }}
    />,
  );
  return { respond, dialog: screen.getByRole('dialog', { name: 'Decline this assignment?' }) };
}

afterEach(() => setMotionMode(undefined));

describe('the decline confirmation (SPEC 14.7)', () => {
  it('asks with the role, service and date, what happens next, and Keep assignment and Decline', () => {
    const { dialog } = renderDecline();
    expect(dialog).toHaveTextContent('Audio Assistant, Wireless and Stage Patch, Christmas Eve Candlelight Service, Thu 24 Dec 6:00 PM.');
    expect(dialog).toHaveTextContent('Your team leader is told through Rock so they can find someone else.');
    expect(within(dialog).getByRole('button', { name: 'Keep assignment' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Decline' })).toBeInTheDocument();
  });

  it('a team that asks gets a list of five choices, not a drop-down', () => {
    const { dialog } = renderDecline();
    const group = within(dialog).getByRole('group', { name: /^Reason/ });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.parentElement?.textContent)).toEqual([
      'Away or travelling',
      'Sick',
      'Work',
      'Family commitment',
      'Other',
    ]);
    expect(dialog.querySelector('select')).toBeNull();
    expect(radios.every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
  });

  it('Decline without a choice is refused, the list nudges once sideways, and focus goes to the first reason', () => {
    setMotionMode('expressive');
    const harness = installAnimate();
    try {
      const { respond, dialog } = renderDecline();
      const radios = within(dialog).getAllByRole('radio');
      radios[2].focus();
      const before = harness.played.length;
      fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
      expect(respond).not.toHaveBeenCalled();
      expect(within(dialog).getByRole('alert')).toHaveTextContent('Choose a reason to decline.');
      expect(radios[0]).toHaveFocus();
      const nudges = harness.played.slice(before).filter((p) => p.el.matches('fieldset'));
      expect(nudges).toHaveLength(1);
      const sideways = nudges[0].keyframes.map((frame) => frame.translate);
      expect(sideways[0]).toBe('0px 0');
      expect(sideways.some((value) => String(value).startsWith('-'))).toBe(true);
      expect(sideways.some((value) => /^[1-9]/.test(String(value)))).toBe(true);
      expect(sideways[sideways.length - 1]).toBe('0px 0');
      // A second refusal nudges once more.
      fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
      expect(harness.played.slice(before).filter((p) => p.el.matches('fieldset'))).toHaveLength(2);
    } finally {
      harness.restore();
    }
  });

  it('does not move in reduced motion: the message and the focus carry the refusal', () => {
    setMotionMode('reduced');
    const harness = installAnimate();
    try {
      const { dialog } = renderDecline();
      fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
      expect(harness.played.filter((p) => p.el.matches('fieldset'))).toHaveLength(0);
      expect(within(dialog).getByRole('alert')).toBeInTheDocument();
      expect(within(dialog).getAllByRole('radio')[0]).toHaveFocus();
    } finally {
      harness.restore();
    }
  });

  it('choosing a reason clears the message and sends the choice', () => {
    const { respond, dialog } = renderDecline();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Work' }));
    expect(within(dialog).queryByRole('alert')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 104, response: 'decline', reasonValueId: 3 });
  });

  it('a team that does not ask shows no list and declines at once', () => {
    const { respond, dialog } = renderDecline(102);
    expect(within(dialog).queryByRole('group')).toBeNull();
    expect(within(dialog).queryByRole('radio')).toBeNull();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Decline' }));
    expect(respond).toHaveBeenCalledWith({ attendanceId: 102, response: 'decline', reasonValueId: null });
  });

  it('Keep assignment, the close button, the scrim and Escape all leave it unchanged', () => {
    for (const leave of [
      () => fireEvent.click(screen.getByRole('button', { name: 'Keep assignment' })),
      () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
      () => fireEvent.click(document.querySelector('.v3-scrim') as Element),
      () => fireEvent.keyDown(document, { key: 'Escape' }),
    ]) {
      const { respond } = renderDecline();
      leave();
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(respond).not.toHaveBeenCalled();
      expect(screen.getAllByText('Needs response').length).toBeGreaterThan(0);
      document.body.innerHTML = '';
    }
    expect(XMAS).toBeTruthy();
  });
});
