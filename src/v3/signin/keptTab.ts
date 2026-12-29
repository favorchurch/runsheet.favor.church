import { safeReturnTo } from './returnTo';

/**
 * The tab pressed while the automatic sign-in is under way. The sign-in already has its return path by then,
 * so the choice waits in this browser tab and opens when the sign-in comes back to that path. Session storage,
 * not a cookie: another tab signing in must not pick it up.
 */
export const KEPT_TAB_KEY = 'runsheet-v3-kept-tab';
/** A sign-in given up on must not move the person much later. */
export const KEPT_TAB_MS = 10 * 60 * 1000;

/** Keeps the pressed address, replacing one pressed before. `from` is the path the sign-in returns to. */
export function keepTab(from: string, to: string): void {
  try {
    window.sessionStorage.setItem(KEPT_TAB_KEY, JSON.stringify({ from: safeReturnTo(from), to: safeReturnTo(to), at: Date.now() }));
  } catch {
    // Storage can be unavailable (private mode): the page asked for opens instead.
  }
}

export function dropKeptTab(): void {
  try {
    window.sessionStorage.removeItem(KEPT_TAB_KEY);
  } catch {
    // Nothing was kept.
  }
}

/**
 * Runs inline in the V3 root, before the page paints. The first V3 page after /signin takes the choice off the
 * device, whatever it does with it, and goes there only when it is the page the sign-in was to return to (a
 * legacy link /123 has become /services/123 by then, with its query written anew). The full address is opened, so it stays on this site.
 */
export const KEPT_TAB_BOOT = `(function(){try{var l=location;if(l.pathname==='/signin')return;var s=sessionStorage.getItem('${KEPT_TAB_KEY}');if(!s)return;sessionStorage.removeItem('${KEPT_TAB_KEY}');var v=JSON.parse(s),age=Date.now()-v.at,from=new URL(v.from,l.origin),to=new URL(v.to,l.origin);var at=function(u){return u.pathname.replace(/^\\/([0-9]+)$/,'/services/$1')+'?'+new URLSearchParams(u.search)};if(age>=0&&age<${KEPT_TAB_MS}&&to.origin===l.origin&&at(from)===at(l)&&at(to)!==at(l))l.replace(to.href);}catch(e){}})();`;
