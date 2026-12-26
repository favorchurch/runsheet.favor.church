import dynamic from 'next/dynamic';
import { createElement, type ComponentType } from 'react';

// Loaded on demand: these fixtures import stylesheets, which Jest cannot parse.
const screens = () => import('./screens');

/** Save and Cancel parts (issue 542) over fixture data, for /dev/v3/S542-ui-*. */
export const draftUiFixtures: Record<string, ComponentType> = {
  'S542-ui-bar': dynamic(() => screens().then((m) => m.BarScreen)),
  'S542-ui-dialogs': dynamic(() => screens().then((m) => m.DialogsScreen)),
  'S542-ui-review': dynamic(() => screens().then((m) => m.ReviewScreen)),
  'S542-ui-review-end': dynamic(() => screens().then((m) => ({ default: () => createElement(m.ReviewScreen, { end: true }) }))),
  'S542-ui-review-picked': dynamic(() => screens().then((m) => ({ default: () => createElement(m.ReviewScreen, { end: true, picked: true }) }))),
  'S542-ui-bar-128': dynamic(() => screens().then((m) => m.LargeBarScreen)),
  'S542-ui-marks': dynamic(() => screens().then((m) => m.MarksScreen)),
  'S542-ui-editor': dynamic(() => screens().then((m) => m.EditorScreen)),
  'S542-ui-chip': dynamic(() => screens().then((m) => m.ChipScreen)),
};
