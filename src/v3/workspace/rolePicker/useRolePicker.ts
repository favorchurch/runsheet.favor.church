'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { KEY_ROLE_TEAM_UNREADABLE, ROLE_UNCONFIRMED, type KeyRoleChangeOp, type KeyRolePerson } from '@/lib/v3/keyRoles';
import type { PlanKeyRole } from '@/lib/v3/plan/types';
import { reportActionError } from '@/v3/recovery/appUpdate';
import {
  matchesName,
  sameName,
  splitNames,
  storableName,
  type KeyRoleSource,
} from './source';

/** Someone on the role. A typed name, or a name shown before Rock answered, has no person id. */
export interface RolePerson {
  name: string;
  personId?: number;
  initials?: string;
  hasPhoto?: boolean;
}

type Team =
  | { status: 'reading' }
  | { status: 'ready'; members: KeyRolePerson[] }
  /** Rock does not roster this role here: names are typed and stay on the runsheet. */
  | { status: 'typed' }
  | { status: 'unreadable'; error: string };

/** `people` comes with a change Rock holds, so the panel can show who they are at once. */
export type OnRoleSaved = (role: string, value: string, people?: KeyRolePerson[]) => void;

type Save = { status: 'idle' | 'saving' | 'saved' } | { status: 'failed'; error: string };

/** `mine` is false when this picker is not known to have made the change: Undo could take back someone else's. */
type Outcome = { people: RolePerson[]; mine: boolean } | { error: string };

const SEARCH_FROM = 2;
const SEARCH_PAUSE_MS = 250;
const typedPeople = (names: readonly string[]): RolePerson[] => names.map((name) => ({ name }));

/**
 * One role's picker: reads the team each time it opens, saves one change at a time, and keeps the last
 * change of this visit for Undo. `onSaved` gets the role's names once a change is confirmed, never before.
 */
export function useRolePicker({
  role,
  open,
  source,
  onSaved,
}: {
  role: PlanKeyRole;
  open: boolean;
  source: KeyRoleSource;
  onSaved: OnRoleSaved;
}) {
  const [team, setTeam] = useState<Team>({ status: 'reading' });
  /** Null until Rock or a save has said who is on the role: the plan's names show until then. */
  const [people, setPeople] = useState<RolePerson[] | null>(null);
  const [query, setQuery] = useState('');
  const [save, setSave] = useState<Save>({ status: 'idle' });
  const [last, setLast] = useState<{ op: KeyRoleChangeOp; person: RolePerson } | null>(null);
  const [say, setSay] = useState('');
  const [found, setFound] = useState<{ query: string; names: string[] }>({ query: '', names: [] });
  const busy = useRef(false);
  /** Counts finished changes, so a team read that started before one does not bring the old people back. */
  const changes = useRef(0);
  const latest = useRef({ source, onSaved });
  latest.current = { source, onSaved };

  const roleName = role.role;
  const linked = role.state === 'linked';

  useEffect(() => {
    if (!open) return;
    let left = false;
    setQuery('');
    setLast(null);
    setSay('');
    if (!busy.current) {
      setSave({ status: 'idle' });
      setPeople(null);
    }
    if (!linked) {
      setTeam({ status: 'typed' });
      return;
    }
    setTeam({ status: 'reading' });
    const before = changes.current;
    latest.current.source.readTeam(roleName).then(
      (result) => {
        if (left) return;
        if (result.status === 'unlinked') setTeam({ status: 'typed' });
        else if (result.status === 'failed') setTeam({ status: 'unreadable', error: result.error });
        else {
          setTeam({ status: 'ready', members: result.members });
          if (!busy.current && changes.current === before) setPeople(result.onRole);
        }
      },
      () => {
        if (!left) setTeam({ status: 'unreadable', error: KEY_ROLE_TEAM_UNREADABLE });
      },
    );
    return () => {
      left = true;
    };
  }, [open, linked, roleName]);

  const typed = team.status === 'typed';
  const search = query.trim();
  useEffect(() => {
    if (!open || !typed || search.length < SEARCH_FROM) return;
    let left = false;
    const timer = window.setTimeout(() => {
      latest.current.source.searchPeople(search).then(
        (names) => {
          if (!left) setFound({ query: search, names });
        },
        // No suggestions: the typed name can still be added.
        () => undefined,
      );
    }, SEARCH_PAUSE_MS);
    return () => {
      left = true;
      window.clearTimeout(timer);
    };
  }, [open, typed, search]);

  const saveTyped = useCallback(
    async (op: KeyRoleChangeOp, name: string): Promise<Outcome> => {
      try {
        const result = await latest.current.source.saveTyped(roleName, op, storableName(name));
        return result.status === 'saved' ? { people: typedPeople(result.names), mine: !result.unchanged } : { error: result.error };
      } catch (error) {
        reportActionError(error);
        return { error: ROLE_UNCONFIRMED };
      }
    },
    [roleName],
  );

  const saveToRock = useCallback(
    async (op: KeyRoleChangeOp, person: KeyRolePerson): Promise<Outcome> => {
      const { source: rock } = latest.current;
      try {
        const result = await rock.change(roleName, op, person);
        if (result.status === 'saved') return { people: result.people, mine: !result.unchanged };
        if (result.status === 'failed') return { error: result.error };
        setTeam({ status: 'typed' });
        return saveTyped(op, person.name);
      } catch (error) {
        reportActionError(error);
        // The answer was lost, not necessarily the change. Rock can show that it was made, but not that it
        // was refused: the server may still be writing it, or have taken the person off one slot of two.
        const now = await rock.readTeam(roleName).catch(() => null);
        const applied = now?.status === 'ok' && now.onRole.some((p) => p.personId === person.personId) === (op === 'add');
        return applied ? { people: now.onRole, mine: false } : { error: ROLE_UNCONFIRMED };
      }
    },
    [roleName, saveTyped],
  );

  const run = async (op: KeyRoleChangeOp, person: RolePerson, undoing = false) => {
    if (busy.current) return;
    const { personId, name } = person;
    if (!typed && personId === undefined) return;
    busy.current = true;
    setSave({ status: 'saving' });
    setSay('');
    const outcome = await (typed || personId === undefined ? saveTyped(op, name) : saveToRock(op, { personId, name }));
    busy.current = false;
    if ('error' in outcome) {
      setLast(null);
      setSave({ status: 'failed', error: outcome.error });
      setSay(outcome.error);
      return;
    }
    changes.current += 1;
    setPeople(outcome.people);
    setLast(undoing || !outcome.mine ? null : { op, person });
    setSave({ status: undoing ? 'idle' : 'saved' });
    const done = op === 'add' ? 'added to' : 'removed from';
    const already = op === 'add' ? 'is on' : 'is not on';
    setSay(undoing ? 'Change undone.' : `${name} ${outcome.mine ? done : already} ${roleName}. Saved.`);
    const value = outcome.people.map((p) => p.name).join(', ');
    const rostered = outcome.people.filter((p): p is KeyRolePerson => p.personId !== undefined);
    if (rostered.length === outcome.people.length && !typed) latest.current.onSaved(roleName, value, rostered);
    else latest.current.onSaved(roleName, value);
  };

  const shown = people ?? typedPeople(splitNames(role.value));
  const isOn = (person: RolePerson) =>
    shown.some((p) => (p.personId !== undefined && person.personId !== undefined ? p.personId === person.personId : storableName(p.name) === storableName(person.name)));

  const typedName = storableName(search);
  const pool: RolePerson[] =
    team.status === 'ready'
      ? team.members.filter((p) => matchesName(p.name, search))
      : typed && search.length >= SEARCH_FROM && found.query === search
        ? typedPeople(found.names)
        : [];
  const free = pool.filter((p) => !isOn(p));
  // A name typed in full comes first, so Enter adds that person and not a longer name that contains it.
  const matches = [...free.filter((p) => sameName(p.name, search)), ...free.filter((p) => !sameName(p.name, search))];
  /** Rock takes only the role's own team, so someone else who was on the role cannot be put back. */
  const canPutBack = (person: RolePerson) => typed || (team.status === 'ready' && team.members.some((p) => p.personId === person.personId));
  const canType = typed && typedName.length >= SEARCH_FROM && ![...pool, ...shown].some((p) => sameName(p.name, typedName));

  return {
    team,
    typed,
    people: shown,
    matches,
    /** The name to offer as typed, when no suggestion is that name. */
    typedName: canType ? typedName : null,
    query,
    setQuery,
    save,
    say,
    canUndo: last !== null && save.status === 'saved' && (last.op === 'add' || canPutBack(last.person)),
    add: (person: RolePerson) => {
      if (busy.current) return;
      setQuery('');
      void run('add', person);
    },
    remove: (person: RolePerson) => void run('remove', person),
    undo: () => {
      if (last) void run(last.op === 'add' ? 'remove' : 'add', last.person, true);
    },
  };
}
