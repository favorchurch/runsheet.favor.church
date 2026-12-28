'use client';

import {
  CheckCircleIcon,
  ExclamationCircleIcon,
  ExclamationTriangleIcon,
} from '@heroicons/react/24/outline';
import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import type { ConnectOverrides, HostConfig, HostId } from '@/connect-ai/own/connect-ai';
import { Button } from '@/v3/ui';
import { connectedHostIds, formatAssistantMeta } from './assistantText';
import type { ConnectedAssistant, ConnectedAssistants, EndConnectedAssistantResult } from './connectedAssistants';

/** Optional clock override used by gallery fixtures and tests so rendered dates stay fixed. */
export const AssistantClockContext = createContext<(() => number) | null>(null);

export interface AssistantDotValue {
  config: ConnectOverrides | undefined;
  refresh: () => void;
}

/** Shares the dot state and refresh trigger between AppShell and AccountDialog without widening public props. */
export const AssistantDotContext = createContext<AssistantDotValue | null>(null);

/**
 * Reads connected assistants once after mount (and on refresh) when ownButton is active,
 * keeping the same config object reference while the set of connected built-in hosts is unchanged.
 */
export function useConnectedAssistantsDot(
  enabled: boolean,
  assistants?: ConnectedAssistants,
): AssistantDotValue {
  const active = enabled && Boolean(assistants);
  const [config, setConfig] = useState<ConnectOverrides | undefined>(undefined);
  const assistantsRef = useRef(assistants);
  assistantsRef.current = assistants;
  const activeRef = useRef(active);
  activeRef.current = active;
  const keyRef = useRef('');
  const seqRef = useRef(0);
  const mountedRef = useRef(false);

  const clear = useCallback(() => {
    keyRef.current = '';
    setConfig(undefined);
  }, []);

  const refresh = useCallback(() => {
    const reader = assistantsRef.current;
    if (!activeRef.current || !reader) return;
    const seq = ++seqRef.current;
    void (async () => {
      let answer;
      try {
        answer = await reader.read();
      } catch {
        if (mountedRef.current && seq === seqRef.current) clear();
        return;
      }
      if (!mountedRef.current || seq !== seqRef.current) return;
      if (!answer.ok) {
        clear();
        return;
      }
      const ids = connectedHostIds(answer.assistants);
      const nextKey = ids.join(',');
      if (nextKey === keyRef.current) return;
      if (nextKey === '') {
        clear();
        return;
      }
      let builtInHosts: Record<HostId, HostConfig>;
      try {
        ({ hosts: builtInHosts } = await import('@/connect-ai/own/connect-ai'));
      } catch {
        if (mountedRef.current && seq === seqRef.current) clear();
        return;
      }
      if (!mountedRef.current || seq !== seqRef.current || nextKey === keyRef.current) return;
      const hosts: Partial<Record<HostId, HostConfig>> = {};
      for (const id of ids) {
        hosts[id] = { ...builtInHosts[id], state: 'connected' };
      }
      keyRef.current = nextKey;
      setConfig({ hosts });
    })();
  }, [clear]);

  useEffect(() => {
    mountedRef.current = true;
    if (active) {
      refresh();
    } else {
      seqRef.current += 1;
      clear();
    }
    return () => {
      mountedRef.current = false;
      seqRef.current += 1;
    };
  }, [active, refresh, clear]);

  return { config, refresh };
}

type Phase = 'idle' | 'loading' | 'ready' | 'error';

function assistantLabel(name: string): string {
  return name.trim() || 'Assistant';
}

const OTHER_PERSON_TEXT =
  'Nothing was disconnected. You are now signed in as someone else. Close this sheet and open it again.';

export function ConnectedAssistantsSection({
  open,
  assistants,
  onChanged,
}: {
  open: boolean;
  assistants: ConnectedAssistants;
  onChanged?: () => void;
}) {
  const getNow = useContext(AssistantClockContext) ?? Date.now;
  const [phase, setPhase] = useState<Phase>('idle');
  const [list, setList] = useState<ConnectedAssistant[]>([]);
  const [now, setNow] = useState<number>(getNow);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errId, setErrId] = useState<string | null>(null);
  const [doneName, setDoneName] = useState<string | null>(null);
  const [errWhy, setErrWhy] = useState<'other-person' | null>(null);
  const [person, setPerson] = useState<number | null>(null);

  const assistantsRef = useRef(assistants);
  assistantsRef.current = assistants;
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;
  const getNowRef = useRef(getNow);
  getNowRef.current = getNow;
  const busyIdRef = useRef<string | null>(null);
  const sessionRef = useRef(0);
  const readSeqRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);
  // On the loaded list's heading only, never on the one shown while reading or after a failed read.
  const headingRef = useRef<HTMLHeadingElement>(null);
  const pendingFocusRef = useRef<{ startedWith: Element | null } | null>(null);
  const retryFocusPendingRef = useRef(false);

  // Never a Disconnect button: a second Enter would press it.
  const focusListStart = useCallback(() => {
    (headingRef.current ?? containerRef.current?.closest<HTMLElement>('[role="dialog"]'))?.focus();
  }, []);

  const load = useCallback(() => {
    const session = sessionRef.current;
    const seq = ++readSeqRef.current;
    setPhase('loading');
    void (async () => {
      let answer;
      try {
        answer = await assistantsRef.current.read();
      } catch {
        if (sessionRef.current === session && readSeqRef.current === seq) {
          setPhase('error');
        }
        return;
      }
      if (sessionRef.current !== session || readSeqRef.current !== seq) return;
      if (!answer.ok) {
        setPhase('error');
        return;
      }
      setNow(getNowRef.current());
      setPerson(answer.person);
      setList(answer.assistants);
      setPhase('ready');
    })();
  }, []);

  useEffect(() => {
    sessionRef.current += 1;
    readSeqRef.current += 1;
    busyIdRef.current = null;
    pendingFocusRef.current = null;
    retryFocusPendingRef.current = false;
    setBusyId(null);
    setErrId(null);
    setErrWhy(null);
    setDoneName(null);
    if (!open) {
      setList([]);
      setPerson(null);
      setPhase('idle');
      return;
    }
    load();
    return () => {
      sessionRef.current += 1;
      readSeqRef.current += 1;
      busyIdRef.current = null;
      pendingFocusRef.current = null;
      retryFocusPendingRef.current = false;
    };
  }, [open, load]);

  useEffect(() => {
    if (busyId !== null || pendingFocusRef.current === null) return;
    const { startedWith } = pendingFocusRef.current;
    pendingFocusRef.current = null;
    const container = containerRef.current;
    if (!container) return;
    const active = document.activeElement;
    if (active && active !== document.body && active !== startedWith && !container.contains(active)) {
      return;
    }
    focusListStart();
  }, [list, busyId, focusListStart]);

  useEffect(() => {
    if (phase !== 'ready' && phase !== 'error') return;
    if (!retryFocusPendingRef.current) return;
    retryFocusPendingRef.current = false;
    const container = containerRef.current;
    if (!container) return;
    const active = document.activeElement;
    if (active && active !== document.body && !container.contains(active)) return;
    if (phase === 'error') {
      container.querySelector<HTMLButtonElement>('button[data-assistant-retry]')?.focus();
    } else {
      focusListStart();
    }
  }, [phase, focusListStart]);

  const handleDisconnect = useCallback(async (item: ConnectedAssistant, who: number) => {
    if (busyIdRef.current !== null) return;
    const session = sessionRef.current;
    const startedWith = document.activeElement;
    busyIdRef.current = item.id;
    setBusyId(item.id);
    setErrId(null);
    setErrWhy(null);
    setDoneName(null);
    let answer: EndConnectedAssistantResult;
    try {
      answer = await assistantsRef.current.end(item.id, who);
    } catch {
      answer = { ok: false };
    }
    if (sessionRef.current !== session) {
      if (answer.ok) onChangedRef.current?.();
      return;
    }
    busyIdRef.current = null;
    setBusyId(null);
    if (!answer.ok) {
      setErrId(item.id);
      setErrWhy(answer.why ?? null);
      return;
    }
    pendingFocusRef.current = { startedWith };
    setList((current) => current.filter((entry) => entry.id !== item.id));
    setDoneName(assistantLabel(item.name));
    onChangedRef.current?.();
  }, []);

  const handleRetry = useCallback(() => {
    retryFocusPendingRef.current = true;
    load();
  }, [load]);

  return (
    <div ref={containerRef}>
      <div role="status">
        {doneName !== null ? (
          <div className="v3-note v3-note-ok ai-conn-ok">
            <CheckCircleIcon aria-hidden="true" className="v3-ic" />
            <div>{doneName} disconnected. It can no longer use Runsheet.</div>
          </div>
        ) : null}
      </div>

      {phase === 'loading' ? (
        <section className="ai-conn" aria-busy="true">
          <h3 className="ai-conn-h">Connected assistants</h3>
          <ul className="v3-pg-sk">
            <li>
              <span className="v3-pg-sk-lines">
                <span className="v3-pg-sk-line v3-pg-sk-short" />
                <span className="v3-pg-sk-line" />
              </span>
            </li>
          </ul>
        </section>
      ) : null}

      {phase === 'error' ? (
        <section className="ai-conn">
          <h3 className="ai-conn-h">Connected assistants</h3>
          <p className="v3-err" role="alert">
            <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
            <span>Could not load your assistants.</span>
          </p>
          <Button variant="outline" data-assistant-retry="" onClick={handleRetry}>
            Try again
          </Button>
        </section>
      ) : null}

      {phase === 'ready' && person !== null && list.length > 0 ? (
        <section className="ai-conn">
          <h3 ref={headingRef} tabIndex={-1} className="ai-conn-h">
            Connected assistants
          </h3>
          <ul className="v3-rows">
            {list.map((assistant) => {
              const isBusy = busyId === assistant.id;
              const hasError = errId === assistant.id;
              const label = assistantLabel(assistant.name);
              return (
                <li key={assistant.id}>
                  <div className="v3-row ai-conn-row">
                    <span>
                      <span className="v3-row-t">{assistant.name}</span>
                      {!assistant.checked ? (
                        <span className="v3-tag v3-tag-warn">
                          <ExclamationTriangleIcon aria-hidden="true" className="v3-ic-s" />
                          <span>Not checked by Favor</span>
                        </span>
                      ) : null}
                      <span className="v3-row-m">{formatAssistantMeta(assistant, now)}</span>
                    </span>
                    <Button
                      variant="outline"
                      data-assistant-disconnect=""
                      aria-label={`${isBusy ? 'Disconnecting' : 'Disconnect'} ${label}`}
                      busy={isBusy}
                      busyLabel="Disconnecting"
                      disabled={busyId !== null && !isBusy}
                      onClick={() => void handleDisconnect(assistant, person)}
                    >
                      Disconnect
                    </Button>
                  </div>
                  {hasError ? (
                    <p className="v3-err" role="alert">
                      <ExclamationCircleIcon aria-hidden="true" className="v3-ic-s" />
                      {errWhy === 'other-person' ? (
                        <span>{OTHER_PERSON_TEXT}</span>
                      ) : (
                        <span>Could not disconnect {label}. Try again.</span>
                      )}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
