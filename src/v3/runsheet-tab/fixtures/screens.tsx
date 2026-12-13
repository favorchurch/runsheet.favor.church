'use client';

import { R6NoServiceToday, R6Screen } from '@/v3/live-edit/fixtures/screens';

// Revision 6 (SPEC 13.1): the Runsheet tab is the service workspace, so its revision 5 renders are
// drawn by the same workspace, for a volunteer (no workspace bar) on the 9:00 AM service.

/** M29 "Runsheet, during service": 9:47 AM, Earlier shown, opened at the campus time line. */
export function M29RunsheetDuring() {
  return <R6Screen entry="tab" role="volunteer" />;
}

/** M30 "Runsheet, Audio view": the same moment with the Audio team view. */
export function M30RunsheetAudioView() {
  return <R6Screen entry="tab" role="volunteer" view="audio" />;
}

/** M31 "Runsheet, before service": 7:15 AM, nothing has elapsed, so no Earlier band and no time line. */
export function M31RunsheetBefore() {
  return <R6Screen entry="tab" role="volunteer" clock="before" />;
}

/** M56 and D20 "Earlier collapsed": the past rows fold into the header. */
export function M56EarlierCollapsed() {
  return <R6Screen entry="tab" role="volunteer" hideEarlier />;
}

/** M57 and D09 "Earlier shown", from the top of the page. */
export function M57EarlierShown() {
  return <R6Screen entry="tab" role="volunteer" top />;
}

/** M32 "No service today": names the next one. */
export function M32NoneToday() {
  return <R6NoServiceToday />;
}
