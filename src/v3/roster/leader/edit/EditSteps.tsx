'use client';

import {
  ChevronRightIcon,
  EllipsisHorizontalIcon,
  ExclamationTriangleIcon,
  NoSymbolIcon,
  SignalSlashIcon,
} from '@heroicons/react/24/outline';
import { Fragment, useId, useState, type ReactNode } from 'react';
import { Button, cx, Spinner } from '@/v3/ui';
import { timeLabel } from '../leaderModel';
import { LeaderStatus } from '../LeaderViews';
import { ACTION_LABEL, actionsFor, destinationLabel, pickerRows, serviceTime, subjectOf } from './editModel';
import type { Change, PickerRow } from './editTypes';
import type { EditFlow, Step } from './useEditFlow';

/** The body of whichever step the editor is on. */
export function EditBody({ flow }: { flow: EditFlow }) {
  const step = flow.step;
  switch (step.kind) {
    case 'pick':
      return <PickStep flow={flow} />;
    case 'time':
      return <TimeStep flow={flow} />;
    case 'manage':
      return <ManageStep flow={flow} step={step} />;
    case 'move':
    case 'position':
      return <WhereStep flow={flow} />;
    case 'review':
      return <ReviewStep flow={flow} step={step} />;
    case 'saving':
      return <SavingStep />;
    case 'failed':
      return <FailedStep flow={flow} step={step} />;
  }
}

function Choice({
  children,
  icon,
  trailing,
  disabled,
  onClick,
}: {
  children: ReactNode;
  icon: ReactNode;
  /** Beside the name, before the icon: a status. */
  trailing?: ReactNode;
  disabled?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" className="v3-le-choice" disabled={disabled} onClick={onClick}>
      <span className="v3-le-choice-t">{children}</span>
      {trailing}
      {icon}
    </button>
  );
}

const Icon = {
  next: <ChevronRightIcon aria-hidden="true" className="v3-ic" />,
  more: <EllipsisHorizontalIcon aria-hidden="true" className="v3-ic" />,
  warn: <ExclamationTriangleIcon aria-hidden="true" className="v3-ic" />,
  none: <NoSymbolIcon aria-hidden="true" className="v3-ic" />,
};

function PeopleRow({ row, onChoose }: { row: PickerRow; onChoose: () => void }) {
  const { candidate, blocked, note } = row;
  return (
    <Choice disabled={blocked} onClick={onChoose} icon={blocked ? Icon.none : note ? Icon.warn : Icon.next}>
      <span className={cx(blocked && 'v3-le-away')}>{candidate.name}</span>
      {candidate.roles.length ? <RoleLabel roles={candidate.roles} /> : null}
      {note ? <small className={cx('v3-le-note', `v3-le-note-${note.tone}`)}>{note.text}</small> : null}
    </Choice>
  );
}

/** The person's roles in this team. The spaces keep the words apart in the row's accessible name. */
function RoleLabel({ roles }: { roles: string[] }) {
  return (
    <>
      {' '}
      <small className="v3-le-role">
        {roles.map((role, i) => (
          <Fragment key={role}>
            {i > 0 ? ' ' : null}
            <span>{i < roles.length - 1 ? `${role},` : role}</span>
          </Fragment>
        ))}
      </small>
    </>
  );
}

/** Why saving is off. Nothing is queued: the change is made again when the connection is back. */
function OfflineNote({ id }: { id: string }) {
  return (
    <p id={id} className="v3-le-offline">
      <SignalSlashIcon aria-hidden="true" className="v3-ic-s" />
      <span>You are offline. Rock has to confirm every change, so nothing is saved or queued until you are back online.</span>
    </p>
  );
}

function Loading({ label }: { label: string }) {
  return (
    <div role="status" aria-label={label} className="v3-le-sk">
      {[0, 1, 2].map((i) => (
        <i key={i} aria-hidden="true" />
      ))}
    </div>
  );
}

function PickStep({ flow }: { flow: EditFlow }) {
  const searchId = useId();
  const { occupants, people, query } = flow;
  const rows = people.result ? pickerRows(people.result, occupants) : null;
  const searching = query.trim().length > 0;
  const guestsAsked = query.trim().length >= 2;
  const empty = rows && rows.team.length === 0 && rows.guests.length === 0;
  return (
    <>
      {occupants.length ? (
        <section aria-label="Already assigned" className="v3-le-sec">
          <h3>Already assigned</h3>
          {occupants.map((o) => (
            <Choice
              key={o.attendanceId}
              onClick={() => flow.manage(subjectOf(o), o.status)}
              trailing={<LeaderStatus status={o.status} />}
              icon={Icon.more}
            >
              {o.name}
            </Choice>
          ))}
        </section>
      ) : null}
      <div className="v3-le-search">
        <label htmlFor={searchId}>Team member or guest</label>
        <input
          id={searchId}
          type="search"
          className="v3-inp"
          placeholder="Search team and Rock"
          autoComplete="off"
          value={query}
          onChange={(event) => flow.setQuery(event.target.value)}
        />
      </div>
      <div className="v3-le-results" aria-live="polite" aria-busy={people.loading || undefined}>
        {people.failed ? (
          <div className="v3-le-fail" role="alert">
            <p>
              {people.failed.refused
                ? 'Rock didn’t allow this search. Nobody is listed rather than a partial list.'
                : 'Couldn’t load people.'}
            </p>
            <Button onClick={flow.retryPeople}>Try again</Button>
          </div>
        ) : rows && !(empty && people.loading) ? (
          <div className={cx(people.loading && 'v3-le-stale')}>
            {rows.team.length ? <Section title="Team members" rows={rows.team} flow={flow} /> : null}
            {rows.guests.length ? <Section title="Guests in Rock" rows={rows.guests} flow={flow} /> : null}
            {!guestsAsked ? <p className="v3-le-muted">Search by name to find a guest in Rock.</p> : null}
            {/* An empty list only counts once Rock has answered for what is typed now. */}
            {empty && !people.loading && searching ? <p className="v3-le-muted">No matches. Try another name.</p> : null}
            {empty && !people.loading && !searching ? <p className="v3-le-muted">This team has no one else to list.</p> : null}
            {people.result?.truncated ? <p className="v3-le-muted">More people matched than are listed. Narrow the search.</p> : null}
          </div>
        ) : (
          <Loading label="Loading people" />
        )}
      </div>
    </>
  );
}

function Section({ title, rows, flow }: { title: string; rows: PickerRow[]; flow: EditFlow }) {
  return (
    <section aria-label={title} className="v3-le-sec">
      <h3>{title}</h3>
      {rows.map((row) => (
        <PeopleRow key={row.candidate.personId} row={row} onChoose={() => flow.choosePerson(row.candidate)} />
      ))}
    </section>
  );
}

function TimeStep({ flow }: { flow: EditFlow }) {
  if (!flow.timeOptions.some((o) => o.cells.length > 0)) return <p className="v3-le-muted">No positions are rostered on this day.</p>;
  return (
    <div className="v3-le-sec">
      {flow.timeOptions.map((o) => (
        <Choice key={o.key} disabled={o.cells.length === 0} onClick={() => flow.chooseTime(o)} icon={Icon.next}>
          {o.service}
          {timeLabel(o) !== o.service ? ` · ${timeLabel(o)}` : ''}
        </Choice>
      ))}
    </div>
  );
}

function ManageStep({ flow, step }: { flow: EditFlow; step: Extract<Step, { kind: 'manage' }> }) {
  return (
    <>
      <div className="v3-le-state">
        <LeaderStatus status={step.status} />
      </div>
      <div className="v3-le-actions-col">
        {actionsFor(step.status).map((action) => (
          <Button key={action} variant={action === 'remove' ? 'danger' : 'outline'} wide onClick={() => flow.chooseAction(action)}>
            {ACTION_LABEL[action]}
          </Button>
        ))}
      </div>
    </>
  );
}

/** Move (another position or time that day) and Member schedule's Assign (a position at the chosen time). */
function WhereStep({ flow }: { flow: EditFlow }) {
  const id = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  if (flow.grid.status === 'idle' || flow.grid.status === 'loading') return <Loading label="Loading positions" />;
  if (flow.grid.status === 'error') {
    return (
      <div className="v3-le-fail" role="alert">
        <p>Couldn’t load this day’s positions.</p>
        <Button onClick={flow.retryGrid}>Try again</Button>
      </div>
    );
  }
  const options = flow.destinations();
  if (options.length === 0) return <p className="v3-le-muted">No other positions available.</p>;
  const selected = options.find((o) => o.key === chosen) ?? options[0];
  return (
    <>
      <div className="v3-le-field">
        <label htmlFor={id}>Position</label>
        <select id={id} className="v3-inp" value={selected.key} onChange={(event) => setChosen(event.target.value)}>
          {options.map((o) => (
            <option key={o.key} value={o.key}>
              {destinationLabel(o)}
            </option>
          ))}
        </select>
      </div>
      <Button variant="primary" wide onClick={() => flow.chooseDestination(selected)}>
        Continue
      </Button>
    </>
  );
}

const VERB: Record<Change['action'], string> = {
  assign: 'Assign',
  move: 'Move',
  remove: 'Remove',
  'mark-accepted': 'Mark accepted',
  resend: 'Resend',
};

function reviewCopy(change: Change): string {
  switch (change.action) {
    case 'assign':
      return `Add to ${change.to.position}?${change.others > 0 ? ' No one else will be removed.' : ''}`;
    case 'move':
      return `Move to ${change.to.position} · ${serviceTime(change.to)}? Only ${change.subject.name} will move.`;
    case 'remove':
      return `Remove only this person from ${change.at.position}?`;
    case 'mark-accepted':
      return 'Confirm that they agreed to serve. Rock will show this as accepted.';
    case 'resend':
      return 'Rock will send another confirmation request.';
  }
}

const personOf = (change: Change) => (change.action === 'assign' ? change.person.name : change.subject.name);

/** Every change is confirmed here, in words, before it is sent. */
function ReviewStep({ flow, step }: { flow: EditFlow; step: Extract<Step, { kind: 'review' }> }) {
  const offlineId = useId();
  const { change, availability } = step;
  const checking = availability === 'checking';
  const warnings = checking ? [] : availability.warnings;
  const blocked = checking ? null : availability.blocked;
  const asks = change.action === 'assign' || change.action === 'move';
  const label = `${VERB[change.action]}${warnings.length ? ' anyway' : ''}`;
  return (
    <>
      <p className="v3-le-who">{personOf(change)}</p>
      <p>{reviewCopy(change)}</p>
      {checking ? (
        <p role="status" className="v3-le-muted">
          Checking availability…
        </p>
      ) : null}
      {blocked ? (
        <p className="v3-le-alert v3-le-alert-bad" role="alert">
          {blocked}. They cannot be assigned on this date.
        </p>
      ) : null}
      {warnings.length ? (
        <p className="v3-le-alert" role="alert">
          {warnings.join('. ')}. Check with them before continuing.
        </p>
      ) : null}
      {asks && !blocked ? <p>Rock will send a confirmation request. The assignment will be pending until they respond.</p> : null}
      {flow.online ? null : <OfflineNote id={offlineId} />}
      <div className="v3-le-actions">
        <Button onClick={flow.close}>Cancel</Button>
        {blocked ? null : (
          <Button
            variant={change.action === 'remove' ? 'danger' : 'primary'}
            disabled={checking || !flow.online}
            aria-describedby={flow.online ? undefined : offlineId}
            onClick={flow.confirm}
          >
            {label}
          </Button>
        )}
      </div>
    </>
  );
}

/** Waiting for Rock. The roster behind stays as Rock last confirmed it. */
function SavingStep() {
  return (
    <div className="v3-le-saving">
      <p role="status">
        <Spinner /> Waiting for confirmation.
      </p>
      <p className="v3-le-muted">The roster stays as it was until Rock confirms.</p>
    </div>
  );
}

/** A refused or failed change keeps its context, with the way forward: try again, resend or read Rock again. */
function FailedStep({ flow, step }: { flow: EditFlow; step: Extract<Step, { kind: 'failed' }> }) {
  const offlineId = useId();
  const { outcome } = step;
  const off = flow.online ? undefined : offlineId;
  return (
    <>
      <p role="alert">{outcome.message}</p>
      {flow.online || outcome.kind === 'blocked' || outcome.kind === 'stale' ? null : <OfflineNote id={offlineId} />}
      <div className="v3-le-actions">
        {outcome.kind === 'retry' ? (
          <>
            <Button onClick={flow.close}>Close</Button>
            <Button variant="primary" disabled={!flow.online} aria-describedby={off} onClick={flow.retry}>
              Try again
            </Button>
          </>
        ) : outcome.kind === 'unsent' ? (
          <>
            <Button onClick={flow.close}>Close</Button>
            <Button variant="primary" disabled={!flow.online} aria-describedby={off} onClick={flow.resendUnsent}>
              Resend confirmation
            </Button>
          </>
        ) : outcome.kind === 'stale' ? (
          <Button variant="primary" onClick={flow.close}>
            Refresh roster
          </Button>
        ) : (
          <Button variant="primary" onClick={flow.close}>
            Close
          </Button>
        )}
      </div>
    </>
  );
}
