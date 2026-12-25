import type { ReactNode } from 'react';
import { useBulkGridContext } from '@/v3/bulk/context';

/**
 * Stands in for BulkGrid where a test needs no table. Like the grid it draws the page's header, Key roles and change
 * bar at its start (issue 520); `children` is where the table would be.
 */
export function StubGrid({ children = <p>grid</p> }: { children?: ReactNode }) {
  const { lead } = useBulkGridContext();
  return (
    <>
      {lead?.header}
      {lead?.below}
      {children}
    </>
  );
}
