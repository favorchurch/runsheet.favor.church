import { readFileSync } from 'fs';
import { join } from 'path';

/* Issue 802: a Table on screen before its styles arrive is plain. So every page that can show one loads them itself. */

const imports = (path: string) => [...readFileSync(join(process.cwd(), 'src', path), 'utf8').matchAll(/^import '(.+)';$/gm)].map(([, name]) => name);

it.each(['app/(v3)/services/[channelId]/page.tsx', 'app/(v3)/runsheet/page.tsx'])('%s loads the styles of the editor and the Table with the page', (page) => {
  expect(imports(page)).toContain('@/v3/editor/styles');
  expect(imports('v3/editor/styles.ts')).toEqual(expect.arrayContaining(['./editor.css', '@/v3/bulk/bulk.css', '@/v3/songs/key/key.css', '@/v3/sync/sync.css']));
});
