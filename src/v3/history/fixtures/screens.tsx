'use client';

import { ClockIcon } from '@heroicons/react/24/outline';
import { useEffect, useMemo, useState } from 'react';
import { AppShell } from '@/v3/shell/AppShell';
import '@/v3/shell/shell.css';
import type { MenuItem } from '@/v3/ui';
import { ServiceWorkspace } from '@/v3/workspace/ServiceWorkspace';
import { ACT, FIXTURE_SONGS, ROLE_OPTIONS, fixtureActions, fixtureChanges, fixturePlan } from '@/v3/workspace/fixtures/data';
import '@/v3/workspace/workspace.css';
import { VersionHistory } from '../VersionHistory';
import type { HistoryClient } from '../types';
import { HISTORY_ENTRIES, HISTORY_NOW, HISTORY_TIME_ZONE, LONG_TITLES, RAW_HISTORY_ENTRIES, fixtureHistoryClient, resultHistoryClient, type RestoreOutcome } from './data';

const MARA = { name: 'Mara Santos', initials: 'MS', campus: 'Manila', email: 'mara.santos@example.org' };

/**
 * Opens the sheet once Next's app router has marked the history entry (`__NA`). An open sheet pushes a
 * history entry: pushed earlier it carries no mark, and going back onto it after the confirm dialog
 * closes makes Next reload the page, so the restore would start over without end. It looks on a timer,
 * never at once: at mount the router has not yet patched pushState to keep the mark.
 */
function useOpenOnceRouted(setOpen: ((open: boolean) => void) | null) {
  useEffect(() => {
    if (!setOpen) return;
    const timer = setInterval(() => {
      if (!window.history.state?.__NA) return;
      clearInterval(timer);
      setOpen(true);
    }, 50);
    return () => clearInterval(timer);
  }, [setOpen]);
}

/** D10 and M40 "Version history": the planner's workspace with the history dialog open. */
export function D10VersionHistory({ raw = false, history, titles, initiallyOpen = false }: { raw?: boolean; history?: HistoryClient; titles?: Record<number, string>; initiallyOpen?: boolean } = {}) {
  const plan = useMemo(() => fixturePlan({ canEdit: true }), []);
  const actions = useMemo(() => fixtureActions(plan), [plan]);
  // `titles` renames activities for the sheet only: the workspace behind it stays as it is.
  const historyPlan = useMemo(
    () => (titles ? { ...plan, activities: plan.activities.map((a) => ({ ...a, titleText: titles[a.id] ?? a.titleText })) } : plan),
    [plan, titles],
  );
  const client = useMemo(() => history ?? fixtureHistoryClient(raw ? RAW_HISTORY_ENTRIES : undefined), [raw, history]);
  // The result renders (`history`) start closed, see useOpenOnceRouted. D10, D10-raw and M40 start open.
  const [open, setOpen] = useState(!history || initiallyOpen);
  useOpenOnceRouted(history ? setOpen : null);
  const [seen, setSeen] = useState(false);
  const moreItems = useMemo<MenuItem[]>(
    () => [{ id: 'history', label: 'Version history', icon: <ClockIcon aria-hidden="true" className="v3-ic" />, onSelect: () => setOpen(true) }],
    [],
  );
  return (
    <AppShell user={MARA} rosterCount={1} current="services">
      <ServiceWorkspace
        plan={plan}
        title="Sunday Service"
        time="9:00 AM"
        sub="Sun 13 Dec · Manila · Main Auditorium"
        campus="Manila"
        savedAt="9:46 AM"
        songs={FIXTURE_SONGS}
        actions={actions}
        changes={seen ? undefined : fixtureChanges(() => setSeen(true))}
        moreItems={moreItems}
        roleOptions={ROLE_OPTIONS}
      />
      <VersionHistory
        open={open}
        onClose={() => setOpen(false)}
        plan={historyPlan}
        client={client}
        now={HISTORY_NOW}
        timeZone={HISTORY_TIME_ZONE}
      />
    </AppShell>
  );
}

export function SongKeyHistory() {
  const entry = { ...HISTORY_ENTRIES[0], itemId: ACT.fastSongs, fieldKey: 'SONGKEYS', summary: 'Updated SONGKEYS on "Morning Lantern"', beforeValue: 'E', afterValue: 'Bb-B' };
  return <D10VersionHistory history={fixtureHistoryClient([entry, HISTORY_ENTRIES[HISTORY_ENTRIES.length - 1]])} titles={{ [ACT.fastSongs]: 'Morning Lantern' }} initiallyOpen />;
}

/** Runsheet#357: entries stored with database keys and HTML, shown readably. */
export function D10RawHistory() {
  return <D10VersionHistory raw />;
}

/**
 * Restores the oldest version by pressing the sheet's own two buttons, and marks the page
 * (`data-history-ready`) once the result shows.
 */
function useRestoreOldest() {
  useEffect(() => {
    const root = document.documentElement;
    const buttons = () => Array.from(document.querySelectorAll<HTMLButtonElement>('button'));
    let asked = false;
    let confirmed = false;
    const timer = setInterval(() => {
      if (!asked) {
        const oldest = buttons().filter((b) => b.textContent?.startsWith('Restore the version from')).pop();
        oldest?.click();
        asked = Boolean(oldest);
      } else if (!confirmed) {
        const confirm = buttons().find((b) => b.textContent === 'Restore version' && !b.disabled);
        confirm?.click();
        confirmed = Boolean(confirm);
      } else if (document.querySelector('[aria-label="Restore result"] p')) {
        root.setAttribute('data-history-ready', '');
        clearInterval(timer);
      }
    }, 50);
    return () => {
      clearInterval(timer);
      root.removeAttribute('data-history-ready');
    };
  }, []);
}

function RestoreResultRender({ result }: { result: RestoreOutcome }) {
  const history = useMemo(() => resultHistoryClient(result), [result]);
  useRestoreOldest();
  return <D10VersionHistory history={history} titles={result === 'long' ? LONG_TITLES : undefined} />;
}

/** The result of a restore with one refused field, one changed by someone else and two activities back. */
export function D10PartlyRestored() {
  return <RestoreResultRender result="partly" />;
}

/** The result of a restore that stopped early. */
export function D10StoppedRestore() {
  return <RestoreResultRender result="stopped" />;
}

/** The result of a restore that wrote every field and brought two deleted activities back. */
export function D10AllRestored() {
  return <RestoreResultRender result="restored" />;
}

/** The result of a restore that wrote every field, with nothing to bring back. */
export function D10FieldsRestored() {
  return <RestoreResultRender result="fields" />;
}

/** The result of a restore with seven refused fields on activities with long titles. */
export function D10LongRestore() {
  return <RestoreResultRender result="long" />;
}
