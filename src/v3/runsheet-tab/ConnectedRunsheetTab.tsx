'use client';

import { useRouter } from 'next/navigation';
import { useCallback } from 'react';
import { RunsheetTab, type RunsheetTabProps } from './RunsheetTab';

/**
 * The Runsheet tab on a real service: choosing another service of the day puts it in the address
 * (?service=id) so the server loads that runsheet, and a new campus day reloads the tab.
 */
export function ConnectedRunsheetTab(props: Omit<RunsheetTabProps, 'onPickService' | 'onNewDay'>) {
  const router = useRouter();
  const onPickService = useCallback((id: number) => router.replace(`/runsheet?service=${id}`, { scroll: false }), [router]);
  const onNewDay = useCallback(() => router.refresh(), [router]);
  return <RunsheetTab {...props} onPickService={onPickService} onNewDay={onNewDay} />;
}
