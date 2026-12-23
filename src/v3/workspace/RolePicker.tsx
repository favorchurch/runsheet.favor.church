'use client';

import { ArrowTopRightOnSquareIcon, ChevronDownIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { cx, getTabbable, Spinner } from '@/v3/ui';
import { useOverlayHistory } from '@/v3/ui/overlayHistory';
import { enterPanel, enterPopover, enterScrim, exitPanel, exitPopover, ghostOut, isWideViewport, uiMotion } from '@/v3/ui/uiMotion';
import { isRoleFilled } from './model';
import { KeyRoleSourceContext, NO_KEY_ROLE_SOURCE, localKeyRoleSource, splitNames } from './rolePicker/source';
import { useRolePicker, type OnRoleSaved, type RolePerson } from './rolePicker/useRolePicker';
import { RoleFace, RoleNames, rolePeople } from './RoleNames';

const GAP = 4;
/** The stamped picker sits closer to its cell when it opens above. */
const GAP_ABOVE = 2;
const EDGE = 8;
const MIN_HEIGHT = 160;
const SHEET_SHARE = 0.58;

export interface RolePickerProps {
  role: PlanKeyRole;
  /** cell: a whole roster cell opens it. inline: the underlined name in the Timeline's Key roles. */
  variant: 'cell' | 'inline';
  /** The role's names after a change was saved. */
  onChange: OnRoleSaved;
  /** A fixed team, changed in the browser only, when no KeyRoleSourceContext is given (fixtures). */
  options?: readonly string[];
}

/** Under the cell, or above it when there is more room there; always inside the visible page. */
function placePopover(pop: HTMLElement, trigger: HTMLElement) {
  const view = window.visualViewport;
  const viewTop = view?.offsetTop ?? 0;
  const viewLeft = view?.offsetLeft ?? 0;
  const bottom = viewTop + (view?.height ?? window.innerHeight);
  const right = viewLeft + (view?.width ?? window.innerWidth);
  const cell = trigger.getBoundingClientRect();
  const height = pop.scrollHeight + pop.offsetHeight - pop.clientHeight;
  const below = bottom - cell.bottom - GAP - EDGE;
  const above = cell.top - viewTop - GAP_ABOVE - EDGE;
  const up = height > below && above > below;
  const room = Math.max(MIN_HEIGHT, up ? above : below);
  const shown = Math.min(height, room);
  const top = up ? cell.top - GAP_ABOVE - shown : cell.bottom + GAP;
  pop.style.maxHeight = `${room}px`;
  pop.style.top = `${Math.max(viewTop + EDGE, Math.min(top, bottom - EDGE - shown))}px`;
  pop.style.left = `${Math.max(viewLeft + EDGE, Math.min(cell.left, right - EDGE - pop.offsetWidth))}px`;
  pop.style.transformOrigin = up ? 'bottom left' : 'top left';
}

/** On the bottom edge, or on top of the on-screen keyboard. */
function placeSheet(sheet: HTMLElement) {
  const view = window.visualViewport;
  const height = view?.height ?? window.innerHeight;
  const keyboard = view ? Math.max(0, window.innerHeight - view.height - view.offsetTop) : 0;
  sheet.style.bottom = `${keyboard}px`;
  sheet.style.maxHeight = `${Math.min(window.innerHeight * SHEET_SHARE, height - EDGE)}px`;
}

/**
 * Who is on one key role (issue 301): a chip per person, one field and the role's own Rock team. Each
 * add or remove saves at once, so there is nothing to confirm; a click outside, Escape or Back closes it.
 * A popover from 600px, a bottom sheet under that.
 */
export function RolePicker({ role, variant, onChange, options }: RolePickerProps) {
  const given = useContext(KeyRoleSourceContext);
  const local = useMemo(() => (options ? localKeyRoleSource(options, role.value) : NO_KEY_ROLE_SOURCE), [options, role.value]);
  const [open, setOpen] = useState(false);
  const [wide, setWide] = useState(true);
  const [layer, setLayer] = useState<Element | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrimRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const picker = useRolePicker({ role, open, source: given ?? local, onSaved: onChange });
  const { team, typed, people, matches, typedName, query, save } = picker;
  /** Until Rock answers the chips are bare names: the plan already says who some of them are. */
  const known = rolePeople(role);
  // By place in the list: two people on a role can share a name.
  const faceOf = (person: RolePerson, index: number) => (person.personId === undefined && known[index]?.name === person.name ? known[index] : person);

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus({ preventScroll: true });
  };
  const closeRef = useRef(close);
  closeRef.current = close;
  useOverlayHistory(open, () => closeRef.current());

  const show = () => {
    setWide(isWideViewport());
    setLayer(triggerRef.current?.closest('.v3') ?? document.body);
    setOpen(true);
  };

  // The content changes height as people and matches come and go, so it is placed after every render.
  const place = () => {
    const panel = panelRef.current;
    if (!panel) return;
    if (!wide) placeSheet(panel);
    else if (triggerRef.current) placePopover(panel, triggerRef.current);
  };
  const placeRef = useRef(place);
  placeRef.current = place;
  useLayoutEffect(() => {
    if (open) placeRef.current();
  });

  useLayoutEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const enter = wide ? enterPopover(uiMotion, panel) : enterPanel(uiMotion, 'sheet', panel);
    const scrim = enterScrim(uiMotion, scrimRef.current);
    inputRef.current?.focus({ preventScroll: true });
    return () => {
      enter.cancel();
      scrim.cancel();
    };
  }, [open, wide]);

  // React has removed the panel by the time this cleanup runs: a copy plays the exit.
  useEffect(() => {
    const panel = panelRef.current;
    if (!open || !panel) return;
    const host = panel.parentElement;
    return () => {
      if (panel.isConnected) return;
      ghostOut(panel, host, (ghost) => (wide ? exitPopover(uiMotion, ghost) : exitPanel(uiMotion, 'sheet', ghost)));
    };
  }, [open, wide]);

  useEffect(() => {
    if (!open) return;
    const inside = (target: EventTarget | null) =>
      target instanceof Node && Boolean(panelRef.current?.contains(target) || triggerRef.current?.contains(target) || scrimRef.current?.contains(target));
    const onMouseDown = (event: MouseEvent) => {
      if (inside(event.target)) return;
      setOpen(false);
      // The press may move focus to another control; only when it does not, focus goes back to the cell.
      window.setTimeout(() => {
        const active = document.activeElement;
        if (!active || active === document.body) triggerRef.current?.focus({ preventScroll: true });
      }, 0);
    };
    // Capture: one Escape closes the picker and nothing under it.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        closeRef.current();
        return;
      }
      const panel = panelRef.current;
      if (event.key !== 'Tab' || !panel) return;
      const stops = getTabbable(panel);
      const active = document.activeElement;
      const edge = event.shiftKey ? stops[0] : stops[stops.length - 1];
      if (active !== edge && panel.contains(active)) return;
      event.preventDefault();
      (event.shiftKey ? stops[stops.length - 1] : stops[0])?.focus();
    };
    const onMove = () => placeRef.current();
    const onResize = () => {
      // The Timeline shows a role in its column or in its disclosure by width: the cell may be gone.
      if (triggerRef.current?.getClientRects().length === 0) {
        setOpen(false);
        return;
      }
      setWide(isWideViewport());
      onMove();
    };
    const view = window.visualViewport;
    document.addEventListener('mousedown', onMouseDown);
    document.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onMove, true);
    view?.addEventListener('resize', onMove);
    view?.addEventListener('scroll', onMove);
    return () => {
      document.removeEventListener('mousedown', onMouseDown);
      document.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('scroll', onMove, true);
      view?.removeEventListener('resize', onMove);
      view?.removeEventListener('scroll', onMove);
    };
  }, [open]);

  /** The pressed chip, row or Undo goes away with the change, so focus waits in the field. */
  const then = (change: () => void) => () => {
    change();
    inputRef.current?.focus({ preventScroll: true });
  };
  const top: RolePerson | undefined = matches[0] ?? (typedName ? { name: typedName } : undefined);
  const onFieldKey = (event: ReactKeyboardEvent) => {
    if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
    event.preventDefault();
    // An empty field has no top match: a second Enter does not add the next person.
    if (query.trim() && top) picker.add(top);
  };

  const saving = save.status === 'saving';
  const filled = isRoleFilled(role);
  const value = filled ? splitNames(role.value).join(', ') : 'Unfilled';
  const trigger = {
    ref: triggerRef,
    type: 'button' as const,
    'aria-label': `${role.role}: ${value}. Change`,
    'aria-haspopup': 'dialog' as const,
    'aria-expanded': open,
    onClick: () => (open ? close() : show()),
  };

  const panel = open ? (
    <>
      {wide ? null : <div ref={scrimRef} className="v3-scrim" aria-hidden="true" onClick={close} />}
      <div
        ref={panelRef}
        className={wide ? 'v3-pop v3-rp-pop' : 'v3-sheet v3-rp-sheet'}
        role="dialog"
        aria-modal={wide ? undefined : true}
        aria-label={role.role}
      >
        {wide ? null : <p className="v3-rp-t">{role.role}</p>}
        {people.length > 0 ? (
          <ul className="v3-rp-chips" aria-label={`On ${role.role}`}>
            {people.map((person, index) => (
              <li key={person.personId ?? `${person.name}-${index}`} className="v3-rp-chip">
                <RoleFace person={faceOf(person, index)} teamRole={role.role} />
                {person.name}
                <button
                  type="button"
                  aria-label={`Remove ${person.name} from ${role.role}`}
                  aria-disabled={saving || (!typed && person.personId === undefined) || undefined}
                  onClick={then(() => picker.remove(person))}
                >
                  <XMarkIcon aria-hidden="true" className="v3-ic-s" />
                </button>
              </li>
            ))}
          </ul>
        ) : null}
        <input
          ref={inputRef}
          className="v3-inp v3-rp-inp"
          value={query}
          onChange={(event) => picker.setQuery(event.target.value)}
          onKeyDown={onFieldKey}
          placeholder={typed ? 'Type a name' : 'Add person'}
          aria-label={typed ? `Type a name for ${role.role}` : `Add person to ${role.role}`}
          autoComplete="off"
          enterKeyHint="done"
        />
        {team.status === 'reading' ? (
          <p className="v3-rp-state">
            <Spinner /> Reading the team from Rock
          </p>
        ) : team.status === 'unreadable' ? (
          <p className="v3-rp-state" role="alert">
            {team.error}
          </p>
        ) : matches.length > 0 || typedName ? (
          <ul className="v3-rp-opts" aria-label={typed ? 'Suggestions' : `${role.role} team`}>
            {matches.map((person, index) => (
              <li key={person.personId ?? `${person.name}-${index}`}>
                <button type="button" className="v3-opt" aria-disabled={saving || undefined} onClick={then(() => picker.add(person))}>
                  <RoleFace person={person} teamRole={role.role} />
                  {person.name}
                </button>
              </li>
            ))}
            {typedName ? (
              <li>
                <button type="button" className="v3-opt" aria-disabled={saving || undefined} onClick={then(() => picker.add({ name: typedName }))}>
                  Add “{typedName}”
                </button>
              </li>
            ) : null}
          </ul>
        ) : typed ? null : (
          <p className="v3-rp-state">
            {query.trim() ? `No one on this team matches “${query.trim()}”.` : 'Everyone on this team is already on.'}
          </p>
        )}
        <span className="v3-vh" role="status">
          {picker.say}
        </span>
        <p className={cx('v3-rp-cap', save.status === 'failed' && 'v3-rp-cap-bad')}>
          {save.status === 'failed' ? (
            save.error
          ) : saving ? (
            <>
              <Spinner /> {typed ? 'Saving on the runsheet' : 'Saving to the Rock roster'}
            </>
          ) : (
            <>
              {typed ? 'Saved on the runsheet only.' : save.status === 'saved' ? 'Saved to the Rock roster.' : 'Each change saves to the Rock roster.'}
              {picker.canUndo ? (
                <button type="button" className="v3-rp-undo" onClick={then(picker.undo)}>
                  Undo
                </button>
              ) : null}
              {!typed && role.rosterUrl ? (
                <a
                  className="v3-rp-rock"
                  href={role.rosterUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`Rock. Opens the ${role.role} team in a new tab`}
                >
                  Rock <ArrowTopRightOnSquareIcon aria-hidden="true" className="v3-ic-s" />
                </a>
              ) : null}
            </>
          )}
        </p>
      </div>
    </>
  ) : null;

  return (
    <>
      {variant === 'cell' ? (
        <button {...trigger} className="v3-rp-cell">
          <span className="v3-rp-cell-r">{role.role}</span>
          <span className={cx('v3-rp-cell-v', !filled && 'v3-unfilled')}>{filled ? <RoleNames role={role} /> : value}</span>
        </button>
      ) : (
        <button {...trigger} className={cx('v3-role-v', !filled && 'v3-unfilled')}>
          <span>{filled ? <RoleNames role={role} /> : value}</span>
          <ChevronDownIcon aria-hidden="true" className="v3-ic-s" />
        </button>
      )}
      {panel && layer ? createPortal(panel, layer) : null}
    </>
  );
}
