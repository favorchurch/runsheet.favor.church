'use client';

import { useEffect, useRef } from 'react';
import type { LeaderEditContext, LeaderEditTarget } from '../types';
import { dayLabel, timeLabel } from '../leaderModel';
import { EditSheet } from './EditSheet';
import { EditBody } from './EditSteps';
import type { LeaderEditServices } from './editTypes';
import { useEditFlow, type EditDone, type Step } from './useEditFlow';

export interface LeaderEditorProps {
  target: LeaderEditTarget;
  context: LeaderEditContext;
  services: LeaderEditServices;
  online: boolean;
  onDone: (done: EditDone) => void;
  /** Fixtures: open on a step, with a search typed. */
  initialStep?: Step;
  initialQuery?: string;
  makeId?: () => string;
}

/** The control a target opens from, found again after the roster has been read afresh. */
export function controlFor(target: LeaderEditTarget): HTMLElement | null {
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
  const prefix = `${target.position.name}, ${target.occurrence.service}`;
  return buttons.find((b) => label(b).startsWith(prefix) && label(b).endsWith(`Manage ${person}`)) ?? assign;
}

/**
 * Puts focus back where the leader was. A confirmed change reads the roster again, so the control may
 * not exist yet: wait for it, and give up as soon as focus has gone somewhere on purpose.
 */
function returnFocus(origin: HTMLElement | null, find: () => HTMLElement | null) {
  if (origin?.isConnected) {
    origin.focus();
    return;
  }
  const nowhere = () => !document.activeElement || document.activeElement === document.body;
  const attempt = (): boolean => {
    if (!nowhere()) return true;
    const el = find();
    el?.focus();
    return Boolean(el);
  };
  if (attempt()) return;
  const observer = new MutationObserver(() => attempt() && observer.disconnect());
  observer.observe(document.body, { childList: true, subtree: true });
  setTimeout(() => observer.disconnect(), 10_000);
}

/** The picker, the assignee's actions and their review, as one modal on top of the leader views. */
export function LeaderEditor({ target, context, services, online, onDone, initialStep, initialQuery, makeId }: LeaderEditorProps) {
  const flow = useEditFlow({
    target,
    services,
    online,
    onDone,
    initialStep,
    initialQuery,
    makeId,
  });
  const opened = useRef({ target, origin: context.origin });
  useEffect(() => {
    const { target: t, origin } = opened.current;
    return () => returnFocus(origin, () => controlFor(t));
  }, []);
  return (
    <EditSheet title={flow.title} context={flow.context} busy={flow.busy} onClose={flow.close}>
      <EditBody flow={flow} />
    </EditSheet>
  );
}
