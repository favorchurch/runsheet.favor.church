'use client';

import { useEffect, useMemo, useState } from 'react';
import '@/v3/actions/actions.css';
import { ServiceActionsHost } from '@/v3/actions/ServiceActions';
import { FIXTURE_NOW, SERVICES, fixtureServiceApi, laterPlan, sourcePlan } from '@/v3/actions/fixtures/data';
import type { ServiceActionsApi } from '@/v3/actions/types';
import { useCompareSet } from '@/v3/actions/useCompareSet';
import '@/v3/bulk/bulk.css';
import '@/v3/editor/editor.css';
import { useActivityEditing } from '@/v3/editor/useActivityEditing';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import { SyncChip } from '@/v3/sync/SyncChip';
import '@/v3/sync/sync.css';
import '../workspace.css';
import { ServiceWorkspace } from '../ServiceWorkspace';
import { ACT, FIXTURE_SONGS, fixtureChanges } from './data';
import { memoryRock } from './memoryRock';

/**
 * Issue 307 renders for /dev/v3/[render]: Sunday 9:00 AM, editing on, on an in-memory Rock. The
 * Timeline render opens after one real edit, so Undo is on as in the stamped captures. The toggles render has three
 * other services of the day to compare with, none pressed.
 */

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };
const EVENING = { channelId: 2294, name: 'MNL Sunday Service // December 13, 2026 // 6:30PM', time: '6:30PM' };

/** The action fixtures' services plus a fourth one that day, so there are three toggles. */
function fourServices(): ServiceActionsApi {
  const base = fixtureServiceApi();
  return {
    ...base,
    listServices: async () => ({ success: true, services: [...SERVICES, EVENING] }),
    loadPlan: async (channelId) =>
      channelId === EVENING.channelId ? { success: true, plan: laterPlan(channelId, EVENING.name) } : base.loadPlan(channelId),
  };
}

/** Short enough that the whole edit is over within a second of load, before a capture of the render. */
const STEP_MS = 50;

/** One change to a team note, made as a person would: a collapsed row does not show the note's text. */
function useOneEdit(on: boolean) {
  useEffect(() => {
    if (!on) return;
    const row = () => document.querySelector<HTMLElement>(`[data-flip="a${ACT.doorsOpen}"]`);
    const button = (name: string, within: ParentNode | null) =>
      [...(within?.querySelectorAll<HTMLElement>('button') ?? [])].find((b) => b.textContent?.trim() === name);
    const toggle = () => row()?.querySelector<HTMLElement>('button[aria-expanded]');
    // Each step is tried until what it needs is on screen.
    const steps: Array<() => boolean> = [
      () => {
        const open = toggle();
        open?.click();
        return Boolean(open);
      },
      () => {
        const edit = button('Edit', row());
        edit?.click();
        return Boolean(edit);
      },
      () => {
        const note = document.querySelector<HTMLElement>('[role="textbox"][aria-label="Lighting"]');
        if (!note) return false;
        note.focus();
        document.execCommand('selectAll');
        document.execCommand('insertText', false, 'Warm wash, house 75%');
        return true;
      },
      () => {
        const done = button('Done', document);
        done?.click();
        return Boolean(done);
      },
      () => {
        toggle()?.click();
        return true;
      },
      // The editor hands focus back to the row once it has closed: wait for that, then drop it for a few ticks, so the render has no focus ring.
      () => {
        if (document.querySelector('[role="textbox"][aria-label="Lighting"]')) return false;
        (document.activeElement as HTMLElement | null)?.blur();
        window.scrollTo(0, 0);
        quiet += 1;
        return quiet === 6;
      },
    ];
    let next = 0;
    let quiet = 0;
    const timer = window.setInterval(() => {
      if (next < steps.length && steps[next]()) next += 1;
      if (next === steps.length) window.clearInterval(timer);
    }, STEP_MS);
    return () => window.clearInterval(timer);
  }, [on]);
}

function Workspace({ toggles }: { toggles: boolean }) {
  const plan = useMemo(() => sourcePlan(true), []);
  const rock = useMemo(() => memoryRock(plan), [plan]);
  const api = useMemo(() => fourServices(), []);
  const compare = useCompareSet({ plan, api, now: FIXTURE_NOW, offline: false });
  const editing = useActivityEditing({ plan, save: rock.save, songs: FIXTURE_SONGS, savedAt: '9:46 AM' });
  const [seen, setSeen] = useState(false);
  useOneEdit(!toggles);

  return (
    <ServiceActionsHost
      plan={plan}
      api={api}
      time="9:00 AM"
      savedAt="9:46 AM"
      now={FIXTURE_NOW}
      origin="https://runsheet.favor.church"
      offline={false}
      navigate={() => undefined}
    >
      {(parts) => (
        <ServiceWorkspace
          plan={plan}
          title="Sunday Service"
          time="9:00 AM"
          date="Sun 13 Dec"
          sub="Manila · Main Auditorium"
          savedAt="9:46 AM"
          songs={FIXTURE_SONGS}
          actions={rock.actions}
          offline={false}
          {...editing}
          // The stamped pictures' time: the opening edit would otherwise stamp the chip with the real clock.
          sync={<SyncChip summary={{ kind: 'saved', at: null }} savedAt="9:46 AM" onRetry={() => undefined} />}
          entry="link"
          compare={toggles ? compare : undefined}
          changes={seen ? undefined : fixtureChanges(() => setSeen(true))}
          moreItems={parts.moreItems}
        />
      )}
    </ServiceActionsHost>
  );
}

export function R307Screen({ toggles = false }: { toggles?: boolean }) {
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <Workspace toggles={toggles} />
    </AppShell>
  );
}
