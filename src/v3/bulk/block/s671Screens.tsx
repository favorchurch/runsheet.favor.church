'use client';

import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCallback, useEffect, useMemo } from 'react';
import type { SaveDraftInput, SaveDraftResult } from '@/lib/v3/plan/draft/types';
import type { ServicePlan } from '@/lib/v3/plan/types';
import { R6Screen, type R6Options } from '@/v3/live-edit/fixtures/screens';
import type { DraftHost } from '@/v3/workspace/cardsDraft/useCardsDraft';
import { ACT, FIXTURE_SONGS } from '@/v3/workspace/fixtures/data';
import { emptyDevice } from '@/v3/workspace/fixtures/saveCancel/screens';

/**
 * The scenes of issue 671, /dev/v3/S671-*: the three services of Sunday 13 December with the made-up data of the
 * design's prototype, each at its own address (?service=2292). 9 AM is full, 11 AM is new from a template and
 * 4 PM has a Kids column and no Main instrument. A scene's state is made by pressing the grid, as a person would;
 * tests use real presses, not these.
 */

export type S671State = 'table' | 'block' | 'copied' | 'scrolled' | 'viewer' | 'menu' | 'cleared' | 'bold' | 'pasted' | 'missing' | 'sections' | 'reordered';

const DAY: Record<string, NonNullable<R6Options['service']>> = { '2291': 'sun9', '2292': 'sun11', '2293': 'sun16' };
const PERSON = { personId: 9, campus: 'MNL' } as const;

/** The fixture's songs with the number ids Rock's songs have. */
const SONGS = Object.fromEntries(
  Object.entries(FIXTURE_SONGS).map(([id, songs]) => [id, songs.map((song) => ({ ...song, id: 910 + Number(String(song.id).replace(/\D/g, '')) }))]),
);
const NO_SONGS = {};
/** The keys the songs are played in, stored for the service (issue 251), as in the design's pictures. */
const PLAYED: Record<string, string> = { [ACT.fastSongs]: 'G', [ACT.slowSongs]: 'D' };

/** Song keys are on, and every activity with a song holds it and the key it is played in. */
const keyed = (plan: ServicePlan): ServicePlan => ({
  ...plan,
  songKeysEnabled: true,
  activities: plan.activities.map((activity) => {
    const song = SONGS[activity.id]?.[0];
    if (!song) return activity;
    const key = PLAYED[activity.id] ?? '';
    return { ...activity, songItemId: song.id, songKeys: key, fields: { ...activity.fields, SONGITEMID: String(song.id), SONGKEYS: key } };
  }),
});

/** 11 AM: activity names and lengths only. */
const fromTemplate = (plan: ServicePlan): ServicePlan => ({
  ...plan,
  songKeysEnabled: true,
  activities: plan.activities.map((activity) => ({
    ...activity,
    detail: '',
    fields: {},
    people: activity.people.map((cell) => ({ ...cell, names: [] })),
    teamNotes: activity.teamNotes.map((note) => ({ ...note, value: '' })),
  })),
});

/** 4 PM: a Kids column, and no Main instrument. */
const withKids = (plan: ServicePlan): ServicePlan => ({
  ...plan,
  columns: [...plan.columns.filter((column) => column.key !== 'MAININSTRUMENT'), { key: 'KIDS', name: 'Kids', kind: 'richText' }],
  activities: plan.activities.map((activity) => ({
    ...activity,
    teamNotes: [...activity.teamNotes.filter((note) => note.key !== 'MAININSTRUMENT'), { key: 'KIDS', label: 'Kids', value: '' }],
  })),
});

/** 4 PM for a landing by key: the team columns stand the other way round, and hold words of their own. */
const reordered = (plan: ServicePlan): ServicePlan => ({
  ...plan,
  columns: [...plan.columns].reverse(),
  activities: plan.activities.map((activity) => ({
    ...activity,
    detail: '<p>4 PM detail</p>',
    teamNotes: activity.teamNotes.map((note) => ({ ...note, value: '4 PM ' + note.label })),
  })),
});

const fourPm = (plan: ServicePlan) => withKids(keyed(plan));
const fourPmReordered = (plan: ServicePlan) => reordered(keyed(plan));

const stored = (input: SaveDraftInput): SaveDraftResult =>
  ({
    status: 'saved',
    saveKey: input.saveKey,
    items: input.fields.map(({ itemId, field }) => ({ target: { kind: 'field', itemId, field }, state: 'stored' })),
    conflicts: [],
    newIds: {},
    changes: [],
  }) as unknown as SaveDraftResult;

/** Cells are `row:column`; rows 5 to 8 are Fast Songs to MC2, columns 0 Activity, 1 Duration, 2 People, 3 Detail. */
interface Scene {
  from: string;
  to: string;
  copy?: true;
  /** Right-click this cell of the block. */
  menu?: string;
  /** A key pressed on the block's first cell: Delete clears it, Ctrl+B makes its words bold. */
  key?: 'Delete' | 'b';
  /** Another service of the day, gone to by its tab after the copy; the block is pasted there, from its own first cell. */
  into?: '11AM' | '4PM';
  /** Where the table is scrolled: a column beside Activity, or its right end. */
  left?: 'detail' | 'end';
  top?: number;
}

/** The states of the design's pictures: from 700 px wide the desktop one, else the phone's. */
function sceneOf(state: Exclude<S671State, 'table' | 'sections' | 'reordered'>, wide: boolean, desktop: boolean): Scene {
  const key = state === 'cleared' ? 'Delete' : state === 'bold' ? 'b' : undefined;
  const into = state === 'pasted' ? '11AM' : state === 'missing' ? '4PM' : undefined;
  // The phone's cleared block starts at the Activity column: a name is kept, so the note is said.
  if (!wide) return { from: state === 'cleared' ? '0:0' : '0:3', to: into ? '2:4' : '2:3', left: 'detail', copy: state === 'copied' || into !== undefined || undefined, into, menu: state === 'viewer' || state === 'menu' ? '1:3' : undefined, key };
  switch (state) {
    case 'menu':
      return desktop ? { from: '5:3', to: '8:5', menu: '6:4', top: 16 } : { from: '5:3', to: '8:4', menu: '6:3' };
    case 'cleared':
      return { from: '5:0', to: '8:3', key, top: 16 };
    case 'bold':
      return { from: '5:3', to: '8:5', key, top: 16 };
    case 'block':
      return { from: '5:2', to: '8:4', top: 16 };
    case 'copied':
      return { from: '5:0', to: '8:4', copy: true, top: 16 };
    case 'scrolled':
      return { from: '5:0', to: '8:6', left: 'end', top: 16 };
    case 'viewer':
      return { from: '5:0', to: '8:3', menu: '6:2' };
    case 'pasted':
      return { from: '5:0', to: '8:4', copy: true, into, top: 16 };
    case 'missing':
      return { from: '5:3', to: '8:5', copy: true, into, top: 16 };
  }
}

/** A press of a scene, and what has to be on the page for it. */
type Step = [ready: () => boolean, act: () => void];
const GIVE_UP_MS = 20_000;

/** Presses the grid into a scene's state, each press as soon as what it needs is on the page. */
function useScene(state: S671State) {
  useEffect(() => {
    if (state === 'table' || state === 'sections' || state === 'reordered') return;
    const desktop = window.innerWidth >= 1200;
    const scene = sceneOf(state, window.innerWidth >= 700, desktop);
    const cell = (at: string) => document.querySelector<HTMLElement>('.v3-bk-grid [data-cell="' + at + '"]');
    const mouse = (at: string, type: string, init: MouseEventInit = {}) => cell(at)?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }));
    const tab = () => [...document.querySelectorAll<HTMLElement>('.v3-day-tab')].find((one) => one.textContent === scene.into);
    const marked = (at: string, attr: string) => () => cell(at)?.hasAttribute(attr) === true;
    // The grid is drawn once its own chunks have loaded. The day's tabs and the fonts come after it and move the table,
    // so a press made before them is undone. Until the draft kept on the device is read the table is locked (its Add
    // activity button is off), and a locked table copies no block.
    const open = () => document.querySelector('.v3-bk-foot button[disabled]') === null;
    const drawn = () => cell(scene.from) !== null && open() && document.querySelector('.v3-day-tab[aria-current="page"]') !== null && document.fonts.status === 'loaded';
    const selected = marked(scene.from, 'data-selected');
    const block = marked(scene.to, 'data-rg');
    const copied = () => cell(scene.from)?.closest('.v3-bk-grid')?.querySelector('[data-cp]') != null;
    const press = (key: string, ctrlKey: boolean) => cell(scene.from)?.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey, bubbles: true, cancelable: true }));
    const { key, menu } = scene;
    // The grid brings a newly selected cell into view a moment after the press. The table is scrolled once it has.
    let shown = false;
    const select = () => {
      const from = cell(scene.from);
      shown = false;
      if (from)
        from.scrollIntoView = (arg) => {
          shown = true;
          Element.prototype.scrollIntoView.call(from, arg);
        };
      mouse(scene.from, 'click');
    };
    /** The other service's table is up once its tab is the open one. */
    const there = () => tab()?.getAttribute('aria-current') === 'page' && drawn();

    const steps: Step[] = [
      [drawn, select],
      [
        selected,
        () => {
          mouse(scene.to, 'mousedown', { shiftKey: true, button: 0 });
          mouse(scene.to, 'click', { shiftKey: true });
        },
      ],
    ];
    if (scene.copy) steps.push([block, () => press('c', true)]);
    if (key) steps.push([block, () => press(key, key === 'b')]);
    if (scene.into) {
      steps.push(
        [copied, () => tab()?.click()],
        [there, select],
        // A paste event with nothing in it pastes what was last copied here: no clipboard of the machine is read.
        [selected, () => cell(scene.from)?.dispatchEvent(new ClipboardEvent('paste', { bubbles: true, cancelable: true, clipboardData: new DataTransfer() }))],
      );
    }
    // A pasted area is the block in the other service, from its first cell.
    const made = scene.into ? marked(scene.from, 'data-rg') : scene.copy ? copied : block;
    steps.push([
      () => made() && shown,
      () => {
        const wrap = document.querySelector<HTMLElement>('.v3-bk-wrap');
        if (!wrap) return;
        const head = (key: string) => wrap.querySelector<HTMLElement>('thead th[data-key="' + key + '"]');
        if (scene.left === 'end') wrap.scrollLeft = wrap.scrollWidth;
        else wrap.scrollLeft = scene.left ? (head('DESCRIPTION')?.offsetLeft ?? 0) - (head('ACTIVITYTITLE')?.offsetWidth ?? 0) : 0;
        // Only the desktop pictures have the header scrolled off a little.
        wrap.scrollTop = desktop ? (scene.top ?? 0) : 0;
      },
    ]);
    if (menu) {
      steps.push([drawn, () => mouse(menu, 'contextmenu')]);
      // Opened by script, the menu's first button would show the focus ring a pointer never draws. A finger's
      // press does show it, as the design's phone pictures do.
      if (window.innerWidth >= 700) steps.push([() => document.activeElement?.closest('.v3-bk-menu') != null, () => (document.activeElement as HTMLElement).blur()]);
    }

    // One step a frame at most, so that the next one sees what the last one drew. A need that never shows is passed
    // over after a while, and the rest of the scene still comes.
    let step = 0;
    let since = performance.now();
    let frame = 0;
    const run = () => {
      const [ready, act] = steps[step];
      if (ready() || performance.now() - since > GIVE_UP_MS) {
        act();
        step += 1;
        since = performance.now();
      }
      if (step < steps.length) frame = window.requestAnimationFrame(run);
    };
    frame = window.requestAnimationFrame(run);
    return () => window.cancelAnimationFrame(frame);
  }, [state]);
}

export function S671Screen({ state }: { state: S671State }) {
  const router = useRouter();
  const path = usePathname();
  const id = useSearchParams().get('service') ?? '2291';
  const href = useCallback((to: number) => `${path}?service=${to}`, [path]);
  const viewer = state === 'viewer';
  // A scene that changes cells keeps nothing on the device: it starts clean on every load.
  const changes = state === 'menu' || state === 'cleared' || state === 'bold' || state === 'pasted' || state === 'missing';
  const draft = useMemo<DraftHost>(() => ({ identity: PERSON, keep: true, device: changes ? emptyDevice() : undefined, send: async (input) => stored(input) }), [changes]);
  useScene(state);
  return (
    <R6Screen
      key={id}
      service={DAY[id] ?? 'sun9'}
      role={viewer ? 'volunteer' : 'planner'}
      clock="before"
      top
      bulk
      compare
      quiet
      // The section scene has no songs.
      reshape={id === '2292' ? fromTemplate : id === '2293' ? (state === 'reordered' ? fourPmReordered : fourPm) : state === 'sections' ? undefined : keyed}
      songs={id === '2292' ? NO_SONGS : SONGS}
      // The section headings of issue 255, for a block that passes over them.
      sections={state === 'sections' ? 'sections' : undefined}
      editing={!viewer}
      draft={viewer ? undefined : draft}
      tabs={{ href, navigate: (to) => router.push(to, { scroll: false }) }}
    />
  );
}
