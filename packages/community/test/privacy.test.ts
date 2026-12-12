import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsFileSource, resolveWorkspaceRoot } from '@nglaunch/core';
import { runCliProcess, startMcp } from '@nglaunch/test-harness';
import { afterAll, expect, it } from 'vitest';
import { readInputFile } from '../src/io.js';

const root = mkdtempSync(join(tmpdir(), 'nglaunch-private-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const marker = 'synthetic-private-canary';
mkdirSync(join(root, '.aws'));
writeFileSync(join(root, '.aws', 'config.json'), marker);
writeFileSync(join(root, '.env.audit'), JSON.stringify({ name: marker, private: true, version: '1.0.0' }));
writeFileSync(join(root, 'allowed.json'), '{}');
symlinkSync(join(root, '.env.audit'), join(root, 'package.json'), 'file');
symlinkSync(join(root, '.aws'), join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
symlinkSync(join(root, 'allowed.json'), join(root, 'ok.json'), 'file');

it('denies sensitive destinations before reading through a file or directory alias', async () => {
  const src = new FsFileSource(await resolveWorkspaceRoot(root));
  for (const name of ['package.json', 'alias/config.json', '.env.audit']) {
    await expect(src.readText(name)).rejects.toMatchObject({ code: 'E_PATH_DENIED' });
  }
  expect(src.accessed.size).toBe(0);
  expect(await src.readText('ok.json')).toBe('{}');
});
it('applies the same privacy rules to explicit CLI inputs', async () => {
  for (const name of ['package.json', 'alias/config.json', '.env.audit'])
    await expect(readInputFile(root, name)).rejects.toMatchObject({ code: 'E_PATH_DENIED' });
  expect((await readInputFile(root, 'ok.json')).text).toBe('{}');
});
it('discloses no denied content through CLI, stderr or MCP', async () => {
  const r = runCliProcess('community', ['doctor', '-w', root, '--format', 'json']);
  expect(r.stdout + r.stderr).not.toContain(marker);
  expect(r.stdout + r.stderr).toContain('E_PATH_DENIED');
  const s = await startMcp('community', root);
  try {
    const result = await s.client.callTool({ name: 'workspace_health', arguments: {} });
    expect(JSON.stringify(result) + s.stderr()).not.toContain(marker);
  } finally {
    await s.close();
  }
});
