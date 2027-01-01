/** Made-up songs in every shape the library holds, for the tests of the edit model. */

export const FACTS = {
  artist: '**Artist:** Quiet Harbor',
  ccli: '**CCLI:** 1234567',
  key: '**Key:** G',
  themes: '**Themes:** Trust, Rest',
  bpm: '**BPM:** 72',
  time: '**Time Signature:** 4/4',
};
const facts = Object.values(FACTS).join('\n');
export const VERSE = 'Paper lanterns over water\nSmall lights along the way';
export const CHORUS = 'Carry the morning in\nCarry it in';
const lyrics = `## Verse 1\n${VERSE}\n\n## Chorus\n${CHORUS}\n`;
export const VIDEO = 'https://youtu.be/madeUpVid01';
export const CHART = { label: 'Chord Chart (A)', url: 'https://files.example/chart-a.pdf' };
export const LEAD = { label: 'Lead Sheet', url: 'https://files.example/lead' };
const files = `- [${CHART.label}](${CHART.url})\n- [${LEAD.label}](${LEAD.url})\n`;
const video = `## YouTube\n${VIDEO}\n`;
const sheets = `## Sheet Music\n${files}`;

export const USUAL = `${facts}\n---\n${lyrics}\n---\n${video}\n${sheets}`;

export const SHAPES: Record<string, string> = {
  'the usual layout': USUAL,
  'no trailing line end': USUAL.trimEnd(),
  'Windows line ends': USUAL.replace(/\n/g, '\r\n'),
  'no divider at all': `${facts}\n${lyrics}\n${video}\n${sheets}`,
  'one divider, after the facts': `${facts}\n---\n${lyrics}\n${video}\n${sheets}`,
  'one divider, before the video': `${facts}\n${lyrics}\n---\n${video}\n${sheets}`,
  'three dividers': `${facts}\n---\n${lyrics}\n---\n${video}\n---\n${sheets}`,
  'lyrics with no heading': `${facts}\n---\n${VERSE}\n\n---\n${video}\n${sheets}`,
  'lyrics with no heading and no divider': `${facts}\n\n${VERSE}\n\n${video}\n${sheets}`,
  'a free line between the facts': USUAL.replace(FACTS.ccli, `${FACTS.ccli}\n(based on the recording by Quiet Harbor)`),
  'headings in capitals': USUAL.replace('## Verse 1', '## VERSE 1')
    .replace('## Chorus', '## CHORUS')
    .replace('## YouTube', '## YOUTUBE')
    .replace('## Sheet Music', '## SHEET MUSIC'),
  'a BPM with a point': USUAL.replace(FACTS.bpm, '**BPM:** 77.5'),
  'a BPM that is a time': USUAL.replace(FACTS.bpm, '**BPM:** 4/4'),
  'a time that is a number': USUAL.replace(FACTS.time, '**Time Signature:** 144'),
  'other labels': USUAL.replace('**Key:**', '**Original Key:**').replace('**BPM:**', '**Tempo:**').replace('**Time Signature:**', '**Time:**'),
};

/** Lines with their endings. */
const linesOf = (text: string) => text.match(/[^\n]*\n|[^\n]+$/g) ?? [];

/** The lines one text has and the other has not, in order: everything else is byte for byte the same. */
export function lineDiff(before: string, after: string): { removed: string[]; added: string[] } {
  const a = linesOf(before);
  const b = linesOf(after);
  const bare = (line: string) => line.replace(/\r?\n$/, '');
  // A last line that gains its ending because something now follows, or loses it, is the same line.
  const same = (x: string, y: string) => x === y || ((!x.endsWith('\n') || !y.endsWith('\n')) && bare(x) === bare(y));
  const length = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      length[i][j] = same(a[i], b[j]) ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
    }
  }
  const removed: string[] = [];
  const added: string[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(a[i], b[j])) {
      i++;
      j++;
    } else if (j >= b.length || (i < a.length && length[i + 1][j] >= length[i][j + 1])) removed.push(bare(a[i++]));
    else added.push(bare(b[j++]));
  }
  return { removed, added };
}
