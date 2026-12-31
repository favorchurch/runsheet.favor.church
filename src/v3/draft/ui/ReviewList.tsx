'use client';

import { useEffect, useId, useRef } from 'react';
import { formatShift } from '@/lib/v3/plan/duration';
import { displayValue } from '@/v3/offline/draft';
import { formatClockTime } from '@/v3/offline/time';
import type { ConflictBy, ConflictCard, ConflictChoice as Choice } from '@/v3/offline/types';
import { Button, ConflictChoice, cx, Dialog } from '@/v3/ui';
import { changes } from './words';

/** This person deleted a row that someone else has since changed and saved. */
export interface DeletedHereCard {
  id: string;
  kind: 'deletedHere';
  itemId: number;
  title: string;
  by?: ConflictBy;
  /** What they changed, as label and stored value. */
  changes: Array<{ field: string; label: string; value: string }>;
}

export type ReviewCard = ConflictCard | DeletedHereCard;

/** Picks by pickKey(card), not by card.id. */
export type ReviewPicks = Readonly<Record<string, Choice>>;

/**
 * A pick answers what the card showed. A card keeps its id when the other person saves again, so the key
 * takes in everything on it: a newer value asks for a new pick.
 */
export function pickKey(card: ReviewCard): string {
  return JSON.stringify(card);
}

export function pickOf(card: ReviewCard, picks: ReviewPicks): Choice | undefined {
  const key = pickKey(card);
  return Object.hasOwn(picks, key) ? picks[key] : undefined;
}

/** Save stays off until this is true: nothing of anyone's is overwritten without a pick. */
export function allPicked(cards: readonly ReviewCard[], picks: ReviewPicks): boolean {
  return cards.length > 0 && cards.every((card) => pickOf(card, picks) !== undefined);
}

const WORDS = new Intl.ListFormat('en-GB', { type: 'conjunction' });

function timeOf(by: ConflictBy | undefined): string {
  return by?.at ? formatClockTime(by.at).replace(/\s/g, '') : '';
}

function nameOf(by: ConflictBy | undefined): string {
  return by?.name ?? 'Someone else';
}

function listed(rows: ReadonlyArray<{ field: string; label: string; value: string }>): string {
  return rows.map((c) => `${c.label}: ${displayValue(c.field, c.value)}`).join('. ');
}

interface Content {
  field?: string;
  why?: string;
  /** Yours, then theirs. */
  options: [{ who: string; value: string }, { who: string; value: string }];
}

function content(card: ReviewCard): Content {
  const name = nameOf(card.by);
  const time = timeOf(card.by);
  const at = time ? ` at ${time}` : '';
  switch (card.kind) {
    case 'field':
      return {
        field: card.fieldLabel,
        options: [
          { who: 'Yours, not saved', value: displayValue(card.field, card.mine) },
          {
            who: card.by ? `${card.by.name}, saved${time ? ` ${time}` : ''}` : 'Saved version',
            value: displayValue(card.field, card.theirs),
          },
        ],
      };
    case 'deleted': {
      const labels = WORDS.format(card.changes.map((c) => c.label));
      const shift = card.durationMinutes > 0 ? ` Later activities move ${formatShift(card.durationMinutes)} earlier.` : '';
      return {
        why: `${name} deleted this activity${at}. You changed ${labels} on it.`,
        options: [
          { who: 'Keep the activity with your change', value: listed(card.changes) },
          { who: 'Accept the deletion', value: `Your change to ${labels} is dropped.${shift}` },
        ],
      };
    }
    case 'deletedHere': {
      const labels = WORDS.format(card.changes.map((c) => c.label));
      return {
        why: `You deleted this activity. ${name} changed ${labels} on it${at}.`,
        options: [
          { who: 'Keep deleted', value: 'Their change goes with the activity.' },
          { who: 'Keep theirs', value: listed(card.changes) },
        ],
      };
    }
    case 'moved':
      return {
        why: `You and ${card.by?.name ?? 'someone else'} both moved ${card.title}.`,
        options: [
          { who: 'Your order', value: card.mineOrder.join(', ') },
          { who: card.by ? `${card.by.name}${time ? `, ${time}` : ''}` : 'Current order', value: card.theirsOrder.join(', ') },
        ],
      };
  }
}

const CHOICES: readonly Choice[] = ['mine', 'theirs'];

function Card({ card, pick, onPick }: { card: ReviewCard; pick: Choice | undefined; onPick: (choice: Choice) => void }) {
  const headId = useId();
  const { field, why, options } = content(card);
  return (
    <div className={cx('v3-dr-card', card.kind === 'field' && 'v3-dr-plain')} role="radiogroup" aria-labelledby={headId}>
      <div className="v3-dr-head">
        <p id={headId}>
          <b>{card.title}</b>
          {field ? ` · ${field}` : ''}
        </p>
        {why ? <p className="v3-small v3-muted">{why}</p> : null}
      </div>
      {options.map((option, index) => (
        <ConflictChoice
          key={CHOICES[index]}
          who={option.who}
          value={option.value}
          checked={pick === CHOICES[index]}
          onChoose={() => onPick(CHOICES[index])}
        />
      ))}
    </div>
  );
}

function lead(cards: readonly ReviewCard[]): string {
  const [first] = cards;
  if (cards.length === 1 && first.kind === 'field') {
    return `${nameOf(first.by)} saved a cell that you also changed. Choose which one stays.`;
  }
  return 'Others saved changes where you also made changes. Choose which one stays for each.';
}

/**
 * "1 change to review" (issue 542, D6): one card for each place two people changed, none of them picked
 * in advance.
 */
export function ReviewList({
  open,
  cards,
  picks,
  count,
  onPick,
  onBack,
  onSave,
}: {
  open: boolean;
  cards: readonly ReviewCard[];
  picks: ReviewPicks;
  /** All the changes Save would send, for "Save 6 changes". */
  count: number;
  /** `key` is pickKey(card): store the pick under it. */
  onPick: (key: string, choice: Choice) => void;
  /** Back, and also when the last card goes while the list is open, so it does not reopen by itself. */
  onBack: () => void;
  onSave: () => void;
}) {
  const back = useRef(onBack);
  back.current = onBack;
  const emptied = open && cards.length === 0;
  useEffect(() => {
    if (emptied) back.current();
  }, [emptied]);
  return (
    <Dialog
      open={open && cards.length > 0}
      onClose={onBack}
      title={`${changes(cards.length)} to review`}
      footer={
        <>
          <Button onClick={onBack}>Back</Button>
          <Button variant="primary" disabled={!allPicked(cards, picks)} onClick={onSave}>
            {count > 0 ? `Save ${changes(count)}` : 'Done'}
          </Button>
        </>
      }
    >
      {cards.length > 0 ? <p>{lead(cards)}</p> : null}
      {cards.map((card) => (
        <Card key={card.id} card={card} pick={pickOf(card, picks)} onPick={(choice) => onPick(pickKey(card), choice)} />
      ))}
    </Dialog>
  );
}
