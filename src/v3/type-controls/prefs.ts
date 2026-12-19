/**
 * Runsheet text size and font (issue 322): a display preference kept on this device only.
 * One value is shared by the Timeline and Bulk edit / Table. It is never synced to the account.
 */
export const TYPE_PREFS_KEY = 'runsheet.typeControls.v1';

export type TypeFont = 'favor' | 'inter';

export interface TypePrefs {
  /** Step from -3 (Smallest) to 3 (Largest); 0 is Default. */
  size: number;
  font: TypeFont;
}

export interface SizeStep {
  id: number;
  scale: number;
  name: string;
}

/** Each step multiplies the content type tokens and the time column. */
export const SIZE_STEPS: readonly SizeStep[] = [
  { id: -3, scale: 0.625, name: 'Smallest' },
  { id: -2, scale: 0.75, name: 'Smaller' },
  { id: -1, scale: 0.875, name: 'Small' },
  { id: 0, scale: 1, name: 'Default' },
  { id: 1, scale: 1.125, name: 'Large' },
  { id: 2, scale: 1.25, name: 'Larger' },
  { id: 3, scale: 1.5, name: 'Largest' },
];

export const MIN_SIZE = SIZE_STEPS[0].id;
export const MAX_SIZE = SIZE_STEPS[SIZE_STEPS.length - 1].id;

export const DEFAULT_TYPE_PREFS: TypePrefs = { size: 0, font: 'favor' };

/** "Favorvetica" is today's Favor type (Favor Sans body, Favorvetica Bold display), the default. */
export const FONT_NAMES: Record<TypeFont, string> = { favor: 'Favorvetica', inter: 'Inter' };

export function sizeStep(size: number): SizeStep {
  return SIZE_STEPS.find((step) => step.id === size) ?? SIZE_STEPS[3];
}

/** A missing, unreadable or out-of-range value falls back to Default size and Favorvetica. */
export function parseTypePrefs(raw: string | null | undefined): TypePrefs {
  if (!raw) return DEFAULT_TYPE_PREFS;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return DEFAULT_TYPE_PREFS;
  }
  if (!value || typeof value !== 'object') return DEFAULT_TYPE_PREFS;
  const { size, font } = value as { size?: unknown; font?: unknown };
  return {
    size: typeof size === 'number' && Number.isInteger(size) && size >= MIN_SIZE && size <= MAX_SIZE ? size : 0,
    font: font === 'inter' ? 'inter' : 'favor',
  };
}

/** One step smaller (-1) or larger (+1); null at either end. */
export function stepSize(size: number, direction: -1 | 1): number | null {
  const next = size + direction;
  return next < MIN_SIZE || next > MAX_SIZE ? null : next;
}

export function otherFont(font: TypeFont): TypeFont {
  return font === 'inter' ? 'favor' : 'inter';
}

/**
 * Runs before the page paints (inline in the V3 root), so a saved size or font never flashes the
 * default first. It only sets two attributes on <html>; the CSS reads them.
 */
export const TYPE_PREFS_BOOT = `(function(){try{var v=JSON.parse(localStorage.getItem('${TYPE_PREFS_KEY}')||'{}');var s=v&&v.size;var d=document.documentElement;if(typeof s==='number'&&s%1===0&&s>=${MIN_SIZE}&&s<=${MAX_SIZE}&&s!==0)d.setAttribute('data-tc-size',String(s));if(v&&v.font==='inter')d.setAttribute('data-tc-font','inter');}catch(e){}})();`;
