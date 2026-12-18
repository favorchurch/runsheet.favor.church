'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Toast } from '@/v3/ui';
import { useOnline } from '../useOnline';
import { LeaderEditor } from './edit/LeaderEditor';
import type { LeaderEditServices } from './edit/editTypes';
import type { EditDone, Step } from './edit/useEditFlow';
import type { LeaderEditContext, LeaderEditTarget, OnLeaderEdit } from './types';

/** How long the confirmation stays on screen. */
const TOAST_MS = 4000;

interface Open {
  target: LeaderEditTarget;
  context: LeaderEditContext;
  /** A new editor for every tap: nothing carries over from the last one. */
  key: number;
}

export interface UseLeaderEditing {
  /** Wire this to the Roster screen's `leader.onEdit`. */
  onEdit: OnLeaderEdit;
  /** Render this beside the screen: the editor and the toast after a confirmed change. */
  sheet: ReactNode;
}

/**
 * Leader editing on top of the Team grid and Member schedule: a tap on a cell, a duty or Assign
 * opens the editor. A confirmed change reads the team grid again through the views' own reload, so
 * both views show what Rock now holds.
 */
export function useLeaderEditing({
  services,
  online: pinned,
  initial,
}: {
  services: LeaderEditServices;
  /** Fixtures: pin online or offline. */
  online?: boolean;
  /** Fixtures: open on a target and step. */
  initial?: { target: LeaderEditTarget; step?: Step; query?: string };
}): UseLeaderEditing {
  const online = useOnline(pinned);
  const serial = useRef(1);
  const [open, setOpen] = useState<Open | null>(() =>
    initial
      ? {
          target: initial.target,
          context: { origin: null, reload: () => undefined },
          key: 0,
        }
      : null,
  );
  const [toast, setToast] = useState<{ text: string; key: number } | null>(null);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), TOAST_MS);
    return () => clearTimeout(timer);
  }, [toast]);

  const onEdit = useCallback<OnLeaderEdit>((target, context) => {
    setToast(null);
    setOpen({ target, context, key: serial.current++ });
  }, []);

  const done = useCallback(
    ({ reload, message }: EditDone) => {
      if (reload) open?.context.reload();
      setOpen(null);
      if (message) setToast({ text: message, key: serial.current++ });
    },
    [open],
  );

  const sheet = (
    <>
      {open ? (
        <LeaderEditor
          key={open.key}
          target={open.target}
          context={open.context}
          services={services}
          online={online}
          onDone={done}
          initialStep={open.key === 0 ? initial?.step : undefined}
          initialQuery={open.key === 0 ? initial?.query : undefined}
        />
      ) : null}
      {toast ? <Toast key={toast.key}>{toast.text}</Toast> : null}
    </>
  );
  return { onEdit, sheet };
}
