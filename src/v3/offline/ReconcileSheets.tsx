'use client';

import { ArrowDownTrayIcon, CheckCircleIcon, ExclamationTriangleIcon, LockClosedIcon } from '@heroicons/react/24/outline';
import { useRef, useState, type ReactNode } from 'react';
import { formatDuration } from '@/lib/v3/plan/duration';
import { DURATION_FIELD_KEY, TITLE_FIELD_KEY } from '@/lib/v3/plan/types';
import { Button, ConflictChoice, Dialog, Note } from '@/v3/ui';
import { displayValue, pendingCount } from './draft';
import { formatClockTime } from './time';
import type { ConflictBy, ConflictCard, ConflictChoice as Choice, OfflineDraft } from './types';

const KIND_LABEL: Record<ConflictCard['kind'], string> = {
  field: 'Same field edited',
  deleted: 'Edited here, deleted by someone else',
  moved: 'Moved to different places',
};

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

function byLabel(by: ConflictBy | undefined, fallback: string): string {
  if (!by) return fallback;
  const time = by.at ? formatClockTime(by.at) : '';
  return time ? `${by.name}, ${time}` : by.name;
}

/** "its Audio note", "its title": how a changed field reads in a sentence. */
function fieldNoun(field: string, label: string): string {
  if (field === TITLE_FIELD_KEY) return 'title';
  if (field === DURATION_FIELD_KEY) return 'duration';
  if (label === 'Detail') return 'detail';
  return `${label} note`;
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

function Order({ titles, current }: { titles: string[]; current: string }) {
  return (
    <span className="v3-off-ord">
      {titles.map((title, index) => (
        <span key={`${title}-${index}`}>
          {index > 0 ? ', ' : ''}
          {title === current ? <strong>{title}</strong> : title}
        </span>
      ))}
    </span>
  );
}

interface Option {
  choice: Choice;
  who: string;
  value: ReactNode;
}

function cardContent(card: ConflictCard): {
  title: string;
  why?: string;
  options: [Option, Option];
} {
  switch (card.kind) {
    case 'field':
      return {
        title: `${card.title} · ${card.fieldLabel}`,
        options: [
          {
            choice: 'mine',
            who: 'Your offline edit',
            value: displayValue(card.field, card.mine),
          },
          {
            choice: 'theirs',
            who: byLabel(card.by, 'Current version'),
            value: displayValue(card.field, card.theirs),
          },
        ],
      };
    case 'deleted': {
      const who = card.by?.name ?? 'Someone';
      const when = card.by?.at ? ` at ${formatClockTime(card.by.at)}` : '';
      const nouns = joinWords(card.changes.map((c) => fieldNoun(c.field, c.label)));
      const labels = joinWords(card.changes.map((c) => c.label));
      const shift = card.durationMinutes > 0 ? ` Later activities move ${formatDuration(card.durationMinutes)} earlier.` : '';
      return {
        title: card.title,
        why: `${who} deleted this activity${when}. You changed its ${nouns} offline.`,
        options: [
          {
            choice: 'mine',
            who: 'Keep the activity with your change',
            value: card.changes.map((c) => `${c.label}: ${displayValue(c.field, c.value)}`).join('. '),
          },
          {
            choice: 'theirs',
            who: 'Accept the deletion',
            value: `Your ${labels} ${plural(card.changes.length, 'change is', 'changes are')} dropped.${shift}`,
          },
        ],
      };
    }
    case 'moved':
      return {
        title: card.title,
        why: `You and ${card.by?.name ?? 'someone else'} both moved ${card.title}.`,
        options: [
          {
            choice: 'mine',
            who: 'Your order',
            value: <Order titles={card.mineOrder} current={card.title} />,
          },
          {
            choice: 'theirs',
            who: byLabel(card.by, 'Current order'),
            value: <Order titles={card.theirsOrder} current={card.title} />,
          },
        ],
      };
  }
}

function ConflictCardView({
  card,
  index,
  total,
  choice,
  disabled,
  onChoose,
}: {
  card: ConflictCard;
  index: number;
  total: number;
  choice: Choice | undefined;
  disabled: boolean;
  onChoose: (choice: Choice) => void;
}) {
  const content = cardContent(card);
  const titleId = `v3-off-cf-${card.id}`;
  return (
    <div className="v3-off-cf" role="radiogroup" aria-labelledby={titleId} aria-disabled={disabled || undefined}>
      <div className="v3-off-cf-h">
        <p className="v3-off-cf-k">
          {index + 1} of {total} · {KIND_LABEL[card.kind]}
        </p>
        <p className="v3-off-cf-t" id={titleId}>
          {content.title}
        </p>
        {content.why ? <p className="v3-off-cf-why">{content.why}</p> : null}
      </div>
      {content.options.map((option) => (
        <ConflictChoice
          key={option.choice}
          who={option.who}
          value={option.value}
          checked={choice === option.choice}
          onChoose={() => {
            if (!disabled) onChoose(option.choice);
          }}
        />
      ))}
    </div>
  );
}

function SummaryLine({ icon, tone, children }: { icon: ReactNode; tone: 'ok' | 'quiet' | 'bad'; children: ReactNode }) {
  return (
    <li className={`v3-off-sum-${tone}`}>
      {icon}
      <span>{children}</span>
    </li>
  );
}

/** "Discard offline changes?": removing what is on this device is always confirmed. */
export function DiscardDialog({
  open,
  pending,
  synced,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  pending: number;
  synced: number;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      title="Discard offline changes?"
      closeOnScrim={false}
      footer={
        <>
          <Button onClick={onCancel}>Keep them</Button>
          <Button variant="danger" onClick={onConfirm}>
            Discard {pending} {plural(pending, 'change', 'changes')}
          </Button>
        </>
      }
    >
      <p>
        {synced > 0
          ? `The ${pending} ${plural(pending, 'change that still needs', 'changes that still need')} a decision ${plural(pending, 'is', 'are')} removed from this device. The ${synced} that already synced stay.`
          : `Your ${pending} offline ${plural(pending, 'change is', 'changes are')} removed from this device. Nothing was sent.`}
      </p>
    </Dialog>
  );
}

export interface ReviewSheetProps {
  open: boolean;
  draft: OfflineDraft;
  /** Applying decisions or sending again. */
  busy: boolean;
  onClose: () => void;
  onDecide: (cardId: string, choice: Choice) => void;
  /** Apply and sync, or Try again after a failure. */
  onApply: () => void;
  onCopy: () => void;
  onDiscard: () => void;
}

/**
 * "Review offline changes" (M26, M27): what synced, what others changed, one card per conflict
 * with both sides. Apply and sync unlocks once every card is decided; Decide later keeps everything
 * on the device. After a failure the sheet says nothing was lost and offers Try again, Copy my
 * changes and Discard (confirmed).
 */
export function ReviewSheet({ open, draft, busy, onClose, onDecide, onApply, onCopy, onDiscard }: ReviewSheetProps) {
  const [confirming, setConfirming] = useState(false);
  // Focus lands on the summary, not on a choice, so opening the sheet decides nothing by accident.
  const startRef = useRef<HTMLDivElement>(null);
  const review = draft.review;
  const cards = review?.cards ?? [];
  const decided = cards.filter((card) => review?.decisions[card.id]).length;
  const failed = draft.status === 'failed';
  const unsent = draft.fields.length + new Set(draft.moves.map((m) => m.itemId)).size;
  const ready = decided === cards.length;
  // Try again first sends what is still waiting, which needs no decisions (only applying them does).
  const retrySends = unsent > 0 || draft.failedStage === 'sync';
  const pending = pendingCount(draft);
  const others = review?.others ?? 0;
  const othersBy = review?.othersBy ?? [];

  const footer = (
    <>
      {cards.length > 0 ? (
        <span className="v3-off-count" aria-live="polite">
          {decided} of {cards.length} decided
        </span>
      ) : null}
      <Button onClick={onClose}>Decide later</Button>
      <Button variant="primary" disabled={!ready && !busy && !(failed && retrySends)} busy={busy} busyLabel="Syncing" onClick={onApply}>
        {failed ? 'Try again' : 'Apply and sync'}
      </Button>
    </>
  );

  return (
    <>
      <Dialog open={open} onClose={onClose} title="Review offline changes" size="wide" footer={footer} initialFocusRef={startRef}>
        <div ref={startRef} tabIndex={-1} className="v3-off-start">
          {failed ? (
            <div className="v3-off-fail" role="alert">
              <Note tone="bad" icon={<ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />}>
                <strong>
                  {draft.failedStage === 'apply' ? 'Your decisions could not be synced.' : 'Your offline changes could not be synced.'}
                </strong>{' '}
                Nothing was lost.{' '}
                {draft.failedStage === 'apply'
                  ? 'Your choices and changes are still on this device.'
                  : 'Your changes are still on this device.'}
                <span className="v3-off-btns">
                  <Button onClick={onCopy}>Copy my changes</Button>
                  <Button variant="danger" disabled={busy} onClick={() => setConfirming(true)}>
                    Discard my changes
                  </Button>
                </span>
              </Note>
            </div>
          ) : null}
          <ul className="v3-off-sum">
            {review && review.synced > 0 ? (
              <SummaryLine tone="ok" icon={<CheckCircleIcon aria-hidden="true" className="v3-ic-s" />}>
                <strong>{review.synced} of your changes synced.</strong>{' '}
                {plural(review.synced, 'It did not touch anything others changed.', 'They did not touch anything others changed.')}
              </SummaryLine>
            ) : null}
            {others > 0 ? (
              <SummaryLine tone="quiet" icon={<ArrowDownTrayIcon aria-hidden="true" className="v3-ic-s" />}>
                <strong>
                  {others} {plural(others, 'change', 'changes')} by {othersBy.length > 0 ? joinWords(othersBy) : 'others'}
                </strong>{' '}
                {plural(others, 'was', 'were')} added to your copy.
              </SummaryLine>
            ) : null}
            {cards.length > 0 ? (
              <SummaryLine tone="bad" icon={<ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />}>
                <strong>
                  {cards.length} {plural(cards.length, 'needs', 'need')} your decision.
                </strong>{' '}
                Nothing is overwritten until you choose.
              </SummaryLine>
            ) : null}
            {unsent > 0 ? (
              <SummaryLine tone="bad" icon={<ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />}>
                <strong>
                  {unsent} {plural(unsent, 'change is', 'changes are')} not synced yet.
                </strong>{' '}
                {plural(unsent, 'It is', 'They are')} kept on this device until it can be sent.
              </SummaryLine>
            ) : null}
          </ul>
        </div>
        {cards.map((card, index) => (
          <ConflictCardView
            key={card.id}
            card={card}
            index={index}
            total={cards.length}
            choice={review?.decisions[card.id]}
            disabled={busy || Boolean(review?.restoring?.includes(card.id))}
            onChoose={(choice) => onDecide(card.id, choice)}
          />
        ))}
      </Dialog>
      <DiscardDialog
        open={open && confirming}
        pending={pending}
        synced={(review?.synced ?? 0) + (review?.applied.length ?? 0) + (review?.restoring?.length ?? 0)}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onDiscard();
        }}
      />
    </>
  );
}

/**
 * "Offline changes not sent" (M28): edit access changed while offline, so nothing was sent and the
 * plan others see is unchanged. The changes stay on this device to copy or discard.
 */
export function AccessChangedSheet({
  open,
  draft,
  onClose,
  onCopy,
  onDiscard,
}: {
  open: boolean;
  draft: OfflineDraft;
  onClose: () => void;
  onCopy: () => void;
  onDiscard: () => void;
}) {
  const [confirming, setConfirming] = useState(false);
  const startRef = useRef<HTMLDivElement>(null);
  const pending = pendingCount(draft);
  return (
    <>
      <Dialog
        open={open}
        onClose={onClose}
        title="Offline changes not sent"
        initialFocusRef={startRef}
        footer={
          <>
            <Button onClick={onCopy}>Copy my changes</Button>
            <Button variant="danger" onClick={() => setConfirming(true)}>
              Discard my changes
            </Button>
          </>
        }
      >
        <div role="alert" ref={startRef} tabIndex={-1} className="v3-off-start">
          <Note tone="bad" icon={<LockClosedIcon aria-hidden="true" className="v3-ic" />}>
            <strong>Your edit access to this service changed while you were offline.</strong> Your {pending} offline{' '}
            {plural(pending, 'change was', 'changes were')} not sent, and the plan others see is unchanged.
          </Note>
        </div>
        <p className="v3-off-lead">
          Your changes are still on this device. Copy them to send to a planner, or ask for access and try again.
        </p>
      </Dialog>
      <DiscardDialog
        open={open && confirming}
        pending={pending}
        synced={0}
        onCancel={() => setConfirming(false)}
        onConfirm={() => {
          setConfirming(false);
          onDiscard();
        }}
      />
    </>
  );
}
