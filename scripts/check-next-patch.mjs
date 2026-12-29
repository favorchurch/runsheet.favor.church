/**
 * Runs after `next build` (package.json "build") and stops the build when the app's own files lack the patch of
 * patches/next@15.5.14.patch. Without it a request to the server can be dropped with no error, a Save too, while the
 * page changes (issue 604). Drop this script together with the patch.
 *
 *   node scripts/check-next-patch.mjs [folder with the built files]
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const ID = '[\\w$]+';
/** The place in Next's queue where a page change takes over from the running request, as it is minified. */
const PLACE = new RegExp(`(${ID})\\.pending\\.discarded=!0[,;](${ID})\\.next=\\1\\.pending\\.next`, 'g');
/** What the patch adds right after it. */
const added = (queue, action) => [`${queue}.last===${queue}.pending&&(${queue}.last=${action})`, `if(${queue}.last===${queue}.pending)${queue}.last=${action}`];

/** How often the place is in a file's text, and how often with the patch. */
export function readPatch(text) {
  let places = 0;
  let patched = 0;
  for (const match of text.matchAll(PLACE)) {
    places += 1;
    const rest = text.slice(match.index + match[0].length).replace(/^[,;]/, '');
    if (added(match[1], match[2]).some((words) => rest.startsWith(words))) patched += 1;
  }
  return { places, patched };
}

/** Null when every copy in the built files has the patch, else what is wrong. */
export function checkBuild(folder) {
  const files = fs.existsSync(folder) ? fs.readdirSync(folder, { recursive: true }).map(String).filter((file) => file.endsWith('.js') && fs.statSync(path.join(folder, file)).isFile()) : [];
  let places = 0;
  let patched = 0;
  for (const file of files) {
    const found = readPatch(fs.readFileSync(path.join(folder, file), 'utf8'));
    places += found.places;
    patched += found.patched;
  }
  if (places === 0) return `Next's queue was not found in ${files.length} built files in ${folder}: this check has to be brought up to date (issue 604).`;
  if (patched < places) return `${places - patched} of ${places} copies of Next's queue in the build lack patches/next@15.5.14.patch: requests can be dropped (issue 604).`;
  return null;
}

// Node gives this file its real path, so the path it was called by is made real too: else a build in a linked folder skips the check.
if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const wrong = checkBuild(process.argv[2] ?? '.next/static/chunks');
  if (wrong) {
    console.error(wrong);
    process.exit(1);
  }
  console.log('The build has the patch for dropped requests (issue 604).');
}
