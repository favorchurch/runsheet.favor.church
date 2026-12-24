import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the screens import stylesheets, which Jest cannot parse.
const load = () => import('./screens');
const services = () => import('./services');
const offline = () => import('./offline');
const editor = () => import('./editor');
const page = () => import('./tutorialsPage');

/**
 * Screens for the tutorial videos (runsheet#483): the live components with one made-up volunteer, on the
 * same Sunday as the other fixtures. The step files in /tutorials open them by these ids.
 */
export const tutorialFixtures: Record<string, ComponentType> = {
  'TUT-home': dynamic(() => load().then((m) => m.TutorialHome)),
  'TUT-home-live': dynamic(() => load().then((m) => m.TutorialHomeLive)),
  'TUT-home-none': dynamic(() => load().then((m) => m.TutorialHomeNone)),
  'TUT-roster': dynamic(() => load().then((m) => m.TutorialRoster)),
  'TUT-roster-offline': dynamic(() => load().then((m) => m.TutorialRosterOffline)),
  'TUT-services': dynamic(() => services().then((m) => m.TutorialServices)),
  'TUT-offline': dynamic(() => offline().then((m) => m.TutorialOfflinePage)),
  'TUT-no-access': dynamic(() => offline().then((m) => m.TutorialNoAccess)),
  'TUT-page-error': dynamic(() => offline().then((m) => m.TutorialPageError)),
  'TUT-updated': dynamic(() => services().then((m) => m.TutorialUpdated)),
  // Services for someone who edits runsheets.
  'TUT-editor': dynamic(() => editor().then((m) => m.TutorialEditorServices)),
  'TUT-editor-events': dynamic(() => editor().then((m) => m.TutorialSuggestedEvents)),
  'TUT-editor-runsheet': dynamic(() => editor().then((m) => m.TutorialEditorRunsheet)),
  // The Tutorials page itself, with placeholder lengths and no files.
  'TUT-page': dynamic(() => page().then((m) => m.TutorialsEditor)),
  'TUT-page-volunteer': dynamic(() => page().then((m) => m.TutorialsVolunteer)),
  'TUT-page-clip': dynamic(() => page().then((m) => m.TutorialsClip)),
  'TUT-page-none': dynamic(() => page().then((m) => m.TutorialsNone)),
};
