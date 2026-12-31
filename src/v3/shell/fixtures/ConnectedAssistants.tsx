'use client';

import { useEffect, useMemo, useRef } from 'react';
import { AppShell } from '../AppShell';
import { AssistantClockContext } from '../ConnectedAssistantsSection';
import type { ConnectedAssistant, ConnectedAssistants } from '../connectedAssistants';
import { PageSkeleton } from '../PageSkeleton';
import { useShell } from '../ShellContext';
import type { ShellUser } from '../shellUser';
import '../shell.css';

const USER: ShellUser = {
  name: 'Maria Santos',
  initials: 'MS',
  campus: 'MNL',
  email: 'maria.santos@example.com',
};

const FIXTURE_PERSON = 4201;

// Fixed clock so rendered relative dates stay stable in the gallery.
const FIXED_NOW = new Date(2026, 11, 22, 12, 0, 0).getTime();
const getFixedNow = () => FIXED_NOW;

const localTime = (year: number, month: number, day: number, hour = 9) =>
  new Date(year, month - 1, day, hour, 0, 0).getTime();

const SAMPLE: Record<string, ConnectedAssistant> = {
  claude: {
    id: 'claude',
    name: 'Claude',
    checked: true,
    since: localTime(2026, 12, 12),
    lastUsed: localTime(2026, 12, 22, 10),
  },
  codex: {
    id: 'codex',
    name: 'Codex',
    checked: true,
    since: localTime(2026, 12, 3),
    lastUsed: localTime(2026, 12, 17, 10),
  },
  chatgpt: {
    id: 'chatgpt',
    name: 'ChatGPT',
    checked: true,
    since: localTime(2026, 11, 30),
    lastUsed: localTime(2026, 12, 21, 10),
  },
  cc: {
    id: 'cc',
    name: 'Claude Code',
    checked: true,
    since: localTime(2026, 12, 18),
    lastUsed: localTime(2026, 12, 20, 10),
  },
  pocket: {
    id: 'pocket',
    name: 'Pocket Helper',
    checked: false,
    sendsTo: 'pockethelper.example',
    since: localTime(2026, 12, 20),
    lastUsed: null,
  },
  longu: {
    id: 'longu',
    name: 'Pocket Helper for Ministry Teams, Volunteers and Everyone Else (beta)',
    checked: false,
    sendsTo: 'an app on this computer (127.0.0.1)',
    since: localTime(2026, 11, 2),
    lastUsed: localTime(2026, 11, 10, 10),
  },
};

type Mode = 'normal' | 'loading' | 'busy' | 'done' | 'error' | 'unread' | 'switched';

const HIDE_DEV_BADGE = 'nextjs-portal { display: none !important; }';

function makeFixtureAssistants(ids: readonly string[], mode: Mode): ConnectedAssistants {
  let items = ids.map((id) => ({ ...SAMPLE[id] }));
  let refused = false;
  return {
    read: async () => {
      if (mode === 'loading') return new Promise(() => undefined);
      if (mode === 'unread') return { ok: false };
      return { ok: true, person: FIXTURE_PERSON, assistants: items.map((item) => ({ ...item })) };
    },
    end: async (id: string) => {
      if (mode === 'busy') return new Promise(() => undefined);
      if (mode === 'error') return { ok: false };
      if (mode === 'switched' && !refused) {
        refused = true;
        return { ok: false, why: 'other-person' };
      }
      items = items.filter((item) => item.id !== id);
      return { ok: true };
    },
  };
}

function OpenAccountOnLoad() {
  const openAccount = useShell()?.openAccount;
  useEffect(() => {
    openAccount?.();
  }, [openAccount]);
  return null;
}

/** Triggers Disconnect once on the first loaded row so busy, done, error and switched states open ready to inspect. */
function AutoDisconnectFirst({ enabled }: { enabled: boolean }) {
  const triggeredRef = useRef(false);
  useEffect(() => {
    if (!enabled || triggeredRef.current) return;
    const clickIfReady = () => {
      if (triggeredRef.current) return false;
      const button = document.querySelector<HTMLButtonElement>('[role="dialog"] button[data-assistant-disconnect]');
      if (!button) return false;
      triggeredRef.current = true;
      button.click();
      return true;
    };
    if (clickIfReady()) return;
    const observer = new MutationObserver(() => {
      if (clickIfReady()) observer.disconnect();
    });
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [enabled]);
  return null;
}

function AssistantsFixture({ ids, mode = 'normal' }: { ids: readonly string[]; mode?: Mode }) {
  const assistants = useMemo(() => makeFixtureAssistants(ids, mode), [ids, mode]);
  const autoDisconnect = mode === 'busy' || mode === 'done' || mode === 'error' || mode === 'switched';
  return (
    <AssistantClockContext.Provider value={getFixedNow}>
      <style>{HIDE_DEV_BADGE}</style>
      <AppShell user={USER} rosterCount={2} current="home" ownButton assistants={assistants}>
        <OpenAccountOnLoad />
        <AutoDisconnectFirst enabled={autoDisconnect} />
        <PageSkeleton title="Home" />
      </AppShell>
    </AssistantClockContext.Provider>
  );
}

const ONE = ['claude'] as const;
const TWO = ['claude', 'codex'] as const;
const UNKNOWN = ['claude', 'pocket'] as const;
const MANY = ['claude', 'cc', 'chatgpt', 'codex', 'pocket', 'longu'] as const;
const EMPTY = [] as const;

export function S3One() {
  return <AssistantsFixture ids={ONE} />;
}

export function S3Two() {
  return <AssistantsFixture ids={TWO} />;
}

export function S3Unknown() {
  return <AssistantsFixture ids={UNKNOWN} />;
}

export function S3Many() {
  return <AssistantsFixture ids={MANY} />;
}

export function S3Loading() {
  return <AssistantsFixture ids={EMPTY} mode="loading" />;
}

export function S3Busy() {
  return <AssistantsFixture ids={TWO} mode="busy" />;
}

export function S3Done() {
  return <AssistantsFixture ids={TWO} mode="done" />;
}

export function S3Error() {
  return <AssistantsFixture ids={TWO} mode="error" />;
}

export function S3Switched() {
  return <AssistantsFixture ids={TWO} mode="switched" />;
}

export function S3Unread() {
  return <AssistantsFixture ids={EMPTY} mode="unread" />;
}

export function S3Empty() {
  return <AssistantsFixture ids={EMPTY} />;
}
