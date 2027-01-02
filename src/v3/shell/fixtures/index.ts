import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: these fixtures import their stylesheets, which Jest cannot parse, and the
// registry is imported by tests that never render them.
const shell = () => import('./M01');
const signin = () => import('@/v3/signin/fixtures');
const rail = () => import('./N');
const transition = () => import('./TabTransition');
const services = () => import('@/v3/services/fixtures/ServicesFixtures');
const avatarPhoto = () => import('./AvatarPhoto');
const connectedAssistants = () => import('./ConnectedAssistants');
const songsMenu = () => import('./SongsMenu');

/** Shell and sign-in renders (SPEC section 9) for /dev/v3/[render]. */
export const shellFixtures: Record<string, ComponentType> = {
  D22: dynamic(() => shell().then((m) => m.D22SidebarCollapsed)),
  M43: dynamic(() => signin().then((m) => m.SignInSignedOut)),
  D15: dynamic(() => signin().then((m) => m.SignInSignedOut)),
  M44: dynamic(() => signin().then((m) => m.SignInAccessCheckFailed)),
  M45: dynamic(() => signin().then((m) => m.SignInNoAccess)),
  'signin-opening': dynamic(() => signin().then((m) => m.SignInOpening)),
  'signin-offline': dynamic(() => signin().then((m) => m.SignInOffline)),
  'signin-denied': dynamic(() => signin().then((m) => m.SignInDenied)),
  'signin-unfinished': dynamic(() => signin().then((m) => m.SignInUnfinished)),
  'signin-checking': dynamic(() => signin().then((m) => m.SignInChecking)),
  'signin-failed-long-email': dynamic(() => signin().then((m) => m.SignInAccessCheckFailedLongEmail)),
  'signin-no-access-long-email': dynamic(() => signin().then((m) => m.SignInNoAccessLongEmail)),
  // Services for a planner with one campus: the second line reads "Manila campus" (T3).
  'services-one-campus': dynamic(() => services().then((m) => m.ServicesOneCampus)),
  // Services keeps the campus line while loading and when empty (T3).
  'services-loading': dynamic(() => services().then((m) => m.ServicesLoadingState)),
  'services-empty': dynamic(() => services().then((m) => m.ServicesEmpty)),
  N01: dynamic(() => rail().then((m) => m.N01RailHome)),
  N02: dynamic(() => rail().then((m) => m.N02RailRoster)),
  N03: dynamic(() => rail().then((m) => m.N03RailCollapsed)),
  // The Roster badge with nothing, a few and more than 99 requests, rail open and collapsed (issue 654).
  'roster-badge-0': dynamic(() => rail().then((m) => m.BadgeNone)),
  'roster-badge-3': dynamic(() => rail().then((m) => m.BadgeFew)),
  'roster-badge-120': dynamic(() => rail().then((m) => m.BadgeMany)),
  'roster-badge-0-collapsed': dynamic(() => rail().then((m) => m.BadgeNoneCollapsed)),
  'roster-badge-3-collapsed': dynamic(() => rail().then((m) => m.BadgeFewCollapsed)),
  'roster-badge-120-collapsed': dynamic(() => rail().then((m) => m.BadgeManyCollapsed)),
  N04: dynamic(() => signin().then((m) => m.SignInNoAccess)),
  N05: dynamic(() => signin().then((m) => m.SignInSignedOut)),
  N06: dynamic(() => signin().then((m) => m.SignInNoAccess)),
  N07: dynamic(() => shell().then((m) => m.M01HomeVolunteer)),
  // Navigation stills (SPEC 14.3 C2, C3): the real fade through and mark slide, held part way.
  'MG-35': dynamic(() => transition().then((m) => m.TabTransitionMid)),
  'MG-36': dynamic(() => transition().then((m) => m.OpenServiceMid)),
  // The signed-in person's photo over the initials in the shell (a data: image), and an address that fails (initials stay).
  'shell-avatar-photo': dynamic(() => avatarPhoto().then((m) => m.ShellAvatarPhoto)),
  'shell-avatar-broken': dynamic(() => avatarPhoto().then((m) => m.ShellAvatarBroken)),
  'shell-avatar-photo-collapsed': dynamic(() => avatarPhoto().then((m) => m.ShellAvatarPhotoCollapsed)),
  'shell-avatar-broken-collapsed': dynamic(() => avatarPhoto().then((m) => m.ShellAvatarBrokenCollapsed)),
  'shell-avatar-photo-account': dynamic(() => avatarPhoto().then((m) => m.ShellAvatarPhotoAccount)),
  'shell-avatar-broken-account': dynamic(() => avatarPhoto().then((m) => m.ShellAvatarBrokenAccount)),
  // Connected assistants in the Account sheet (one per state, fixed clock).
  'S3-one': dynamic(() => connectedAssistants().then((m) => m.S3One)),
  'S3-two': dynamic(() => connectedAssistants().then((m) => m.S3Two)),
  'S3-unknown': dynamic(() => connectedAssistants().then((m) => m.S3Unknown)),
  'S3-many': dynamic(() => connectedAssistants().then((m) => m.S3Many)),
  'S3-loading': dynamic(() => connectedAssistants().then((m) => m.S3Loading)),
  'S3-busy': dynamic(() => connectedAssistants().then((m) => m.S3Busy)),
  'S3-done': dynamic(() => connectedAssistants().then((m) => m.S3Done)),
  'S3-error': dynamic(() => connectedAssistants().then((m) => m.S3Error)),
  'S3-switched': dynamic(() => connectedAssistants().then((m) => m.S3Switched)),
  'S3-unread': dynamic(() => connectedAssistants().then((m) => m.S3Unread)),
  'S3-empty': dynamic(() => connectedAssistants().then((m) => m.S3Empty)),
  // Songs in the Account window (issue 766): with no Connect AI, the earlier one, and the app's own button.
  'SM766-account': dynamic(() => songsMenu().then((m) => m.SM766AccountNone)),
  'SM766-account-legacy': dynamic(() => songsMenu().then((m) => m.SM766AccountLegacy)),
  'SM766-account-own': dynamic(() => songsMenu().then((m) => m.SM766AccountOwn)),
};
