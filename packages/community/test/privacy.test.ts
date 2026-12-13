import {
  existsSync,
  linkSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FsFileSource, resolveWorkspaceRoot } from '@nglaunch/core';
import { runCliProcess, startMcp } from '@nglaunch/test-harness';
import { afterAll, expect, it } from 'vitest';
import { readInputFile, writeOutputFile } from '../src/io.js';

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

it('refuses traversal, network and linked parent outputs while permitting explicit reports', async () => {
  const out = join(root, 'reports');
  mkdirSync(out);
  symlinkSync(out, join(root, 'redirect'), process.platform === 'win32' ? 'junction' : 'dir');
  for (const name of [
    'redirect/scan.json',
    '../scan.json',
    '.env.backup',
    '.Git/config',
    'NODE_MODULES/package.json',
    '//host/test',
    'C:relative',
    'report.json:stream',
    'NUL',
    'report.',
  ]) {
    await expect(writeOutputFile(root, name, 'blocked')).rejects.toThrow();
  }
  expect(existsSync(join(out, 'scan.json'))).toBe(false);
  const file = join(out, 'scan.json');
  await writeOutputFile(root, file, 'one');
  await writeOutputFile(root, file, 'two');
  expect(readFileSync(file, 'utf8')).toBe('two');
  if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
});
it('checks aliases, hard links, malformed paths and sensitive roots', async () => {
  const src = new FsFileSource(await resolveWorkspaceRoot(root));
  linkSync(join(root, '.env.audit'), join(root, 'linked.json'));
  await expect(resolveWorkspaceRoot(join(root, 'alias'))).rejects.toThrow();
  for (const name of [
    'linked.json',
    '.envrc',
    'tokens.json',
    '.GIT/config',
    'application_default_credentials.json',
    'credentials.json',
    'secret\\device.key',
    'dir/x\ny.json',
  ]) {
    await expect(src.readText(name)).rejects.toThrow();
    await expect(readInputFile(root, name)).rejects.toThrow();
  }
  expect(src.accessed.size).toBe(0);
});
it('scrubs synthetic tokens in CLI validation errors', () => {
  const canary = ['npm', 'B'.repeat(36)].join('_');
  const r = runCliProcess('community', ['doctor', '--format', canary]);
  expect(r.code).toBe(2);
  expect(r.stderr + r.stdout).not.toContain(canary);
});
