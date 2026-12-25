import React from 'react';
import { buildRunsheetExportModel } from '@/lib/runsheetExport/model';
import { payloadToExportModel } from '@/v3/actions/exportModel';
import { buildExportPayload } from '@/v3/actions/exportPayload';
import { sectionDetails, sectionPlan, type SectionScene } from '@/v3/sections/fixtures/rows';
import type { TeamViewId } from '@/v3/workspace/model';
import { PdfScreen } from '../PdfScreen';

const v3 = (scene: SectionScene, view: TeamViewId) =>
  payloadToExportModel(
    buildExportPayload(sectionPlan(scene, { canEdit: true, name: 'MNL Sunday Service // December 13, 2026 // 9AM' }), {
      view,
      includeKeyRoles: false,
    }),
  );

export default function SectionsPdf() {
  return (
    <PdfScreen
      exports={[
        { label: 'V3 export, All', model: v3('sections', 'all') },
        { label: 'V3 export, Band view, songs run over', model: v3('over', 'band') },
        { label: 'Classic export', model: buildRunsheetExportModel(sectionDetails('sections')) },
      ]}
    />
  );
}
