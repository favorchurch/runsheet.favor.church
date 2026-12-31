"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import '@/v3/editor/editor.css';
import '@/v3/sync/sync.css';
import '@/v3/draft/ui/draft.css';
import { EditingFixtureContext } from '@/v3/editor/useActivityEditing';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
import { DIRECTORY, SONG_LIBRARY } from '@/v3/proto671/data';
import { emptyDevice } from '@/v3/workspace/fixtures/saveCancel/screens';

const DEVICE = emptyDevice();

const HIDE = 'nextjs-portal { display: none !important; }';
const SVC: Record<string, 'sun9' | 'sun11' | 'sun16'> = { '9': 'sun9', '11': 'sun11', '16': 'sun16' };

/** Everything of a Save stored: the mock has no server. */
function stored(input: any) {
  const item = (target: any) => ({ target, state: 'stored' });
  return {
    status: 'saved',
    items: [
      ...input.fields.map((c: any) => item({ kind: 'field', itemId: c.itemId, field: c.field })),
      ...input.newRows.map((row: any) => item({ kind: 'row', clientId: row.clientId })),
      ...input.moves.map((move: any) => item({ kind: 'move', itemId: move.itemId })),
      ...input.deletes.map((gone: any) => item({ kind: 'delete', itemId: gone.itemId })),
    ],
    conflicts: [],
    newIds: Object.fromEntries(input.newRows.map((row: any, index: number) => [row.clientId, 500 + index])),
    changes: [],
    history: { recorded: false, reason: 'unchanged' },
  };
}

const SERVICES = {
  services: {
    searchPeople: async (query: string) => DIRECTORY.filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8),
    searchSongs: async (query: string) => SONG_LIBRARY.filter((s) => s.title.toLowerCase().includes(query.trim().toLowerCase())).slice(0, 8),
  },
};

/** The day's services as issue 670 names them, and the address of each here. */
const ID_TO_SVC: Record<number, string> = { 2291: '9', 2292: '11', 2293: '16' };

function Scene({ svc, viewer, sections, offline }: { svc: string; viewer: boolean; sections: boolean; offline: boolean }) {
  const router = useRouter();
  const path = usePathname();
  // Issue 670's own tabs: each is a link to that service in the same view, and what is typed waits there (keep).
  // A person, so that the draft can wait (issue 670 keeps a draft per person and service). The device copy is a made-up empty one: a reload starts clean.
  const draft = useMemo(() => ({ identity: { personId: 9, campus: 'MNL' }, tabs: null, keep: true, device: DEVICE, send: async (input: any) => stored(input) }), []);
  const tabs = useMemo(() => {
    const href = (to: number) => {
      // The address names the service as the real routes do (?service=2292), so that issue 670 knows a switch from a way out.
      const q = new URLSearchParams(location.search);
      q.delete('svc');
      q.set('service', String(to));
      return path + '?' + q.toString();
    };
    return { href, navigate: (to: string) => router.push(to, { scroll: false }) };
  }, [path, router]);
  return (
    <EditingFixtureContext.Provider value={SERVICES as any}>
      <style>{HIDE}</style>
      <R6Screen service={SVC[svc] ?? 'sun9'} role={viewer ? 'volunteer' : 'planner'} editing={!viewer} bulk clock="before" compare={!sections} sections={sections ? 'sections' : undefined} offline={offline || undefined} draft={viewer ? undefined : (draft as any)} tabs={tabs} />
    </EditingFixtureContext.Provider>
  );
}

function Routed() {
  const q = useSearchParams();
  const svc = q.get('svc') ?? ID_TO_SVC[Number(q.get('service'))] ?? null;
  if (!svc) return <Index />;
  return <Scene key={svc + (q.get('role') ?? '') + (q.get('sections') ?? '') + (q.get('offline') ?? '')} svc={svc} viewer={q.get('role') === 'viewer'} sections={q.get('sections') === '1'} offline={q.get('offline') === '1'} />;
}

export default function Page() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  if (!ready) return null;
  return (
    <Suspense fallback={null}>
      <Routed />
    </Suspense>
  );
}

const SAMPLE = [
  ['12', 'Ana Lopez, Carlo Mendoza', 'Opening set, no intro'],
  ['4', 'Sam R.', 'Welcome and prayer'],
  ['18', 'Hannah Lim, Ana Lopez', 'Two songs, then pads under'],
];
const JOURNEYS: Array<[string, string, string]> = [
  ['1. Copy a block from 9AM to 11AM', 'svc=9', 'Drag from Fast Songs to MC2, Main instrument. Ctrl or Cmd+C. Press the 11AM tab. Click Fast Songs. Ctrl or Cmd+V. People and both songs with their key arrive. Ctrl or Cmd+Z takes it all back.'],
  ['2. Paste from a spreadsheet, one name not clear', 'svc=9', 'Copy the three sample rows below. Click the Duration of Fast Songs. Paste. Choose who Sam R. is. Save waits until you do.'],
  ['3. Clear a block and undo', 'svc=9', 'Drag from Fast Songs (Activity) to MC2 (Detail). Delete. Names stay. Ctrl or Cmd+Z.'],
  ['4. Format a block', 'svc=9', 'Drag over Detail to LED / Live screens. Ctrl or Cmd+B, or right-click for every text tool. One Undo.'],
  ['5. Format two words in the last row', 'svc=9', 'Double-click Detail of Wrap-up. Select "Christmas Eve". The small bar appears beside the words.'],
  ['6. Attach a link the same way', 'svc=9', 'With words selected, press the link button in the small bar. Paste a link, then Enter.'],
  ['7. Someone who may only read copies a block', 'svc=9&role=viewer', 'Drag, then Ctrl or Cmd+C or right-click, Copy. Nothing else is offered.'],
  ['8. Paste into a service with other columns', 'svc=9', 'Copy Detail to LED / Live screens in 9AM. Press the 4PM tab (no Main instrument). Click a Detail cell. Paste. It says what was left out.'],
];
const STATES: Array<[string, string]> = [
  ['Phone, keyboard up (made-up keyboard)', 'svc=9&kb=291'],
  ['Touch on a wide screen: corner dots, tools in the cell bar', 'svc=9&touch=1'],
  ['Section headings in the table', 'svc=9&sections=1'],
  ['Offline: pasted names wait', 'svc=9&offline=1'],
  ['Smallest text', 'svc=9&size=-3'],
  ['Largest text', 'svc=9&size=3'],
];

function Index() {
  const copy = () => {
    const tsv = SAMPLE.map((row) => row.join('\t')).join('\n');
    void navigator.clipboard?.writeText(tsv);
  };
  return (
    <main className="review">
      <h1>Runsheet 671 · select many cells, format while typing · R2</h1>
      <p>The real table with the design on top, on the branch of issue 670 (service tabs, dark top bars). Made-up people and services. Nothing is saved anywhere.</p>
      <p>
        9AM, 11AM and 4PM above the table are the tabs of issue 670: they switch the service, and what you typed waits there. 11AM is new from a template, and 4PM has no Main instrument column.
      </p>
      <h2>Journeys</h2>
      <ul>
        {JOURNEYS.map(([name, query, how]) => (
          <li key={name}>
            <span>
              <b>{name}</b>
              <br />
              {how}
            </span>
            <a href={'?' + query}>Open</a>
          </li>
        ))}
      </ul>
      <h2>Sample spreadsheet rows for journey 2</h2>
      <p>Select the three rows and copy them, or press the button. They are Duration, People and Detail.</p>
      <table className="review-sheet">
        <tbody>
          {SAMPLE.map((row) => (
            <tr key={row[0]}>
              {row.map((cell) => (
                <td key={cell}>{cell}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p>
        <button type="button" className="v3-btn" onClick={copy}>
          Copy the sample rows
        </button>
      </p>
      <h2>States</h2>
      <ul>
        {STATES.map(([name, query]) => (
          <li key={name}>
            <span>{name}</span>
            <a href={'?' + query}>Open</a>
            <a href={'?' + query + '&role=viewer'}>View only</a>
          </li>
        ))}
        <li>
          <span>The app as it is today, without the design</span>
          <a href="?svc=9&base=1">Open</a>
        </li>
      </ul>
    </main>
  );
}
