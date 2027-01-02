'use client';

import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { loadActions } from '@/v3/recovery/loadActions';
import { prepareDraftInput } from '@/v3/draft/prepare';
import { UNDO_TOAST_MS } from '@/v3/draft/ui/DiscardedToast';
import { serviceSchedule } from '@/v3/live-edit/lifecycle';
import { prepEvent } from '@/v3/prep/model';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button } from '@/v3/ui';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { sendAsMine } from './deviceTurn';
import { OfflineWorkspace } from './OfflineWorkspace';
import { createServerBindings } from './serverBindings';
import { getOfflineStore } from './store';
import { OfflineStrip } from './Strips';
import { formatConfirmed } from './time';
import type { CachedPlan } from './types';

const SERVICE_PATH = /^\/services\/([1-9]\d{0,8})\/?$/;
const RECHECK_MS = 30_000;

type PageState = { kind: 'loading' } | { kind: 'plan'; cached: CachedPlan } | { kind: 'list'; plans: CachedPlan[] };

function reload() {
  window.location.reload();
}

/**
 * The cached runsheet on its own page, editable offline as a draft. `back`: the connection has returned while
 * that draft is open, so the page stays and its Save works (runsheet 542).
 */
function CachedWorkspace({ cached, back, onDraftChange, onStored }: { cached: CachedPlan; back: boolean; onDraftChange: (open: boolean) => void; onStored: () => void }) {
  const server = useMemo(
    () =>
      createServerBindings({
        channelId: cached.channelId,
        columns: cached.plan.columns,
        refresh: onStored,
      }),
    [cached, onStored],
  );
  // The draft of this runsheet, as on the real page.
  const draft = useMemo<DraftHost>(
    () => ({
      identity: { personId: cached.personId, campus: cached.campus },
      send: async (input) => {
        const { saveDraft } = await loadActions(() => import('@/server-actions/v3/plan/saveDraft'));
        return sendAsMine(() => saveDraft(prepareDraftInput({ columns: cached.plan.columns }, input)));
      },
    }),
    [cached],
  );
  return (
    <OfflineWorkspace
      plan={cached.plan}
      title={cached.title}
      time={cached.time}
      sub={cached.sub}
      songs={cached.songs}
      identity={{ personId: cached.personId, campus: cached.campus }}
      server={server}
      confirmedAt={cached.confirmedAt}
      cachePlan={false}
      offline={!back}
      draft={draft}
      onDraftChange={onDraftChange}
      // Read only here: a change waits for the real page.
      prep={prepEvent(cached.plan.name, serviceSchedule(cached.plan.name))}
    />
  );
}

/**
 * What the service worker shows when a page cannot load (SPEC "Offline and reconciliation", M10):
 * the last confirmed copy of the runsheet that was asked for, with its time, or the runsheets kept
 * on this device. Back online, the real page loads again.
 */
export function OfflinePage() {
  const [state, setState] = useState<PageState>({ kind: 'loading' });
  // Runsheet 542: nothing reloads under an open draft. It waits for Save or Discard.
  const draftOpen = useRef(false);
  const backRef = useRef(false);
  const [back, setBack] = useState(false);
  const comeBack = useCallback(() => {
    if (!draftOpen.current) return reload();
    backRef.current = true;
    setBack(true);
  }, []);
  const reloading = useRef<number>(undefined);
  /** Something was stored this moment: with no draft left there is no Undo of a Discard to wait for. */
  const justStored = useRef(false);
  const onDraftChange = useCallback((open: boolean) => {
    draftOpen.current = open;
    window.clearTimeout(reloading.current);
    // A discarded draft can be brought back while its Undo is offered.
    if (open || !backRef.current) return;
    if (justStored.current) reload();
    else reloading.current = window.setTimeout(reload, UNDO_TOAST_MS);
  }, []);
  /** Stored in Rock: the real page shows it. A Save that kept a part back leaves its draft here, on this page. */
  const onStored = useCallback(() => {
    if (!draftOpen.current) return reload();
    backRef.current = true;
    setBack(true);
    justStored.current = true;
    window.setTimeout(() => {
      justStored.current = false;
    }, 0);
  }, []);
  useEffect(() => () => window.clearTimeout(reloading.current), []);

  useEffect(() => {
    let live = true;
    (async () => {
      const store = await getOfflineStore();
      const personId = await store.currentPersonId();
      const plans = personId === null ? [] : await store.listPlans(personId);
      const match = SERVICE_PATH.exec(window.location.pathname);
      const cached = match ? plans.find((plan) => plan.channelId === Number(match[1])) : undefined;
      if (live) setState(cached ? { kind: 'plan', cached } : { kind: 'list', plans });
    })().catch(() => {
      if (live) setState({ kind: 'list', plans: [] });
    });
    return () => {
      live = false;
    };
  }, []);

  // The connection coming back (or the server answering again) loads the real page. Only a change reloads,
  // so a page that cannot load never loops.
  useEffect(() => {
    if (window.location.pathname === '/offline') return;
    window.addEventListener('online', comeBack);
    const lost = () => {
      backRef.current = false;
      setBack(false);
    };
    window.addEventListener('offline', lost);
    const timer = window.setInterval(() => {
      fetch(window.location.pathname, {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'same-origin',
      })
        .then((response) => {
          if (response.ok) comeBack();
        })
        .catch(() => undefined);
    }, RECHECK_MS);
    return () => {
      window.removeEventListener('online', comeBack);
      window.removeEventListener('offline', lost);
      window.clearInterval(timer);
    };
  }, [comeBack]);

  if (state.kind === 'loading') return <div className="v3-off-page" aria-busy="true" />;
  if (state.kind === 'plan') {
    return (
      <div className="v3-off-page">
        <CachedWorkspace cached={state.cached} back={back} onDraftChange={onDraftChange} onStored={onStored} />
      </div>
    );
  }

  const latest = state.plans[0]?.confirmedAt;
  return (
    <div className="v3-off-page">
      <OfflineStrip confirmedAt={latest} />
      <PageHeader title="Offline" sub="Runsheets kept on this device" />
      {state.plans.length > 0 ? (
        <ul className="v3-off-list" aria-label="Runsheets kept on this device">
          {state.plans.map((plan) => (
            <li key={`${plan.campus}-${plan.channelId}`}>
              <a href={`/services/${plan.channelId}`}>
                <span className="v3-off-list-t">
                  {plan.title}
                  {plan.time ? ` · ${plan.time}` : ''}
                </span>
                <span className="v3-off-list-m">
                  {plan.sub} · Last confirmed {formatConfirmed(plan.confirmedAt)}
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="v3-off-empty">No runsheets are kept on this device yet. Open a runsheet while online to read it offline later.</p>
      )}
      <div className="v3-off-empty">
        <Button icon={<ArrowPathIcon aria-hidden="true" className="v3-ic" />} onClick={reload}>
          Try again
        </Button>
      </div>
    </div>
  );
}
