import React from 'react';
import { buildRunsheetExportModel } from '@/lib/runsheetExport/model';
import { payloadToExportModel } from '@/v3/actions/exportModel';
import { buildExportPayload } from '@/v3/actions/exportPayload';
import { PdfScreen } from '../PdfScreen';
import { plainDetails, plainPlan } from '../plain';

export default function PlainPdf() {
  return (
    <PdfScreen
      exports={[
        { label: 'Classic export', model: buildRunsheetExportModel(plainDetails()) },
        { label: 'V3 export, All', model: payloadToExportModel(buildExportPayload(plainPlan(), { view: 'all', includeKeyRoles: false })) },
      ]}
    />
  );
}
