/**
 * Runsheet 255: a runsheet with no section headings gives the same PDF models as before the section
 * work. The snapshots were written by this file on the code from before it (main, f94ed335).
 */
import { describe, expect, it } from '@jest/globals';
import { plainDetails, plainPlan } from '@/v3/sections/read/plain';
import { payloadToExportModel } from '@/v3/actions/exportModel';
import { buildExportPayload } from '@/v3/actions/exportPayload';
import { buildRunsheetExportModel } from './model';

describe('runsheet 255: PDF models without sections', () => {
  it('builds the Classic export model as before', () => {
    expect(buildRunsheetExportModel(plainDetails())).toMatchSnapshot();
  });

  it.each(['all', 'platform', 'band', 'screens', 'broadcast', 'lighting', 'audio'] as const)('builds the V3 %s export model as before', (view) => {
    expect(payloadToExportModel(buildExportPayload(plainPlan(), { view, includeKeyRoles: true }))).toMatchSnapshot();
  });
});
