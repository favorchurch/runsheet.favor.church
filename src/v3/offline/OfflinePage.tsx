'use client';

import { ArrowPathIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';
import { PageHeader } from '@/v3/shell/PageHeader';
import { Button } from '@/v3/ui';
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

/** The cached runsheet on its own page, editable offline; changes reconcile after the reload. */
function CachedWorkspace({ cached }: { cached: CachedPlan }) {
  const server = useMemo(
    () =>
      createServerBindings({
        channelId: cached.channelId,
        columns: cached.plan.columns,
        refresh: reload,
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
      offline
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

  // The connection coming back (or the server answering again) loads the real page, where offline
  // changes are reconciled. Only a change reloads, so a page that cannot load never loops.
  useEffect(() => {
    if (window.location.pathname === '/offline') return;
    window.addEventListener('online', reload);
    const timer = window.setInterval(() => {
      fetch(window.location.pathname, {
        method: 'HEAD',
        cache: 'no-store',
        credentials: 'same-origin',
      })
        .then((response) => {
          if (response.ok) reload();
        })
        .catch(() => undefined);
    }, RECHECK_MS);
    return () => {
      window.removeEventListener('online', reload);
      window.clearInterval(timer);
    };
  }, []);

  if (state.kind === 'loading') return <div className="v3-off-page" aria-busy="true" />;
  if (state.kind === 'plan') {
    return (
      <div className="v3-off-page">
        <CachedWorkspace cached={state.cached} />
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
