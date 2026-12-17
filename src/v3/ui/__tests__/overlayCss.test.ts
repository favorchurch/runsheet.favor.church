import fs from 'fs';
import path from 'path';

const css = fs.readFileSync(path.resolve(__dirname, '../../styles/v3.css'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');

/** The declarations of every rule whose selector list is exactly `selector` (media blocks included). */
function declarations(selector: string): string[] {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return [...css.matchAll(new RegExp(`(?:^|[{};])\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g'))].map((match) => match[1]);
}
const all = (selector: string) => declarations(selector).join('\n');

describe('press feedback (C17, S2)', () => {
  it('scales buttons to 96% on the fast spatial token and never recolours them', () => {
    expect(all('.v3-btn')).toMatch(/transition:\s*scale var\(--m-spatial-fast-d\) var\(--m-spatial-fast\);/);
    expect(all('.v3-btn')).not.toMatch(/transition:[^;]*(?:background|transform)/);
    expect(all(".v3-btn:active:not(:disabled):not([aria-disabled='true'])")).toMatch(/scale:\s*0\.96;/);
    expect(all(".v3-btn:active:not(:disabled):not([aria-disabled='true'])")).not.toMatch(/background|translateY/);
  });

  it('presses the View button to 95%', () => {
    expect(all('.v3-fab-btn')).toMatch(/transition:\s*scale var\(--m-spatial-fast-d\) var\(--m-spatial-fast\);/);
    expect(all('.v3-fab-btn:active')).toMatch(/scale:\s*0\.95;/);
  });

  it('does not scale buttons in the top bars or the chrome', () => {
    const rule = all('.v3 :is(.v3-top, .v3-wsbar, .v3-chrome) .v3-btn,\n.v3 :is(.v3-top, .v3-wsbar, .v3-chrome) .v3-btn:active:not(:disabled):not([aria-disabled=\'true\'])');
    expect(rule).toMatch(/transition:\s*none;/);
    expect(rule).toMatch(/scale:\s*1;/);
  });

  it('has no background transition on buttons or menu items', () => {
    for (const selector of ['.v3-btn', '.v3-btn-primary', '.v3-opt', '.v3-fab-btn']) expect(all(selector)).not.toMatch(/transition:[^;]*background/);
  });

  it('does not scale on press under reduced motion, by system setting or account preference', () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce\) \{[\s\S]*\.v3 \.v3-btn:active,\s*\.v3 \.v3-fab-btn:active \{\s*scale: 1 !important;/);
    expect(all("[data-motion='reduced'] .v3-btn:active,\n[data-motion='reduced'] .v3-fab-btn:active")).toMatch(/scale:\s*1 !important;/);
  });
});

describe('overlays animate through the motion tokens, not CSS keyframes', () => {
  it.each(['.v3-scrim', '.v3-sheet', '.v3-pop', '.v3-toast', '.v3-sheet-full', '.v3-sheet:not(.v3-sheet-full)'])('%s has no CSS animation', (selector) => {
    expect(all(selector)).not.toMatch(/animation/);
  });

  it('defines no keyframes for them', () => {
    expect(css).not.toMatch(/@keyframes v3-(?:up|fade|popin)\b/);
  });
});

describe('no row tint for a remote change (S2)', () => {
  it('styles .v3-flash with nothing and defines no flash keyframes, and rows do not add the class', () => {
    expect(fs.readFileSync(path.resolve(__dirname, '../Rows.tsx'), 'utf8')).not.toMatch(/v3-flash/);
    expect(css).not.toMatch(/\.v3-flash\s*[{,:]/);
    expect(css).not.toMatch(/@keyframes v3-flash\b/);
  });

  it('transitions no colour property anywhere in v3.css', () => {
    const transitions = [...css.matchAll(/transition:\s*([^;]+);/g)].map((match) => match[1]);
    for (const value of transitions) expect(value).not.toMatch(/background|border|outline|(?:^|[\s,])color|fill|stroke|\ball\b/);
  });

  it('animates no background in any keyframes', () => {
    const blocks = [...css.matchAll(/@keyframes[^{]*\{((?:[^{}]*\{[^}]*\})*)\s*\}/g)].map((match) => match[1]);
    for (const block of blocks) expect(block).not.toMatch(/background|border-color|(?:^|[^-])color\s*:/);
  });
});

describe('popover surface', () => {
  it('is an opaque surface with a border and shadow, with no resting opacity', () => {
    expect(all('.v3-pop')).toMatch(/background:\s*var\(--surface\);/);
    expect(all('.v3-pop')).toMatch(/border:\s*1px solid var\(--ink\);/);
    expect(all('.v3-pop')).toMatch(/box-shadow:\s*var\(--shadow\);/);
    expect(all('.v3-pop')).not.toMatch(/opacity|rgba|color-mix|backdrop/);
  });
});

describe('sheet and toast surfaces', () => {
  it('bounds phone sheets and lets their body scroll without shrinking the footer', () => {
    const viewportCss = fs.readFileSync(path.resolve(__dirname, '../../roster/roster.css'), 'utf8');
    expect(viewportCss).toMatch(/@media \(max-width: 599px\)/);
    expect(viewportCss).toMatch(/\.v3-sheet:has\(\.v3-asg-sheet-k\)\s*\{[^}]*max-height:\s*calc\(100dvh - var\(--s4\)\)/);
    expect(viewportCss).toMatch(/\.v3-sheet-b\s*\{[^}]*min-height:\s*0;[^}]*overflow-y:\s*auto;/);
    expect(viewportCss).toMatch(/\.v3-sheet-f\s*\{[^}]*flex-shrink:\s*0;/);
  });
  it('shows the grabber and stops the header scrolling the page only under 600', () => {
    expect(all('.v3-grab')).toMatch(/display:\s*none;/);
    const narrow = css.slice(css.indexOf('@media (max-width: 599px) {\n  .v3-sheet:not(.v3-sheet-full) .v3-sheet-h'));
    expect(narrow).toMatch(/\.v3-sheet-h \{[^}]*touch-action: none;/);
    expect(narrow).toMatch(/\.v3-grab \{\s*display: block;/);
  });

  it('centres the dialog with the translate property so the scale animation composes', () => {
    expect(all('.v3-sheet:not(.v3-sheet-full)')).toMatch(/translate:\s*-50% -50%;/);
    expect(all('.v3-sheet:not(.v3-sheet-full)')).not.toMatch(/transform:/);
  });

  it('keeps the toast action at least 44 by 44', () => {
    expect(all('.v3-toast button')).toMatch(/min-height:\s*var\(--touch\);/);
    expect(all('.v3-toast button')).toMatch(/min-width:\s*var\(--touch\);/);
  });
});
