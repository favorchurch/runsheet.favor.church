/**
 * @jest-environment jsdom
 */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { FoundDialog } from '../FoundDialog';
import { LeaveDialog } from '../LeaveDialog';
import { allPicked, pickKey, ReviewList, type ReviewCard, type ReviewPicks } from '../ReviewList';

const spies = () => ({ onKeep: jest.fn(), onDiscard: jest.fn(), onSave: jest.fn() });

function Leave({ handlers, activity }: { handlers: ReturnType<typeof spies>; activity?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Back to services
      </button>
      <LeaveDialog
        open={open}
        count={6}
        activity={activity}
        {...handlers}
        onKeep={() => {
          handlers.onKeep();
          setOpen(false);
        }}
      />
    </>
  );
}

function openFrom(name: string) {
  const opener = screen.getByRole('button', { name });
  opener.focus();
  fireEvent.click(opener);
  return opener;
}

describe('LeaveDialog (issue 542, D5)', () => {
  it('opens with focus on Keep editing, and Escape keeps editing and returns focus', () => {
    const handlers = spies();
    render(<Leave handlers={handlers} />);
    const opener = openFrom('Back to services');
    expect(screen.getByRole('dialog', { name: 'Save 6 changes?' })).toHaveTextContent('They are not stored yet, and nobody else sees them.');
    expect(screen.getByRole('button', { name: 'Keep editing' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(handlers.onKeep).toHaveBeenCalledTimes(1);
    expect(handlers.onDiscard).not.toHaveBeenCalled();
    expect(handlers.onSave).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('offers Discard and Save, and names the activity from the editor', () => {
    const handlers = spies();
    render(<Leave handlers={handlers} activity="MC2" />);
    openFrom('Back to services');
    expect(screen.getByRole('dialog', { name: 'Save changes to MC2?' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(handlers.onDiscard).toHaveBeenCalledTimes(1);
    expect(handlers.onSave).toHaveBeenCalledTimes(1);
  });

  it('keeps editing from X and from the scrim too', () => {
    const handlers = spies();
    const view = render(<LeaveDialog open count={6} {...handlers} />);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.click(view.container.querySelector('.v3-scrim')!);
    expect(handlers.onKeep).toHaveBeenCalledTimes(2);
    expect(handlers.onDiscard).not.toHaveBeenCalled();
    expect(handlers.onSave).not.toHaveBeenCalled();
  });

  it('cannot be closed or pressed again while the save is on its way', () => {
    const handlers = spies();
    render(<LeaveDialog open saving count={6} {...handlers} />);
    // Opened like this, focus is still inside.
    expect(screen.getByRole('button', { name: 'Saving' })).toHaveFocus();
    fireEvent.keyDown(document, { key: 'Escape' });
    for (const name of ['Keep editing', 'Discard', 'Saving', 'Close']) fireEvent.click(screen.getByRole('button', { name }));
    expect(handlers.onKeep).not.toHaveBeenCalled();
    expect(handlers.onDiscard).not.toHaveBeenCalled();
    expect(handlers.onSave).not.toHaveBeenCalled();
  });
});

describe('FoundDialog (issue 542, D5)', () => {
  it('offers the kept draft, and closing it keeps the draft', () => {
    const onDiscard = jest.fn();
    const onContinue = jest.fn();
    const view = render(<FoundDialog open count={6} savedAt={new Date().toISOString()} onDiscard={onDiscard} onContinue={onContinue} />);
    // A stray tap beside it answers nothing.
    fireEvent.click(view.container.querySelector('.v3-scrim')!);
    expect(onContinue).not.toHaveBeenCalled();
    expect(onDiscard).not.toHaveBeenCalled();
    const dialog = screen.getByRole('dialog', { name: 'Pick up your unsaved changes?' });
    expect(screen.getByRole('button', { name: 'Continue' })).toHaveFocus();
    expect(dialog).toHaveTextContent('6 changes to this runsheet from');
    expect(dialog).toHaveTextContent('They are kept on this device only. Nobody else sees them until you save.');
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onContinue).toHaveBeenCalledTimes(1);
    expect(onDiscard).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(onDiscard).toHaveBeenCalledTimes(1);
  });
});

const BY = { name: 'Paolo Reyes' };

const CARDS: ReviewCard[] = [
  { id: 'cell', kind: 'field', itemId: 1, title: 'MC1', field: 'DURATION', fieldLabel: 'Duration', mine: '4', theirs: '6', by: BY },
  {
    id: 'gone',
    kind: 'deleted',
    itemId: 2,
    title: 'Slow Songs',
    by: BY,
    changes: [{ field: 'TITLE', label: 'Title', value: 'Slow set' }],
    durationMinutes: 20,
    restore: { title: 'Slow Songs', durationMinutes: 20, songItemId: null, attributeValues: {}, position: 7, afterIds: [] },
  },
  { id: 'mine-gone', kind: 'deletedHere', itemId: 3, title: 'Just A Minute', by: BY, changes: [{ field: 'DURATION', label: 'Duration', value: '2' }] },
  { id: 'moved', kind: 'moved', itemId: 4, title: 'Doors Open', by: BY, afterIds: [], mineOrder: ['Doors Open', 'MC1'], theirsOrder: ['MC1', 'Doors Open'] },
];

function Review({ cards, onSave, onPick }: { cards: ReviewCard[]; onSave: () => void; onPick?: (key: string, choice: string) => void }) {
  const [picks, setPicks] = useState<ReviewPicks>({});
  return (
    <ReviewList
      open
      cards={cards}
      picks={picks}
      count={6}
      onPick={(key, choice) => {
        onPick?.(key, choice);
        setPicks((now) => ({ ...now, [key]: choice }));
      }}
      onBack={() => undefined}
      onSave={onSave}
    />
  );
}

const group = (name: RegExp) => screen.getByRole('radiogroup', { name });
const choices = (name: RegExp) => Array.from(group(name).querySelectorAll('[role="radio"]'));

describe('ReviewList (issue 542, D6)', () => {
  it('shows one cell with both values and nothing picked', () => {
    render(<Review cards={CARDS.slice(0, 1)} onSave={jest.fn()} />);
    expect(screen.getByRole('dialog', { name: '1 change to review' })).toHaveTextContent(
      'Paolo Reyes saved a cell that you also changed. Choose which one stays.',
    );
    expect(choices(/^MC1 · Duration$/).map((c) => c.textContent)).toEqual(['Yours, not saved4 min', 'Paolo Reyes, saved6 min']);
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument();
  });

  it('has a card for each way two people can meet', () => {
    render(<Review cards={CARDS} onSave={jest.fn()} />);
    expect(screen.getByRole('dialog', { name: '4 changes to review' })).toBeInTheDocument();
    expect(screen.getAllByRole('radiogroup')).toHaveLength(4);
    expect(group(/^Slow Songs$/)).toHaveTextContent('Paolo Reyes deleted this activity. You changed Title on it.');
    expect(group(/^Slow Songs$/)).toHaveTextContent('Accept the deletion');
    expect(group(/^Just A Minute$/)).toHaveTextContent('You deleted this activity. Paolo Reyes changed Duration on it.');
    expect(choices(/^Just A Minute$/).map((c) => c.querySelector('.v3-cf-who')?.textContent)).toEqual(['Keep deleted', 'Keep theirs']);
    expect(group(/^Doors Open$/)).toHaveTextContent('You and Paolo Reyes both moved Doors Open.');
  });

  it('keeps Save off until every card has a pick', () => {
    const onSave = jest.fn();
    render(<Review cards={CARDS} onSave={onSave} />);
    const save = screen.getByRole('button', { name: 'Save 6 changes' });
    const names = [/^MC1/, /^Slow Songs$/, /^Just A Minute$/, /^Doors Open$/];
    for (const name of names) {
      expect(save).toBeDisabled();
      fireEvent.click(save);
      fireEvent.click(choices(name)[1]);
    }
    expect(onSave).not.toHaveBeenCalled();
    expect(save).toBeEnabled();
    fireEvent.click(save);
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it('records the choice that was pressed, and shows it', () => {
    const onPick = jest.fn();
    render(<Review cards={CARDS} onSave={jest.fn()} onPick={onPick} />);
    const [mine, theirs] = choices(/^MC1/);
    fireEvent.click(mine);
    expect(mine).toHaveAttribute('aria-checked', 'true');
    expect(theirs).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(theirs);
    expect(mine).toHaveAttribute('aria-checked', 'false');
    expect(theirs).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(choices(/^Slow Songs$/)[0]);
    expect(onPick.mock.calls).toEqual([
      [pickKey(CARDS[0]), 'mine'],
      [pickKey(CARDS[0]), 'theirs'],
      [pickKey(CARDS[1]), 'mine'],
    ]);
  });

  it('asks again when the other value on a picked card changes', () => {
    const card = CARDS[0] as Extract<ReviewCard, { kind: 'field' }>;
    const newer: ReviewCard = { ...card, theirs: '8' };
    const picks: ReviewPicks = { [pickKey(card)]: 'mine' };
    const props = { open: true, picks, count: 1, onPick: jest.fn(), onBack: jest.fn(), onSave: jest.fn() };
    const view = render(<ReviewList {...props} cards={[card]} />);
    expect(screen.getByRole('button', { name: 'Save 1 change' })).toBeEnabled();
    view.rerender(<ReviewList {...props} cards={[newer]} />);
    expect(screen.getByRole('button', { name: 'Save 1 change' })).toBeDisabled();
    expect(screen.queryByRole('radio', { checked: true })).not.toBeInTheDocument();
  });

  it('goes back when the last card goes while it is open, once', () => {
    const onBack = jest.fn();
    const props = { picks: {}, count: 1, onPick: jest.fn(), onBack, onSave: jest.fn() };
    const view = render(<ReviewList {...props} open cards={CARDS.slice(0, 1)} />);
    expect(onBack).not.toHaveBeenCalled();
    view.rerender(<ReviewList {...props} open cards={[]} />);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    view.rerender(<ReviewList {...props} open cards={[]} />);
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('says Done when nothing is left to send', () => {
    const props = { open: true, picks: { [pickKey(CARDS[0])]: 'theirs' as const }, onPick: jest.fn(), onBack: jest.fn(), onSave: jest.fn() };
    render(<ReviewList {...props} cards={CARDS.slice(0, 1)} count={0} />);
    expect(screen.getByRole('button', { name: 'Done' })).toBeEnabled();
  });

  it('writes who and when, what each side holds, and says so when nobody is named', () => {
    // 9:44 in the device's clock.
    const at = new Date(2026, 11, 26, 9, 44).toISOString();
    const cards = CARDS.map((card) => ({ ...card, by: card.kind === 'field' ? { name: 'Paolo Reyes', at } : undefined }) as ReviewCard);
    render(<Review cards={[...cards, { ...cards[0], id: 'nobody', title: 'MC2', by: undefined } as ReviewCard]} onSave={jest.fn()} />);
    const said = (name: RegExp) => choices(name).map((c) => c.textContent);
    expect(said(/^MC1/)[1]).toBe('Paolo Reyes, saved 9:44AM6 min');
    expect(said(/^MC2/)[1]).toBe('Saved version6 min');
    expect(said(/^Slow Songs$/)).toEqual([
      'Keep the activity with your changeTitle: Slow set',
      'Accept the deletionYour change to Title is dropped. Later activities move 20 min earlier.',
    ]);
    expect(said(/^Just A Minute$/)).toEqual(['Keep deletedTheir change goes with the activity.', 'Keep theirsDuration: 2 min']);
    expect(said(/^Doors Open$/)).toEqual(['Your orderDoors Open, MC1', 'Current orderMC1, Doors Open']);
    expect(group(/^Slow Songs$/)).toHaveTextContent('Someone else deleted this activity.');
    expect(group(/^Doors Open$/)).toHaveTextContent('You and someone else both moved Doors Open.');
  });

  it('counts a pick only for the card it answered', () => {
    const [cell, gone] = CARDS;
    expect(allPicked([cell, gone], { [pickKey(cell)]: 'mine', [pickKey(CARDS[2])]: 'theirs' })).toBe(false);
    expect(allPicked([cell, gone], { [pickKey(cell)]: 'mine', [pickKey(gone)]: 'theirs' })).toBe(true);
    expect(allPicked([], {})).toBe(false);
  });
});
