import { describe, expect, it } from '@jest/globals';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** These files are generated from one shared source. An edit here would be lost, so it fails instead. */
describe('generated files', () => {
  it.each([
    'src/connect-ai/connect-ai.js',
    'src/mcp/chat-app.js',
    'src/mcp/kernel/app-mcp.js',
    'src/mcp/kernel/app-mcp.d.ts',
    'src/mcp/kernel/app-mcp-proof.js',
    'src/mcp/kernel/app-mcp-proof.d.ts',
  ])('%s is as it was generated', (file) => {
    const text = readFileSync(path.join(process.cwd(), file), 'utf8');
    const [banner] = text.split('\n', 1);
    const body = text.slice(banner.length + 1);
    expect(banner).toContain(`sha256:${createHash('sha256').update(body).digest('hex')}.`);
  });

  it.each(['app-mcp.js', 'app-mcp.d.ts', 'app-mcp-proof.js', 'app-mcp-proof.d.ts'])('%s is of shared version 0.5.0', (name) => {
    const [banner] = readFileSync(path.join(process.cwd(), 'src/mcp/kernel', name), 'utf8').split('\n', 1);
    expect(banner).toContain('favor-app-mcp 0.5.0 ');
  });
});
