'use client';

import { ChevronLeftIcon, ChevronRightIcon } from '@heroicons/react/24/outline';
import { PAGE_SIZE } from '@/lib/v3/songs/query';
import { IconButton, VisuallyHidden } from '@/v3/ui';

/**
 * The one page control: a step each way, and between them which songs of how many. Under 900 it floats over the
 * list, with the number of the page, until the list ends above it. Not there for one page.
 */
export function SongPages({
  shown,
  page,
  online,
  onPage,
}: {
  /** The page on screen, and how many rows it has. */
  shown: { page: number; pages: number; total: number; count: number };
  /** The page the steps are from: the one asked for, which may still be on its way. */
  page: number;
  online: boolean;
  onPage: (page: number) => void;
}) {
  if (shown.pages <= 1) return null;
  const first = (shown.page - 1) * PAGE_SIZE + 1;
  return (
    <nav className="sg-pages" aria-label="Pages">
      <IconButton
        label="Previous page"
        icon={<ChevronLeftIcon aria-hidden="true" className="v3-ic" />}
        disabled={!online || page <= 1}
        onClick={() => onPage(page - 1)}
      />
      <span className="sg-pages-of">
        {first}–{first + shown.count - 1} of {shown.total}
      </span>
      <span className="sg-pages-n">
        <VisuallyHidden>Page </VisuallyHidden>
        {shown.page} of {shown.pages}
      </span>
      <IconButton
        label="Next page"
        icon={<ChevronRightIcon aria-hidden="true" className="v3-ic" />}
        disabled={!online || page >= shown.pages}
        onClick={() => onPage(page + 1)}
      />
    </nav>
  );
}
