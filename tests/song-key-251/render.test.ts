import { writeFileSync } from 'fs';
import { sourcePlan } from '@/v3/actions/fixtures/data';
import { buildExportPayload } from '@/v3/actions/exportPayload';
import { payloadToExportModel } from '@/v3/actions/exportModel';
import { renderRunsheetPdf } from '@/lib/runsheetExport';

it('renders a made-up song with its stored key', async () => {
  const plan = sourcePlan();
  const title = 'Morning Lantern';
  const activity = { ...plan.activities[0], title, titleText: title, songKeys: 'Bb-B', section: undefined, people: [], teamNotes: [], fields: { ACTIVITYTITLE: title, SONGKEYS: 'Bb-B' } };
  const model = payloadToExportModel(buildExportPayload({ ...plan, activities: [activity], columns: [], keyRoles: [] }, { view: 'all', includeKeyRoles: false }));
  expect(model.rows[0].title).toBe('Morning Lantern (Bb-B)');
  const pdf = await renderRunsheetPdf(model);
  expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
  if (process.env.SONG_KEY_CAPTURE) writeFileSync(process.env.SONG_KEY_CAPTURE, pdf);
});
