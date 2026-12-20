import type { SVGProps } from 'react';

/**
 * Sidebar toggle glyph. Heroicons has no sidebar icon, so it is drawn on the same 24 grid with a
 * 1.5 outline stroke (SPEC section 5).
 */
export function SidebarIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" {...props}>
      <rect x="3.75" y="4.5" width="16.5" height="15" rx="2.25" />
      <path strokeLinecap="round" d="M9 4.5v15" />
    </svg>
  );
}

/**
 * The workspace's right column (issue 330): the rail's SidebarIcon mirrored, its rule on the right. Heroicons
 * has no panel icon, so this is drawn in the same outline style (24 grid, 1.5 stroke).
 */
export function PanelRightIcon(props: SVGProps<SVGSVGElement>) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} aria-hidden="true" {...props}>
      <rect x="3.75" y="4.5" width="16.5" height="15" rx="2.25" />
      <path strokeLinecap="round" d="M15 4.5v15" />
    </svg>
  );
}
