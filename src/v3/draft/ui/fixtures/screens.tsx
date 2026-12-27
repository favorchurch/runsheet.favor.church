'use client';

import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '../draft.css';

import { useEffect, useState, type ReactNode } from 'react';
import { SyncChip, type DraftChipState } from '@/v3/sync/SyncChip';
import { MAX_SIZE } from '@/v3/type-controls/prefs';
import { applyStoredTypePrefs, applyTypePrefs } from '@/v3/type-controls/useTypePrefs';
import { Button } from '@/v3/ui';
import { DiscardedToast } from '../DiscardedToast';
import { DraftConflictNote, EditorFoot, FieldChanged, SaveFailedNote } from '../editorParts';
import { FoundDialog } from '../FoundDialog';
import { LeaveDialog } from '../LeaveDialog';
import { CELL_MARK_CLASS, CellNote, ROW_MARK_CLASS, RowTag } from '../marks';
import { ReviewList, type ReviewCard, type ReviewPicks } from '../ReviewList';
import { SaveBar } from '../SaveBar';
import { EDITOR_WORDS, TABLE_FOOT_NOTE, type DraftBarState } from '../words';

const nothing = () => undefined;

const BARS: ReadonlyArray<[string, DraftBarState]> = [
  ['changed', { kind: 'changed', count: 6 }],
  ['changed-one', { kind: 'changed', count: 1 }],
  ['changed-128', { kind: 'changed', count: 128 }],
  ['saving', { kind: 'saving', count: 6 }],
  ['saving-128', { kind: 'saving', count: 128 }],
  ['saved', { kind: 'saved' }],
  ['failed', { kind: 'failed', count: 6 }],
  ['failed-128', { kind: 'failed', count: 128 }],
  ['partly', { kind: 'partly', notSaved: 1, saved: 5 }],
  ['partly-128', { kind: 'partly', notSaved: 128, saved: 128 }],
  ['review', { kind: 'review', review: 1, count: 6 }],
  ['review-128', { kind: 'review', review: 128, count: 128 }],
  ['offline', { kind: 'offline', count: 6 }],
  ['offline-128', { kind: 'offline', count: 128 }],
];

/** Kept on screen for the pictures; the live bar below leaves as the app's does. */
const HELD = 600_000;

/** Every tone of the bar, inside the Table's text-size scope (`.v3-bk`), and one that can be driven. */
export function BarScreen() {
  const [live, setLive] = useState<DraftBarState | null>(null);
  return (
    <main>
      <h1 className="v3-vh">Save bar</h1>
      {BARS.map(([name, state]) => (
        <div key={name} className="v3-bk" data-testid={`bar-${name}`}>
          <SaveBar state={state} savedMs={HELD} onCancel={nothing} onSave={nothing} onReview={nothing} />
        </div>
      ))}
      <p className="v3-small v3-muted">{TABLE_FOOT_NOTE}</p>
      <div className="v3-btns">
        <Button onClick={() => setLive({ kind: 'changed', count: 6 })}>Make a change</Button>
        <Button onClick={() => setLive({ kind: 'saved' })}>Finish the save</Button>
      </div>
      <div data-testid="bar-live">
        <SaveBar state={live} onCancel={() => setLive(null)} onSave={() => setLive({ kind: 'saved' })} onReview={nothing} />
      </div>
    </main>
  );
}

type Asked = 'leave-table' | 'leave-editor' | 'found-table' | 'found-editor' | null;

export function DialogsScreen() {
  const [asked, setAsked] = useState<Asked>('leave-table');
  const [discarded, setDiscarded] = useState(0);
  const close = () => setAsked(null);
  // Fixture time: today at 9:41 in the device's clock.
  const savedAt = new Date(new Date().setHours(9, 41, 0, 0)).toISOString();
  return (
    <main>
      <h1 className="v3-vh">Dialogs</h1>
      <div className="v3-btns">
        <Button onClick={() => setAsked('leave-table')}>Leave the Table</Button>
        <Button onClick={() => setAsked('leave-editor')}>Leave the editor</Button>
        <Button onClick={() => setAsked('found-table')}>Open with a kept draft</Button>
        <Button onClick={() => setAsked('found-editor')}>Open with a kept activity</Button>
        <Button onClick={() => setDiscarded((n) => n + 1)}>Cancel the draft</Button>
      </div>
      <LeaveDialog open={asked === 'leave-table'} count={6} onKeep={close} onDiscard={close} onSave={close} />
      <LeaveDialog open={asked === 'leave-editor'} count={2} activity="MC2" onKeep={close} onDiscard={close} onSave={close} />
      <FoundDialog open={asked === 'found-table'} count={6} savedAt={savedAt} onDiscard={close} onContinue={close} />
      <FoundDialog open={asked === 'found-editor'} count={2} savedAt={savedAt} activity="MC2" onDiscard={close} onContinue={close} />
      {discarded > 0 ? <DiscardedToast key={discarded} count={6} onUndo={() => setDiscarded(0)} onExpire={() => setDiscarded(0)} /> : null}
    </main>
  );
}

const PAOLO = { name: 'Paolo Reyes', at: new Date(new Date().setHours(9, 44, 0, 0)).toISOString() };

const CARDS: ReviewCard[] = [
  { id: 'cell', kind: 'field', itemId: 1, title: 'MC1', field: 'DURATION', fieldLabel: 'Duration', mine: '4', theirs: '6', by: PAOLO },
  {
    id: 'gone',
    kind: 'deleted',
    itemId: 2,
    title: 'Slow Songs',
    by: PAOLO,
    changes: [{ field: 'DURATION', label: 'Duration', value: '20' }],
    durationMinutes: 20,
    restore: { title: 'Slow Songs', durationMinutes: 20, songItemId: null, attributeValues: {}, position: 7, afterIds: [] },
  },
  { id: 'mine-gone', kind: 'deletedHere', itemId: 3, title: 'Just A Minute', by: PAOLO, changes: [{ field: 'DURATION', label: 'Duration', value: '2' }] },
  {
    id: 'moved',
    kind: 'moved',
    itemId: 4,
    title: 'Doors Open',
    by: PAOLO,
    afterIds: [],
    mineOrder: ['All-In Huddle', 'Doors Open', 'All Teams Prep'],
    theirsOrder: ['All Teams Prep', 'Pre-roll Starts', 'Doors Open'],
  },
];

/**
 * The Review list scrolled to its end, with `picked` one choice of every card taken. A radio is pressed as a person
 * presses it, so the list's own state is what the picture shows.
 */
function useReviewEnd(end: boolean, picked: boolean) {
  useEffect(() => {
    if (!end) return;
    let tries = 100;
    let timer = 0;
    const look = () => {
      const radios = [...document.querySelectorAll<HTMLElement>('[role="dialog"] input[type="radio"], [role="dialog"] [role="radio"]')];
      if (radios.length === 0) {
        if ((tries -= 1) > 0) timer = window.setTimeout(look, 80);
        return;
      }
      // Two choices to a card: the first of each.
      if (picked) radios.filter((_, index) => index % 2 === 0).forEach((radio) => radio.click());
      timer = window.setTimeout(() => {
        let box = radios[radios.length - 1].parentElement;
        while (box && box.scrollHeight <= box.clientHeight + 1) box = box.parentElement;
        if (box) box.scrollTop = box.scrollHeight;
      }, 80);
    };
    look();
    return () => window.clearTimeout(timer);
  }, [end, picked]);
}

export function ReviewScreen({ end = false, picked = false }: { end?: boolean; picked?: boolean }) {
  const [open, setOpen] = useState(true);
  const [only, setOnly] = useState(false);
  const [picks, setPicks] = useState<ReviewPicks>({});
  useReviewEnd(end, picked);
  const show = (cell: boolean) => {
    setOnly(cell);
    setPicks({});
    setOpen(true);
  };
  return (
    <main>
      <h1 className="v3-vh">Review</h1>
      <div className="v3-btns">
        <Button onClick={() => show(false)}>Review all four</Button>
        <Button onClick={() => show(true)}>Review one cell</Button>
      </div>
      <ReviewList
        open={open}
        cards={only ? CARDS.slice(0, 1) : CARDS}
        picks={picks}
        count={6}
        onPick={(key, choice) => setPicks((now) => ({ ...now, [key]: choice }))}
        onBack={() => setOpen(false)}
        onSave={() => setOpen(false)}
      />
    </main>
  );
}

const LARGE: ReadonlyArray<[string, DraftBarState]> = [
  ...BARS.filter(([name]) => name.endsWith('-128')),
  ['offline-unkept', { kind: 'offline', count: 6, unkept: true }],
  ['offline-unkept-128', { kind: 'offline', count: 128, unkept: true }],
];

/** The widest counts at the largest Runsheet text size, which is put on for this page and not stored. */
export function LargeBarScreen() {
  useEffect(() => {
    applyTypePrefs({ size: MAX_SIZE, font: null });
    return () => applyStoredTypePrefs();
  }, []);
  return (
    <main>
      <style>{'nextjs-portal { display: none !important; }'}</style>
      <h1 className="v3-vh">Save bar at the largest text</h1>
      {LARGE.map(([name, state]) => (
        <div key={name} className="v3-bk" data-testid={`bar-${name}`}>
          <SaveBar state={state} savedMs={HELD} onCancel={nothing} onSave={nothing} onReview={nothing} />
        </div>
      ))}
    </main>
  );
}

function Cell({ children }: { children: ReactNode }) {
  return <div className="v3-bk-view">{children}</div>;
}

export function MarksScreen() {
  const [restored, setRestored] = useState(false);
  return (
    <main>
      <h1 className="v3-vh">Marks</h1>
      <table className="v3-bk-grid">
        <thead>
          <tr>
            <th>Activity</th>
            <th>Duration</th>
            <th>Detail</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <th scope="row" className="v3-bk-sticky v3-bk-title">
              <Cell>MC1</Cell>
            </th>
            <td className={CELL_MARK_CLASS.changed} data-testid="cell-changed">
              <Cell>20 min</Cell>
              <CellNote mark="changed" />
            </td>
            <td className={CELL_MARK_CLASS.review} data-testid="cell-review">
              <Cell>4 min</Cell>
              <CellNote mark="review" name="Paolo Reyes" value="6 min" />
            </td>
          </tr>
          <tr>
            <th scope="row" className="v3-bk-sticky v3-bk-title">
              <Cell>MC2</Cell>
            </th>
            <td className={CELL_MARK_CLASS.bad} data-testid="cell-bad">
              <Cell>4 min</Cell>
              <CellNote mark="bad" />
            </td>
            <td>
              <Cell>Welcome and invite for prayer.</Cell>
            </td>
          </tr>
          <tr className={ROW_MARK_CLASS.new} data-testid="row-new">
            <th scope="row" className="v3-bk-sticky v3-bk-title">
              <Cell>
                Baby dedication
                <RowTag kind="new" />
              </Cell>
            </th>
            <td>
              <Cell>4 min</Cell>
            </td>
            <td>
              <Cell>Families come up.</Cell>
            </td>
          </tr>
          <tr className={ROW_MARK_CLASS.moved} data-testid="row-moved">
            <th scope="row" className="v3-bk-sticky v3-bk-title">
              <Cell>
                Doors Open
                <RowTag kind="moved" direction="up" places={1} />
              </Cell>
            </th>
            <td>
              <Cell>26 min</Cell>
            </td>
            <td>
              <Cell>Welcome loop</Cell>
            </td>
          </tr>
          <tr className={restored ? undefined : ROW_MARK_CLASS.deleted} data-testid="row-deleted">
            <th scope="row" className="v3-bk-sticky v3-bk-title">
              <Cell>
                Just A Minute
                {restored ? null : <RowTag kind="deleted" onRestore={() => setRestored(true)} />}
              </Cell>
            </th>
            <td>
              <Cell>1 min</Cell>
            </td>
            <td>
              <Cell>Countdown</Cell>
            </td>
          </tr>
          {/* A row after the deleted one: Restore keeps its target over it. */}
          <tr>
            <th scope="row" className="v3-bk-sticky v3-bk-title">
              <Cell>Sermon</Cell>
            </th>
            <td>
              <Cell>45 min</Cell>
            </td>
            <td>
              <Cell>Deep water.</Cell>
            </td>
          </tr>
        </tbody>
      </table>
      <ul>
        <li className="v3-act">
          <div className="v3-bk-view">MC2</div>
        </li>
        <li className={`v3-act ${ROW_MARK_CLASS.draft}`} data-testid="card-draft">
          <div className="v3-bk-view">
            Baby dedication
            <RowTag kind="draft" />
          </div>
        </li>
      </ul>
    </main>
  );
}

function Panel({ name, heading, sub, children }: { name: string; heading: string; sub?: string; children: ReactNode }) {
  return (
    <section data-testid={`editor-${name}`} aria-label={name}>
      <div className="v3-sheet-h">
        <h2>{heading}</h2>
        {sub ? <span className="v3-small v3-muted">{sub}</span> : null}
      </div>
      {children}
    </section>
  );
}

function Label({ text, mark }: { text: string; mark?: ReactNode }) {
  return (
    <div className="v3-sheet-b">
      <span className="v3-lab">
        {text}
        {mark}
      </span>
    </div>
  );
}

export function EditorScreen() {
  const foot = { onCancel: nothing, onSave: nothing };
  return (
    <main>
      <h1 className="v3-vh">Editor</h1>
      <Panel name="new" heading={EDITOR_WORDS.newTitle} sub={EDITOR_WORDS.newSub}>
        <Label text="Title" />
        <EditorFoot dirty {...foot} />
      </Panel>
      <Panel name="clean" heading="Edit activity">
        <Label text="Title" />
        <EditorFoot dirty={false} {...foot} />
      </Panel>
      <Panel name="changed" heading="Edit activity" sub={EDITOR_WORDS.changedSub}>
        <Label text="Title" mark={<FieldChanged />} />
        <EditorFoot dirty {...foot} />
      </Panel>
      <Panel name="saving" heading="Edit activity" sub={EDITOR_WORDS.changedSub}>
        <EditorFoot dirty phase="saving" {...foot} />
      </Panel>
      <Panel name="failed" heading="Edit activity" sub={EDITOR_WORDS.offlineSub}>
        <EditorFoot dirty phase="failed" note={<SaveFailedNote />} {...foot} />
      </Panel>
      <Panel name="partly" heading="Edit activity" sub={EDITOR_WORDS.changedSub}>
        <EditorFoot dirty phase="failed" note={<SaveFailedNote partly={{ notSaved: ['Duration'], saved: ['Title'] }} />} {...foot} />
      </Panel>
      <Panel name="conflict" heading="Edit activity" sub={EDITOR_WORDS.changedSub}>
        <div className="v3-sheet-b">
          <DraftConflictNote fieldLabel="Duration" name="Paolo Reyes" theirs="6 min" mine="4 min" onKeepMine={nothing} onUseTheirs={nothing} />
        </div>
        <EditorFoot dirty {...foot} />
      </Panel>
    </main>
  );
}

const CHIPS: ReadonlyArray<[string, DraftChipState | undefined]> = [
  ['changed', { kind: 'changed', count: 6 }],
  ['new', { kind: 'new' }],
  ['saving', { kind: 'saving' }],
  ['review', { kind: 'review', count: 1 }],
  ['partly', { kind: 'partly', count: 1 }],
  ['saved', undefined],
];

export function ChipScreen() {
  return (
    <main>
      <h1 className="v3-vh">Header chip</h1>
      {CHIPS.map(([name, draft]) => (
        <p key={name} data-testid={`chip-${name}`}>
          <SyncChip summary={{ kind: 'saved', at: null }} savedAt="9:47 AM" onRetry={nothing} draft={draft} />
        </p>
      ))}
    </main>
  );
}
