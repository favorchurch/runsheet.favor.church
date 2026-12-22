/**
 * The Runsheet look (issue 302): Green, or Classic (plain black and white). Like text size and font it is a
 * display preference kept on this device only; the choice sets data-look on <html> and the CSS tokens follow.
 * Green is the default and carries no attribute.
 */
export const LOOK_KEY = 'runsheet.look.v1';

export type Look = 'green' | 'classic';

export const LOOKS: readonly Look[] = ['green', 'classic'];

export const LOOK_NAMES: Record<Look, string> = { green: 'Green', classic: 'Classic' };

export const DEFAULT_LOOK: Look = 'green';

/** Anything but a saved 'classic' is Green. */
export function parseLook(raw: string | null | undefined): Look {
  return raw === 'classic' ? 'classic' : DEFAULT_LOOK;
}

/**
 * Runs before the page paints (inline in the root layout), so a saved look never flashes Green first.
 * It sets data-look on <html> from this device's saved choice, then keeps every theme-color tag (the
 * layout's own and the one Next renders with each page) on the colour of the look in effect, also after a
 * client navigation or a pick in the Aa sheet. A choice saved in another tab applies here too.
 * `themeColors` is the browser bar colour of each look; Green's is the one the tags are rendered with.
 */
export function lookBoot(themeColors: Record<Look, string>): string {
  return `(function(){var d=document.documentElement,c=${JSON.stringify(themeColors)};function read(){try{return localStorage.getItem('${LOOK_KEY}')}catch(e){return null}}function apply(v){if(v==='classic')d.setAttribute('data-look','classic');else d.removeAttribute('data-look')}function bar(){var k=d.getAttribute('data-look')==='classic'?c.classic:c.green;var m=document.querySelectorAll('meta[name="theme-color"]');for(var i=0;i<m.length;i++)if(m[i].getAttribute('content')!==k)m[i].setAttribute('content',k)}apply(read());bar();try{var o=new MutationObserver(bar);o.observe(d,{attributes:true,attributeFilter:['data-look']});o.observe(document.head,{attributes:true,attributeFilter:['content'],childList:true,subtree:true});window.addEventListener('storage',function(e){if(e.key==='${LOOK_KEY}')apply(e.newValue)})}catch(e){}})();`;
}
