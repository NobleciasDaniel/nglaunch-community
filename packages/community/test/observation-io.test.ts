import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it } from 'vitest';
import { createHelpers, readInputFile } from '../src/index.js';

const root = realpathSync(mkdtempSync(join(tmpdir(), 'nglaunch-observation-inputs-')));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const ctx = { schemaVersion: '1.0.0', executionId: 'synthetic', revision: '1'.repeat(40) };
const row = { project: 'workspace', ruleId: 'NGL-O023' };
const files = { requirements: 'checks.json', observations: 'facts.json' };
const helpers = createHelpers({
  root,
  edition: 'community',
  extraRules: [],
  maxResponseBytes: 65536,
  timeoutMs: 5000,
  log: () => {},
});
const run = (f = files) => helpers.runScan(['configuration'], new AbortController().signal, undefined, f);
it('keeps MCP observations inside the authorized root and never reuses old facts', async () => {
  writeFileSync(join(root, 'package.json'), '{"name":"demo","version":"1.0.0"}');
  writeFileSync(
    join(root, files.requirements),
    JSON.stringify({ ...ctx, checks: [{ ...row, source: 'report', policy: { tool: 'jest', major: 29 } }] }),
  );
  for (const flag of ['codeCoverage', 'coverage']) {
    writeFileSync(
      join(root, files.observations),
      JSON.stringify({
        ...ctx,
        observations: [
          { ...row, complete: true, data: { layer: 'final-argv', version: '29.7.0', flags: [flag] } },
        ],
      }),
    );
    expect((await run()).observations!.checks[0]!.status).toBe(flag === 'coverage' ? 'pass' : 'risk');
  }
  await expect(run({ ...files, observations: '../facts.json' })).rejects.toThrow();
  expect((await readInputFile(root, files.observations, 1024, true)).text).toContain('coverage');
});
it.skipIf(process.platform === 'win32')('refuses JSON symlink aliases in both transports', async () => {
  writeFileSync(join(root, 'sample.json'), '{}');
  symlinkSync('sample.json', join(root, 'linked.json'));
  await expect(run({ ...files, requirements: 'linked.json' })).rejects.toThrow(/symbolic/);
  await expect(readInputFile(root, 'linked.json', 1024, true)).rejects.toThrow(/symbolic/);
});

it('accepts a canonical workspace root but rejects a nested directory alias on all platforms', async () => {
  const nested = join(root, 'direct');
  mkdirSync(nested);
  writeFileSync(
    join(nested, files.requirements),
    JSON.stringify({ ...ctx, checks: [{ ...row, source: 'report', policy: { tool: 'jest', major: 29 } }] }),
  );
  writeFileSync(join(nested, files.observations), JSON.stringify({ ...ctx, observations: [] }));
  const inputs = (folder: string) => ({
    requirements: folder + '/checks.json',
    observations: folder + '/facts.json',
  });
  expect((await run(inputs('direct'))).observations!.checks[0]!.status).toBe('unknown');
  symlinkSync(nested, join(root, 'alias'), process.platform === 'win32' ? 'junction' : 'dir');
  await expect(run(inputs('alias'))).rejects.toThrow(/symbolic/);
});
