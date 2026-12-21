/** The three views of a service page, kept in the address as `?view=` so Back and Forward move between them. */
export type WorkspaceViewName = 'timeline' | 'bulk' | 'compare';

export interface ViewState {
  view: WorkspaceViewName;
  /** The other services in compare (`&with=12,13`); empty outside compare. */
  with: number[];
}

/** Compare holds this service and at most three more. */
const MAX_WITH = 3;

export const TIMELINE: ViewState = { view: 'timeline', with: [] };

/** The view an address names. No param, an unknown value, or compare with nothing to compare means Timeline. */
export function parseView(search: string): ViewState {
  const query = new URLSearchParams(search);
  const view = query.get('view');
  if (view === 'bulk') return { view: 'bulk', with: [] };
  if (view !== 'compare') return TIMELINE;
  const ids: number[] = [];
  for (const part of (query.get('with') ?? '').split(',')) {
    const id = Number(part);
    if (/^\d+$/.test(part) && Number.isSafeInteger(id) && id > 0 && !ids.includes(id)) ids.push(id);
  }
  return ids.length > 0 ? { view: 'compare', with: ids.slice(0, MAX_WITH) } : TIMELINE;
}

/** The address's query with this view in it, every other param left as it was. Timeline carries no param. */
export function withView(search: string, state: ViewState): string {
  const query = new URLSearchParams(search);
  query.delete('view');
  query.delete('with');
  if (state.view !== 'timeline') query.set('view', state.view);
  if (state.view === 'compare') query.set('with', state.with.join(','));
  const text = query.toString();
  return text ? '?' + text : '';
}

export function sameView(a: ViewState, b: ViewState): boolean {
  return a.view === b.view && a.with.length === b.with.length && a.with.every((id, i) => id === b.with[i]);
}
