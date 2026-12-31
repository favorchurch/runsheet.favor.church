"use client";
import { useEffect, useState } from 'react';
import { R6Screen } from '@/v3/live-edit/fixtures/screens';
/** An open service: it names itself to the shell, so the Runsheet link is there and current. ?live=1: it is running now. */
export default function Page() {
  const [live, setLive] = useState<boolean | null>(null);
  useEffect(() => setLive(new URLSearchParams(window.location.search).get('live') === '1'), []);
  if (live === null) return null;
  return <R6Screen clock={live ? 'during' : 'before'} selected={live ? 'live' : true} />;
}
