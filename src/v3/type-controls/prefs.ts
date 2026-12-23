/**
 * Runsheet text size and font (issue 322): a display preference kept on this device only.
 * One value is shared by the Timeline and Bulk edit / Table. It is never synced to the account.
 */
export const TYPE_PREFS_KEY = 'runsheet.typeControls.v1';

/**
 * Storage format. v2 (Dec 2026) writes `font` only once someone picks a font, so its absence means
 * "never chosen". A record without `v: 2` is from the first release, which wrote `font: 'favor'` on
 * every size change too: there only 'inter' is certainly a pick, and 'favor' reads as never chosen.
 */
export const TYPE_PREFS_VERSION = 2;

export type TypeFont = 'favor' | 'inter';

/**
 * Where the content is shown. With no font picked, the Timeline keeps Favorvetica and the grid
 * (Bulk edit and the view-only Table) and the compare table use Inter, whose bold reads clearly
 * (Rico, Dec 2026: "The problem with Favorvetica is that bold isn't reflecting properly").
 */
export type TypeSurface = 'timeline' | 'grid';

export const SURFACE_FONTS: Record<TypeSurface, TypeFont> = { timeline: 'favor', grid: 'inter' };

export interface TypePrefs {
  /** Step from -3 (Smallest) to 3 (Largest); 0 is Default. */
  size: number;
  /** The font picked in the Text sheet, applied everywhere; null until one is picked. */
  font: TypeFont | null;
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

export const DEFAULT_TYPE_PREFS: TypePrefs = { size: 0, font: null };

/** "Favorvetica" is the Favor type (Favor Sans body, Favorvetica Bold display). */
export const FONT_NAMES: Record<TypeFont, string> = { favor: 'Favorvetica', inter: 'Inter' };

export function sizeStep(size: number): SizeStep {
  return SIZE_STEPS.find((step) => step.id === size) ?? SIZE_STEPS[3];
}

/** The font shown on a surface: the one picked, or the surface's own default. */
export function fontInEffect(prefs: TypePrefs, surface: TypeSurface): TypeFont {
  return prefs.font ?? SURFACE_FONTS[surface];
}

/** A missing, unreadable or out-of-range value falls back to Default size and no font picked. */
export function parseTypePrefs(raw: string | null | undefined): TypePrefs {
  if (!raw) return DEFAULT_TYPE_PREFS;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return DEFAULT_TYPE_PREFS;
  }
  if (!value || typeof value !== 'object') return DEFAULT_TYPE_PREFS;
  const { v, size, font } = value as { v?: unknown; size?: unknown; font?: unknown };
  const current = v === TYPE_PREFS_VERSION;
  return {
    size: typeof size === 'number' && Number.isInteger(size) && size >= MIN_SIZE && size <= MAX_SIZE ? size : 0,
    font: font === 'inter' ? 'inter' : font === 'favor' && current ? 'favor' : null,
  };
}

/** What setTypePrefs saves: the font only once one is picked. */
export function serializeTypePrefs(prefs: TypePrefs): string {
  return JSON.stringify(prefs.font ? { v: TYPE_PREFS_VERSION, size: prefs.size, font: prefs.font } : { v: TYPE_PREFS_VERSION, size: prefs.size });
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
 * default first. It only sets two attributes on <html>; the CSS reads them. data-tc-font is set only
 * for a picked font (read as parseTypePrefs does); without it each surface shows its own default.
 */
export const TYPE_PREFS_BOOT = `(function(){try{var v=JSON.parse(localStorage.getItem('${TYPE_PREFS_KEY}')||'{}');var s=v&&v.size;var f=v&&v.font;var d=document.documentElement;if(typeof s==='number'&&s%1===0&&s>=${MIN_SIZE}&&s<=${MAX_SIZE}&&s!==0)d.setAttribute('data-tc-size',String(s));if(f==='inter'||(f==='favor'&&v.v===${TYPE_PREFS_VERSION}))d.setAttribute('data-tc-font',f);}catch(e){}})();`;
