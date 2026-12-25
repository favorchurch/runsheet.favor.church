/**
 * The Runsheet look (issue 302): Rosemary (stored as green), or Classic (plain black and white). Like text size and font it is a
 * display preference kept on this device only; the choice sets data-look on <html> and the CSS tokens follow.
 * Rosemary is the default and carries no attribute.
 */
export const LOOK_KEY = 'runsheet.look.v1';

export type Look = 'green' | 'classic';

export const LOOKS: readonly Look[] = ['green', 'classic'];

/** What a person reads and hears. The stored value, data attributes and token names of Rosemary stay green (issue 521). */
export const LOOK_NAMES: Record<Look, string> = { green: 'Rosemary', classic: 'Classic' };

/** The words announced when a look is picked. */
export function lookSaid(look: Look): string {
  return `Look: ${LOOK_NAMES[look]}`;
}

export const DEFAULT_LOOK: Look = 'green';

/** Anything but a saved 'classic' is Rosemary. */
export function parseLook(raw: string | null | undefined): Look {
  return raw === 'classic' ? 'classic' : DEFAULT_LOOK;
}

/** Where the look in effect is also kept: React clears every attribute on <html> when hydration fails, this survives. */
export const LOOK_STATE_KEY = '__runsheetLook';

/**
 * Runs before the page paints (inline in the root layout), so a saved look never flashes Rosemary first.
 * It sets data-look on <html> from this device's saved choice, then keeps three things true for the life
 * of the page: every theme-color tag (the layout's own and the one Next renders with each page) is on the
 * colour of the look in effect; a choice saved in another tab applies here too; and <html> carries the look
 * in effect even after React clears its attributes, which it does on a hydration failure (a server and
 * client text mismatch), by putting it back in the same microtask, before the next paint.
 * The look in effect lives on window (LOOK_STATE_KEY), written by this script, by applyLook and by lookStamp,
 * so a pick, including a pick of Rosemary with storage blocked, is never undone.
 * `themeColors` is the browser bar colour of each look; Rosemary's is the one the tags are rendered with.
 */
export function lookBoot(themeColors: Record<Look, string>): string {
  return `(function(){var w=window,d=document.documentElement,c=${JSON.stringify(themeColors)};function read(){try{return localStorage.getItem('${LOOK_KEY}')}catch(e){return null}}function put(v){w.${LOOK_STATE_KEY}=v==='classic'?'classic':'green';if(v==='classic')d.setAttribute('data-look','classic');else d.removeAttribute('data-look')}function bar(){var k=d.getAttribute('data-look')==='classic'?c.classic:c.green;var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)if(m[i].getAttribute('content')!==k)m[i].setAttribute('content',k)}function sync(){var v=w.${LOOK_STATE_KEY};if((d.getAttribute('data-look')==='classic')!==(v==='classic'))put(v);bar()}put(read());bar();try{new MutationObserver(sync).observe(d,{attributes:true,attributeFilter:['data-look']});var o=new MutationObserver(bar);o.observe(document.head,{attributes:true,attributeFilter:['content'],childList:true,subtree:true});w.addEventListener('storage',function(e){if(e.key==='${LOOK_KEY}')put(e.newValue)})}catch(e){}})();`;
}

/** Inline script that puts a look on <html> as the document parses, for a screen that must show one look whatever the device saved. */
export function lookStamp(look: Look): string {
  return `(function(){window.${LOOK_STATE_KEY}='${look}';var d=document.documentElement;${look === 'classic' ? "d.setAttribute('data-look','classic')" : "d.removeAttribute('data-look')"}})();`;
}
