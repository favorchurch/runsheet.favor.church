'use client';

import { ArrowLeftIcon, PlusIcon, SignalSlashIcon } from '@heroicons/react/24/outline';
import { useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { Button, Spinner } from '@/v3/ui';
import { ViewSelector } from '@/v3/workspace/ViewSelector';
import type { TeamViewId } from '@/v3/workspace/model';
import { compactTime } from './compareModel';
import { CompareTable } from './CompareTable';
import { CompareToggles } from './CompareToggles';
import { compareTargets, serviceParts } from './services';
import type { ServiceActionsApi, ServiceOption } from './types';
import { COMPARE_MAX, compareLabel, useCompareSet } from './useCompareSet';

export { COMPARE_MAX } from './useCompareSet';

function Picker({
  options,
  inCompare,
  status,
  now,
  onPick,
  onClose,
  onRetry,
}: {
  options: ServiceOption[];
  inCompare: ReadonlySet<number>;
  status: 'loading' | 'error' | 'ready';
  now: Date;
  onPick: (option: ServiceOption) => void;
  onClose: () => void;
  onRetry: () => void;
}) {
  const popRef = useRef<HTMLDivElement>(null);
  const items = () => [...(popRef.current?.querySelectorAll<HTMLButtonElement>('.v3-cmp-opt') ?? [])];

  useEffect(() => {
    if (status !== 'ready') return;
    const first = items().find((item) => item.getAttribute('aria-disabled') !== 'true') ?? items()[0];
    first?.focus();
  }, [status]);

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      onClose();
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    const list = items();
    if (list.length === 0) return;
    event.preventDefault();
    const at = list.indexOf(document.activeElement as HTMLButtonElement);
    const next =
      event.key === 'Home' ? 0 : event.key === 'End' ? list.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + list.length) % list.length;
    list[next]?.focus();
  };

  let body: ReactNode;
  if (status === 'loading') {
    body = (
      <p className="v3-cmp-state" role="status">
        <Spinner /> Loading services
      </p>
    );
  } else if (status === 'error') {
    body = (
      <div className="v3-note v3-note-bad" role="alert">
        <div>
          <b>Could not list services.</b> Check your connection and try again.
          <div className="v3-cmp-retry-row">
            <Button onClick={onRetry}>Try again</Button>
          </div>
        </div>
      </div>
    );
  } else if (options.length === 0) {
    body = <p className="v3-cmp-state v3-muted">There is no other service to compare with.</p>;
  } else {
    body = options.map((option) => {
      const on = inCompare.has(option.channelId);
      const parts = serviceParts(option, now, { keepCampus: true });
      return (
        <button
          key={option.channelId}
          type="button"
          role="menuitem"
          className="v3-cmp-opt"
          aria-disabled={on || undefined}
          onClick={() => {
            if (!on) onPick(option);
          }}
        >
          <span>{[parts.title, parts.time, parts.day].filter(Boolean).join(' · ')}</span>
          {on ? <span className="v3-cmp-opt-end">In compare</span> : null}
        </button>
      );
    });
  }

  return (
    <>
      <div className="v3-cmp-scrim" aria-hidden="true" onClick={onClose} />
      <div ref={popRef} className="v3-cmp-pop v3-cmp-pick" role="menu" aria-label="Add a service to compare" onKeyDown={onKeyDown}>
        <div className="v3-cmp-cap">Add a service to compare</div>
        {body}
      </div>
    </>
  );
}


export interface CompareViewProps {
  plan: ServicePlan;
  api: Pick<ServiceActionsApi, 'listServices' | 'loadPlan' | 'loadSong'>;
  now: Date;
  /** The team view the workspace is showing; compare starts on it. */
  view?: TeamViewId;
  offline: boolean;
  onClose: () => void;
  /** Opens another service and leaves compare (column heading link, or an activity's start time). */
  onOpen: (channelId: number, activityId?: number) => void;
  /** Dev fixtures only: services to start with. */
  initial?: { with?: number[] };
}

/**
 * Compare services full screen, from the More menu (issue 300; issue 323 design rev 2): read only,
 * for everyone who can read the runsheets, 1 to 4 services, any day or campus through Add. The same
 * table as the workspace's own compare (issue 303, Rico's compare R4): the whole run, never
 * filtered, only what differs highlighted.
 */
export function CompareView({ plan, api, now, view, offline, onClose, onOpen, initial }: CompareViewProps) {
  const set = useCompareSet({ plan, api, now, offline, initial: initial?.with });
  const [picking, setPicking] = useState(false);
  const [viewId, setViewId] = useState<TeamViewId>(view ?? 'all');
  const [layer, setLayer] = useState<Element | null>(null);
  const addRef = useRef<HTMLDivElement>(null);
  const screenRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    setLayer(document.querySelector('.v3') ?? document.body);
    const root = document.documentElement;
    const previous = root.style.overflow;
    root.style.overflow = 'hidden';
    return () => {
      root.style.overflow = previous;
    };
  }, []);

  // A real modal: everything outside compare is inert while it is open, so Tab and typing can never
  // reach the workspace behind it. Focus moves in on open and goes back to the opener on close.
  useEffect(() => {
    const node = screenRef.current;
    if (!layer || !node) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const made: HTMLElement[] = [];
    for (let el: HTMLElement | null = node; el && el !== document.body; el = el.parentElement) {
      for (const sibling of Array.from(el.parentElement?.children ?? [])) {
        if (sibling === el || !(sibling instanceof HTMLElement) || sibling.inert) continue;
        sibling.inert = true;
        made.push(sibling);
      }
    }
    if (!node.contains(document.activeElement)) node.focus();
    return () => {
      for (const el of made) el.inert = false;
      if (opener && opener.isConnected) opener.focus();
    };
  }, [layer]);

  const focusAdd = () => addRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
  const closePicker = () => {
    setPicking(false);
    focusAdd();
  };
  const open = (channelId: number, activityId?: number) => (channelId === plan.channelId ? onClose() : onOpen(channelId, activityId));

  // Escape leaves compare; a menu or the picker that handled it first marks it handled.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (picking) {
        setPicking(false);
        addRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
      } else onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [picking, onClose]);

  // A click outside the picker closes it.
  useEffect(() => {
    if (!picking) return;
    const onDown = (event: PointerEvent) => {
      if (addRef.current && !addRef.current.contains(event.target as Node)) setPicking(false);
    };
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [picking]);

  const { slots, self, full } = set;
  const n = slots.length;
  const options = compareTargets({ channelId: plan.channelId, name: plan.name }, set.services);
  const pickerStatus = set.listing === 'failed' ? 'error' : set.listing;
  const add = (option: ServiceOption) => {
    setPicking(false);
    set.add(option);
  };
  const baseName = compactTime(self.time);

  const body =
    n === 1 ? (
      <>
        <div className="v3-cmp-strip" role="status">
          <span>
            Pick a service to compare with <b>{[baseName, self.day].filter(Boolean).join(' ')}</b>.
          </span>
        </div>
        <div className="v3-cmp-empty">
          <b>Nothing to compare yet</b>
          <p>Tap a time above to compare it with {baseName}, or use Add for a service on another day or campus.</p>
        </div>
      </>
    ) : (
      <CompareTable slots={slots} self={self} viewId={viewId} songTitle={set.songTitle} onOpen={open} onRetry={set.retry} onRemove={set.remove} editable={plan.canEdit} />
    );

  const screen = (
    <div ref={screenRef} tabIndex={-1} className="v3-cmp" role="dialog" aria-modal="true" aria-label="Compare services">
      <header className="v3-cmp-top">
        <button type="button" className="v3-btn v3-btn-icon" aria-label={'Back to ' + compareLabel(self)} onClick={onClose}>
          <ArrowLeftIcon aria-hidden="true" className="v3-ic" />
        </button>
        <div className="v3-cmp-ttl">
          <h1>Compare services</h1>
          <p>
            {n} of {COMPARE_MAX} services · Read only
          </p>
        </div>
        <div className="v3-cmp-tools">
          <CompareToggles set={set} className="v3-cmp-quick-top" />
          <div className="v3-cmp-add-wrap" ref={addRef}>
            <button
              type="button"
              className="v3-btn v3-cmp-add"
              aria-haspopup="menu"
              aria-expanded={picking}
              disabled={full || offline}
              onClick={() => setPicking((isOpen) => !isOpen)}
            >
              <PlusIcon aria-hidden="true" className="v3-ic" />
              <span>
                Add<span className="v3-cmp-long"> service</span>
              </span>
            </button>
            {picking && !full && !offline ? (
              <Picker
                options={options}
                inCompare={new Set(slots.map((slot) => slot.service.channelId))}
                status={pickerStatus}
                now={now}
                onPick={add}
                onClose={closePicker}
                onRetry={set.retryListing}
              />
            ) : null}
          </div>
        </div>
      </header>
      {offline ? (
        <div className="v3-cmp-alert">
          <div className="v3-note v3-note-warn" role="status">
            <SignalSlashIcon aria-hidden="true" className="v3-ic" />
            <span>
              <b>You are offline.</b> This shows what was already loaded. Adding a service needs a connection.
            </span>
          </div>
        </div>
      ) : null}
      <div className="v3-cmp-body" role="region" tabIndex={0} aria-label="Comparison">
        {body}
      </div>
      <ViewSelector value={viewId} onChange={setViewId} />
    </div>
  );

  return layer ? createPortal(screen, layer) : null;
}
