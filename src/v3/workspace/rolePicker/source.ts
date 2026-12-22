'use client';

import { createContext } from 'react';
import {
  KEY_ROLE_REFUSAL,
  type KeyRoleChangeOp,
  type KeyRoleChangeResult,
  type KeyRolePerson,
  type KeyRoleTeamResult,
} from '@/lib/v3/keyRoles';

/** Where the role picker reads a role's team and saves each change. Roles go by their display name. */
export interface KeyRoleSource {
  readTeam(role: string): Promise<KeyRoleTeamResult>;
  change(role: string, op: KeyRoleChangeOp, person: KeyRolePerson): Promise<KeyRoleChangeResult>;
  /** Suggestions for a typed name, on a role Rock does not roster. */
  searchPeople(query: string): Promise<string[]>;
  /** Adds or removes one typed name on the runsheet only. */
  saveTyped(role: string, op: KeyRoleChangeOp, name: string): Promise<TypedRoleResult>;
}

export type TypedRoleResult = { status: 'saved'; names: string[] } | { status: 'failed'; error: string };

export const TYPED_ROLE_REFUSAL = 'The runsheet did not save this. Nothing changed.';

/** Given by the route, so the layers between it and the roles do not pass it along. */
export const KeyRoleSourceContext = createContext<KeyRoleSource | null>(null);

/** The names in a stored role value. */
export function splitNames(value: string): string[] {
  return value.split(/[,;\n]/).map((name) => name.trim()).filter(Boolean);
}

export function applyTypedName(names: readonly string[], op: KeyRoleChangeOp, name: string): string[] {
  if (op === 'remove') return names.filter((n) => n !== name);
  return names.includes(name) ? [...names] : [...names, name];
}

/** A source over a fixed list of names: every change is accepted at once and nothing leaves the browser. */
export function localKeyRoleSource(members: readonly string[], value: string): KeyRoleSource {
  // The team first, so a person keeps their id when the value changes.
  const everyone = [...new Set([...members, ...splitNames(value)])];
  const person = (name: string): KeyRolePerson => ({ personId: everyone.indexOf(name) + 1, name });
  let names = splitNames(value);
  return {
    readTeam: async (role) => ({ status: 'ok', roleTitle: role, onRole: names.map(person), members: members.map(person) }),
    change: async (_role, op, { name }) => {
      names = applyTypedName(names, op, name);
      return { status: 'saved', people: names.map(person) };
    },
    searchPeople: async (query) => members.filter((name) => matchesName(name, query)),
    saveTyped: async (_role, op, name) => {
      names = applyTypedName(names, op, name);
      return { status: 'saved', names };
    },
  };
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();

/** Case and accents do not matter: "villasenor" finds Villaseñor. */
export function matchesName(name: string, query: string): boolean {
  return fold(name).includes(fold(query));
}

export function sameName(a: string, b: string): boolean {
  return fold(a) === fold(b);
}

export { KEY_ROLE_REFUSAL };
