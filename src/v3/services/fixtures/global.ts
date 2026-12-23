import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';

// Loaded on demand: the fixtures import stylesheets, which Jest cannot parse.
const load = () => import('./GlobalFixtures');

/**
 * Services → Global renders (issue 286) for /dev/v3/G286-<id>. The id is the coverage-map render:
 * M for phone and narrow, D for desktop, T for tablet; renders that show the same state share a screen.
 */
export const globalServicesFixtures: Record<string, ComponentType> = {
  'G286-M01': dynamic(() => load().then((m) => m.GlobalEditorNoRunsheet)),
  'G286-D01': dynamic(() => load().then((m) => m.GlobalEditorNoRunsheet)),
  'G286-T01': dynamic(() => load().then((m) => m.GlobalEditorNoRunsheet)),
  'G286-M02': dynamic(() => load().then((m) => m.GlobalMenuOpen)),
  'G286-D02': dynamic(() => load().then((m) => m.GlobalMenuOpen)),
  'G286-M03': dynamic(() => load().then((m) => m.GlobalCreateSheet)),
  'G286-D03': dynamic(() => load().then((m) => m.GlobalCreateSheet)),
  'G286-M04': dynamic(() => load().then((m) => m.GlobalCreateSheetCreating)),
  'G286-M05': dynamic(() => load().then((m) => m.GlobalCreateSheetTaken)),
  'G286-D08': dynamic(() => load().then((m) => m.GlobalCreateSheetTaken)),
  'G286-M06': dynamic(() => load().then((m) => m.GlobalCreateSheetRockError)),
  'G286-M09': dynamic(() => load().then((m) => m.GlobalEditorCreated)),
  'G286-D04': dynamic(() => load().then((m) => m.GlobalEditorCreated)),
  'G286-M10': dynamic(() => load().then((m) => m.GlobalStaffNoRunsheet)),
  'G286-M11': dynamic(() => load().then((m) => m.GlobalStaffCreated)),
  'G286-M13': dynamic(() => load().then((m) => m.GlobalVolunteerBrisbane)),
  'G286-D10': dynamic(() => load().then((m) => m.GlobalVolunteerBrisbane)),
  'G286-M16': dynamic(() => load().then((m) => m.GlobalEmpty)),
  'G286-M17': dynamic(() => load().then((m) => m.GlobalError)),
  'G286-M18': dynamic(() => load().then((m) => m.GlobalLoading)),
  'G286-M19': dynamic(() => load().then((m) => m.ManilaListMenuWithGlobal)),
  'G286-M20': dynamic(() => load().then((m) => m.GlobalCreateSheetBrisbane)),
  'G286-M21': dynamic(() => load().then((m) => m.GlobalList360Brisbane)),
  'G286-M22': dynamic(() => load().then((m) => m.GlobalCreateButtonFocus)),
  'G286-M23': dynamic(() => load().then((m) => m.GlobalVolunteerNoRunsheet)),
  'G286-M24': dynamic(() => load().then((m) => m.GlobalCreateSheetFromNewService)),
};
