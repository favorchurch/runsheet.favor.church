import { describe, expect, it } from '@jest/globals';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** These files are generated from one shared source. An edit here would be lost, so it fails instead. */
describe('generated files', () => {
  it.each(['src/connect-ai/connect-ai.js', 'src/connect-ai/connect-page.js', 'src/mcp/chat-app.js'])('%s is as it was generated', (file) => {
    const text = readFileSync(path.join(process.cwd(), file), 'utf8');
    const [banner] = text.split('\n', 1);
    const body = text.slice(banner.length + 1);
    expect(banner).toContain(`sha256:${createHash('sha256').update(body).digest('hex')}.`);
  });
});
