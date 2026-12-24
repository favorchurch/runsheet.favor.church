'use client';

import { useEffect, useRef } from 'react';
import type { LeaderEditContext, LeaderEditTarget } from '../types';
import { clockLabel } from '../../model';
import { dayLabel, timeLabel } from '../leaderModel';
import { EditSheet } from './EditSheet';
import { EditBody } from './EditSteps';
import type { LeaderEditServices } from './editTypes';
import type { SaveQueue } from '../saves/saveQueue';
import { useEditFlow, type Step } from './useEditFlow';

export interface LeaderEditorProps {
  target: LeaderEditTarget;
  context: LeaderEditContext;
  services: LeaderEditServices;
  online: boolean;
  saves?: SaveQueue;
  onDone: () => void;
  /** Fixtures: open on a step, with a search typed. */
  initialStep?: Step;
  initialQuery?: string;
  makeId?: () => string;
}

/** The control a target opens from, found again after the roster has been read afresh. */
function controlFor(target: LeaderEditTarget): HTMLElement | null {
  const buttons = Array.from(document.querySelectorAll<HTMLElement>('button[aria-label]'));
  const label = (b: HTMLElement) => b.getAttribute('aria-label') ?? '';
  if (target.kind === 'cell') {
    const prefix = `Edit ${target.position.name}, ${dayLabel(target.occurrence.date)}, ${target.occurrence.service} ${timeLabel(target.occurrence)}, `;
    return buttons.find((b) => label(b).startsWith(prefix)) ?? null;
  }
  const day = target.kind === 'member-day' ? target.date : target.occurrence.date;
  const person = target.kind === 'member-day' ? target.person.name : target.occupant.name;
  const assign = buttons.find((b) => label(b) === `Assign ${person} on ${dayLabel(day)}`) ?? null;
  if (target.kind === 'member-day') return assign;
  // Only that date and time: another week, or another service time, may hold the same duty.
  const dayGroup = assign?.closest('.v3-lr-day');
  const time = clockLabel(target.occurrence.startTime);
  const prefix = `${target.position.name}, ${target.occurrence.service}${time ? ` ${time}` : ''}, `;
  return buttons.find((b) => dayGroup?.contains(b) && label(b).startsWith(prefix) && label(b).endsWith(`Manage ${person}`)) ?? assign;
}

/**
 * Puts focus back where the leader was: the control that opened the editor, or, when the change took
 * that control away (a removed or moved duty), the one found by its name.
 */
function returnFocus(origin: HTMLElement | null, find: () => HTMLElement | null) {
  if (origin?.isConnected) origin.focus();
  else find()?.focus();
}

/** The picker, the assignee's actions and their review, as one modal on top of the leader views. */
export function LeaderEditor({ target, context, services, online, saves, onDone, initialStep, initialQuery, makeId }: LeaderEditorProps) {
  const opened = useRef({ target, origin: context.origin });
  const flow = useEditFlow({
    target,
    services,
    online,
    saves,
    onDone,
    initialStep,
    initialQuery,
    makeId,
  });
  useEffect(() => {
    const first = opened.current;
    return () => returnFocus(first.origin, () => controlFor(first.target));
  }, []);
  return (
    <EditSheet step={flow.step} title={flow.title} context={flow.context} onClose={flow.close}>
      <EditBody flow={flow} />
    </EditSheet>
  );
}
