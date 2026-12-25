import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { R7_REFERENCE_DIR, R7_T6_SCENES, buildR7Targets } from '../../../../scripts/v3-visual/renders';
import { bulkFixtures } from '../fixtures';

// The renders gallery routes are looked up by id: every scene needs its fixture.
jest.mock('next/dynamic', () => ({ __esModule: true, default: () => () => null }));

const EXPECTED_SCENES = [
  'song-search',
  'attach-link',
  'link-chip',
  'viewer',
  'empty-table',
  'long-content',
  'saving',
  'failed-save',
  'conflict',
] as const;

describe('R7 T6 scenes (songs, links, viewer and save states)', () => {
  it('registers all nine scenes in bulkFixtures and builds 27 reference targets across 1440, 820 and 390', () => {
    expect([...R7_T6_SCENES]).toEqual([...EXPECTED_SCENES]);
    const targets = buildR7Targets(R7_T6_SCENES);
    expect(targets).toHaveLength(EXPECTED_SCENES.length * 3);
    expect(R7_REFERENCE_DIR).toContain('351-bulk-edit/r7/evidence');
    for (const target of targets) {
      expect(bulkFixtures).toHaveProperty([target.routeId]);
    }
    expect(targets.filter((t) => t.scene === 'song-search').map((t) => [t.routeId, t.refFile, t.viewport.width, t.viewport.height])).toEqual([
      ['R7-song-search', 'desktop-1440-song-search.png', 1440, 900],
      ['R7-song-search', 'tablet-820-song-search.png', 820, 1180],
      ['R7-song-search', 'phone-390-song-search.png', 390, 844],
    ]);
  });

  it('keeps bulk.css reveal margin flush against pinned Activity and zeroes list top margin inside the grid (A15, A16)', () => {
    const css = readFileSync(join(__dirname, '..', 'bulk.css'), 'utf8');
    expect(css).toMatch(/scroll-margin:\s*calc\(var\(--v3-bk-cover, var\(--touch\)\) \* var\(--v3-bk-inv, 1\) \+ var\(--s3\)\)\s+calc\(var\(--s4\) \+ var\(--s1\)\)\s+var\(--s3\)\s+var\(--v3-bk-act\);/);
    expect(css).toMatch(/\.v3 \.v3-bk-grid\[data-free\] tbody :is\(th, td\)\s*\{\s*scroll-margin-left:\s*0;\s*\}/);
    expect(css).toMatch(/\.v3 \.v3-bk-grid \.runsheet-rich-text :is\(ul, ol\)\s*\{\s*margin-top:\s*0;\s*\}/);
  });

  it('restores normal letter-spacing on the editor song button without changing viewer song lines (A18)', () => {
    const css = readFileSync(join(__dirname, '..', 'bulk.css'), 'utf8');
    const buttonBlock = css.match(/\.v3 button\.v3-bk-song\s*\{[^}]*\}/)?.[0] ?? '';
    const sharedBlock = css.match(/\.v3 \.v3-bk-song\s*\{[^}]*\}/)?.[0] ?? '';
    expect(buttonBlock).toMatch(/letter-spacing:\s*normal;/);
    expect(sharedBlock).not.toMatch(/letter-spacing:/);
  });

  it('keeps the R7 visual parity rules in bulk.css and workspace.css (A21, A22, A23)', () => {
    const bulk = readFileSync(join(__dirname, '..', 'bulk.css'), 'utf8');
    const workspace = readFileSync(join(__dirname, '..', '..', 'workspace', 'workspace.css'), 'utf8');

    // 201562 drag-reorder lifted people cell and selected cell tint without clobbering pending/failed status tints
    expect(bulk).toMatch(/\.v3 \.v3-bk-grid tr\[data-lifted\] > :not\(\.v3-bk-pend\):not\(\.v3-bk-bad\)/);
    expect(bulk).toMatch(
      /\.v3 \.v3-bk-grid tr\[data-lifted\] > td\.v3-bk-ro\.v3-bk-ppl\[data-cell\]:not\(\.v3-bk-pend\):not\(\.v3-bk-bad\):not\(\[data-selected\]\)\s*\{\s*background:\s*var\(--ok-soft\);\s*\}/,
    );
    expect(bulk).toMatch(
      /\.v3 \.v3-bk-grid tr\[data-lifted\] > \[data-selected\]:not\(\.v3-bk-pend\):not\(\.v3-bk-bad\)\s*\{\s*background:\s*var\(--surface\);\s*\}/,
    );

    // 201563 song-search bottom padding
    expect(bulk).toMatch(/\.v3 \.v3-bk-song-pop \.v3-bk-prole\s*\{\s*padding-bottom:\s*var\(--s3\);\s*\}/);

    // 201564 text-editor / long-content font-feature-settings
    expect(bulk).toMatch(
      /\.v3 \.v3-bk-grid \.v3-bk-on \.v3-rte-c,\s*\.v3 \.v3-bk-grid \[data-editing\] \[contenteditable\]\s*\{\s*font-feature-settings:\s*inherit;\s*\}/,
    );

    // 201565 hide floating controls under 900px when cell menu is open
    expect(bulk).toMatch(/@media \(max-width: 899px\)\s*\{\s*\.v3:has\(\.v3-bk-people,\s*\.v3-bk-menu\) :is\(\.tc-float,\s*\.v3-ws-fab\)\s*\{\s*display:\s*none;\s*\}/);

    // 201566 cell menu item transparent border while keeping destructive top border after it in source order
    const menuItemBlock = bulk.match(/\.v3 \.v3-bk-mi\s*\{[^}]*\}/)?.[0] ?? '';
    const badItemBlock = bulk.match(/\.v3 \.v3-bk-mi-bad\s*\{[^}]*\}/)?.[0] ?? '';
    expect(menuItemBlock).toMatch(/border:\s*1px solid transparent;/);
    expect(badItemBlock).toMatch(/border-top:\s*1px solid var\(--rule\);/);
    expect(bulk.indexOf('.v3 .v3-bk-mi-bad')).toBeGreaterThan(bulk.indexOf('.v3 .v3-bk-mi {'));

    // 201567 viewer activity title stays regular weight; editable title stays bold
    expect(bulk).toMatch(/\.v3 \.v3-bk-title\[data-cell\] \.v3-bk-view\s*\{\s*font-weight:\s*700;\s*\}/);
    expect(bulk).not.toMatch(/\.v3 \.v3-bk-title \.v3-bk-view\s*\{/);

    // 201568 delete-confirm heading weight
    const confirmH2 = bulk.match(/\.v3 \.v3-bk-confirm h2\s*\{[^}]*\}/)?.[0] ?? '';
    expect(confirmH2).toMatch(/font-weight:\s*700;/);

    // 201569 link-chip line-height
    const chipBlock = bulk.match(/\.v3 \.v3-bk-grid \.v3-bk-chip\s*\{[^}]*\}/)?.[0] ?? '';
    expect(chipBlock).toMatch(/line-height:\s*1\.5;/);

    // 201570 Bulk edit input placeholders revert Tailwind's muted override to UA colour
    expect(bulk).toMatch(
      /\.v3 \.v3-bk :is\(input,\s*textarea\)::placeholder,\s*\.v3 \.v3-bk-people :is\(input,\s*textarea\)::placeholder\s*\{\s*color:\s*revert;\s*opacity:\s*1;\s*\}/,
    );

    // Song line height matches the design; 201572 also pins the 14px normal-tracked link input
    const songBlock = bulk.match(/\.v3 \.v3-bk-song\s*\{[^}]*\}/)?.[0] ?? '';
    expect(songBlock).toMatch(/var\(--t-s\) \/ 1\.3\b/);
    const urlBlock = bulk.match(/\.v3 \.v3-bk-grid \.v3-bk-link \.v3-bk-url\s*\{[^}]*\}/)?.[0] ?? '';
    expect(urlBlock).toMatch(/font-size:\s*calc\(var\(--t-s\) \+ var\(--v3-bk-hair\)\);/);
    expect(urlBlock).toMatch(/letter-spacing:\s*normal;/);

    // 201571 workspace tools strip right-edge fade width matches R7 (24px = --s5)
    const fadeBlock = workspace.match(/\.v3 \.v3-wsbar:has\(\.v3-wsbar-tools\[data-formatting\]:not\(\[data-end\]\)\)::after\s*\{[^}]*\}/)?.[0] ?? '';
    expect(fadeBlock).toMatch(/width:\s*var\(--s5\);/);
  });

  it('calculates the design’s wrapped song row height under the compact breakpoint', () => {
    const bulk = readFileSync(join(__dirname, '..', 'bulk.css'), 'utf8');
    const tokens = readFileSync(join(__dirname, '..', '..', 'styles', 'tokens.css'), 'utf8');

    const tokenPx = (name: string): number => {
      const m = tokens.match(new RegExp(`--${name}:\\s*([\\d.]+)px;`));
      expect(m).not.toBeNull();
      return Number(m![1]);
    };

    const tS = tokenPx('t-s');
    const s2 = tokenPx('s2');
    const songBlock = bulk.match(/\.v3 \.v3-bk-song\s*\{[^}]*\}/)?.[0] ?? '';
    expect(songBlock).toMatch(/padding:\s*0\s+var\(--s3\)\s+var\(--s2\);/);
    const lhMatch = songBlock.match(/var\(--t-s\)\s*\/\s*([\d.]+)/);
    expect(lhMatch).not.toBeNull();
    const songLineHeight = Number(lhMatch![1]);

    // Both mobile (390px) and tablet (820px) use the compact breakpoint; this calculates a two-line song row.
    const bpMatch = bulk.match(/@media \(max-width:\s*(\d+)px\),\s*\(pointer:\s*coarse\)/);
    expect(bpMatch).not.toBeNull();
    const compactMaxWidth = Number(bpMatch![1]);
    for (const viewportWidth of [390, 820]) {
      expect(viewportWidth).toBeLessThanOrEqual(compactMaxWidth);
      // Blink LayoutUnit quantization (1/64px): 13 * 1.3 = 16.9 -> 1081/64 = 16.890625px per line.
      // Two lines plus 8px padding and a 54.25px title cell and border give the design’s 96.03125px row.
      const quantizedLinePx = Math.floor(tS * songLineHeight * 64) / 64;
      const songBlockHeightPx = 2 * quantizedLinePx + s2;
      const rowHeightPx = 54.25 + songBlockHeightPx;
      expect(songBlockHeightPx).toBe(41.78125);
      expect(rowHeightPx).toBe(96.03125);
    }
  });
});
