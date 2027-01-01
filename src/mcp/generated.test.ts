import { describe, expect, it } from '@jest/globals';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** These files are generated from one shared source. An edit here would be lost, so it fails instead. */
describe('generated files', () => {
  it.each([
    'src/connect-ai/connect-ai.js',
    'src/connect-ai/own/connect-ai.js',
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

  it.each(['app-mcp.js', 'app-mcp.d.ts', 'app-mcp-proof.js', 'app-mcp-proof.d.ts'])('%s is of shared version 0.5.5', (name) => {
    const [banner] = readFileSync(path.join(process.cwd(), 'src/mcp/kernel', name), 'utf8').split('\n', 1);
    expect(banner).toContain('favor-app-mcp 0.5.5 ');
  });

  it.each([
    ['src/connect-ai/connect-ai.js', 'favor-connect-ai 1.1.0 '],
    ['src/connect-ai/react.js', 'favor-connect-ai 1.1.0.'],
    ['src/connect-ai/own/connect-ai.js', 'favor-connect-ai 1.3.0 '],
    ['src/connect-ai/own/react.js', 'favor-connect-ai 1.3.0.'],
  ])('%s is button %s', (file, marker) => {
    const head = readFileSync(path.join(process.cwd(), file), 'utf8').split('\n', 2).join('\n');
    expect(head).toContain(marker);
  });
});
