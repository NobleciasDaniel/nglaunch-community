import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { FsFileSource, parseContractJson, ScanResult } from '@nglaunch/core';
import { afterAll, describe, expect, it } from 'vitest';
import { loadObservations, type ObservationInputs, scan } from '../src/index.js';
import samples from './observation-samples.json' with { type: 'json' };

const dir = realpathSync(mkdtempSync(join(tmpdir(), 'nglaunch-obs-')));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
function put(path: string, data: unknown) {
  const file = join(dir, path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(data));
}
put('package.json', { name: 'demo', version: '1.0.0' });
const context = { schemaVersion: '1.0.0' as const, executionId: 'synthetic', revision: 'a'.repeat(40) };
type Id = keyof typeof samples;
function input(ruleId: Id, side: 'before' | 'after' = 'before'): ObservationInputs {
  const { policy } = samples[ruleId],
    scope = { ruleId, project: 'workspace' };
  return structuredClone({
    requirements: { ...context, checks: [{ ...scope, source: 'report', policy }] },
    report: { ...context, observations: [{ ...scope, complete: true, data: samples[ruleId][side] }] },
  });
}
const run = async (observations?: ObservationInputs, source = new FsFileSource(dir)) => {
  const { result } = await scan({ source, edition: 'community', command: 'doctor', observations });
  return ScanResult.parse(result);
};
const assess = async (o: ObservationInputs) => (await run(o)).observations!.checks[0]!.status;
const files = { requirements: 'checks.json', observations: 'facts.json' };
const decode = (o: ObservationInputs) =>
  loadObservations(files, async (p) => JSON.stringify(p === files.requirements ? o.requirements : o.report));
describe('explicit observation contract', () => {
  it('leaves standard scans unchanged', async () => {
    expect(await loadObservations({}, async () => undefined)).toBeUndefined();
    expect((await run()).observations).toBeUndefined();
  });
  for (const id of Object.keys(samples) as Id[]) {
    it(id + ' links risk to its evidence and verifies the corrected state', async () => {
      const o = input(id),
        a = await run(await decode(o)),
        b = await run(await decode(input(id, 'after')));
      const row = a.observations!.checks[0]!;
      expect(row.status).toBe('risk');
      const f = a.findings.find((x) => x.ruleId === id)!;
      expect(f.fingerprint).toBe(row.fingerprint);
      expect(f.evidence[1]?.pointer).toBe('/observations/0/data');
      expect(b.observations!.checks[0]).toMatchObject({ status: 'pass', fingerprint: row.fingerprint });
      expect(b.findings.some((x) => x.ruleId === id)).toBe(false);
    });
    it(id + ' has no implicit pass for missing, stale, duplicate or malformed facts', async () => {
      for (const change of [
        (o: ObservationInputs) => {
          delete o.report;
        },
        (o: ObservationInputs) => {
          o.report!.revision = 'b'.repeat(40);
        },
        (o: ObservationInputs) => {
          o.report!.executionId = 'other';
        },
        (o: ObservationInputs) => {
          o.report!.observations.push(o.report!.observations[0]!);
        },
        (o: ObservationInputs) => {
          o.report!.observations = [];
        },
        (o: ObservationInputs) => {
          o.report!.observations[0]!.complete = false;
        },
        (o: ObservationInputs) => {
          o.report!.observations[0]!.data = {};
        },
        (o: ObservationInputs) => {
          o.requirements.checks[0]!.project = 'absent';
        },
      ]) {
        const o = input(id, 'after');
        change(o);
        expect(await assess(o)).toBe('unknown');
      }
    });
  }
  it('rejects duplicate keys, special names, oversized, deep and relaxed documents', () => {
    for (const t of [
      '{"x":1,"\\u0078":2}',
      '{"__proto__":null}',
      '{"constructor":{}}',
      '[]//x',
      '[1,]',
      '['.repeat(17) + ']'.repeat(17),
      ' '.repeat(1048577),
    ])
      expect(() => parseContractJson(t)).toThrow();
  });
  it('rejects ambiguous requirements, unexpected facts and invalid policies', async () => {
    const o = input('NGL-O004');
    o.requirements.checks.push(o.requirements.checks[0]!);
    await expect(decode(o)).rejects.toThrow(/Duplicate/);
    o.requirements.checks.pop();
    o.report!.observations[0]!.project = 'other';
    await expect(decode(o)).rejects.toThrow(/matching/);
    o.requirements.checks[0]!.policy = { reserved: ['/../'] };
    await expect(run(o)).rejects.toThrow(/policy/);
    o.requirements.checks[0]!.ruleId = 'NGL-O999';
    await expect(run(o)).rejects.toThrow(/unavailable/);
    const r = input('NGL-O023');
    r.requirements.checks[0]!.source = 'workspace';
    await expect(run(r)).rejects.toThrow(/requires a report/);
  });
  it('refuses non-JSON and denied paths before invoking a reader', async () => {
    for (const requirements of ['.env.json', 'tool.ts', 'tool.js', 'tool.txt'])
      await expect(
        loadObservations({ requirements }, async () => {
          throw new Error('unexpected read');
        }),
      ).rejects.toThrow(/allowed/);
    await expect(loadObservations({ observations: 'facts.json' }, async () => undefined)).rejects.toThrow(
      /requirements/,
    );
    await expect(loadObservations(files, async () => undefined)).rejects.toThrow(/not found/);
    await expect(loadObservations(files, async () => '{}')).rejects.toThrow(/requirements/);
    const req = JSON.stringify(input('NGL-O013').requirements);
    await expect(
      loadObservations(files, async (p) => (p === files.requirements ? req : '{}')),
    ).rejects.toThrow(/report/);
    expect(await loadObservations({ requirements: files.requirements }, async () => req)).toEqual({
      requirements: JSON.parse(req),
    });
  });
  it('keeps incomplete or unsupported observations inconclusive', async () => {
    const patches: Partial<Record<Id, Record<string, unknown>>> = {
      'NGL-O004': { mapping: 'dynamic' },
      'NGL-O010': { packages: [] },
      'NGL-O011': { format: 'other' },
      'NGL-O012': { effectiveRoot: 'other' },
      'NGL-O013': { source: 'candidates' },
      'NGL-O014': { mode: 'conditional' },
      'NGL-O023': { layer: 'nx-config' },
      'NGL-O025': { origin: 'inferred' },
    };
    for (const id of Object.keys(patches) as Id[]) {
      const o = input(id);
      Object.assign(o.report!.observations[0]!.data, patches[id]);
      expect(await assess(o)).toBe('unknown');
    }
  });
  it('preserves legitimate duplicates at one root and confirmed exclusions', async () => {
    const o = input('NGL-O013');
    const a = samples['NGL-O013'].after.entries[0]!;
    o.report!.observations[0]!.data.entries = [a, a, { ...a, root: 'dist/app', included: false }];
    expect(await assess(o)).toBe('pass');
  });
  it('never treats inferred manager data or a different directory as a lookup', async () => {
    const o = input('NGL-O025', 'after'),
      d = o.report!.observations[0]!.data;
    o.requirements.checks[0]!.policy.requireLookup = true;
    expect(await assess(o)).toBe('unknown');
    d.lookup = 'absent';
    expect(await assess(o)).toBe('risk');
    d.root = 'other';
    expect(await assess(o)).toBe('unknown');
  });
});
describe('workspace metadata', () => {
  async function local(id: Id, extra: Record<string, unknown> = {}, project = 'workspace') {
    const o = input(id);
    delete o.report;
    const row = o.requirements.checks[0]!;
    row.source = 'workspace';
    row.project = project;
    Object.assign(row.policy, extra);
    const source = new FsFileSource(dir);
    const r = await run(o, source);
    expect([...source.accessed].filter((p) => /\.(ts|js|css)$/.test(p))).toEqual([]);
    return r.observations!.checks[0]!.status;
  }
  it('reads literal media paths and configuration overrides only', async () => {
    put('angular.json', {
      version: 1,
      projects: {
        app: {
          root: 'apps/a',
          projectType: 'application',
          architect: {
            build: {
              builder: '@angular/build:application',
              options: { outputPath: { base: 'dist/app', media: 'media' } },
              configurations: { prod: { outputPath: { base: 'dist/app', media: 'static' } } },
            },
          },
        },
      },
    });
    expect(await local('NGL-O004', {}, 'app')).toBe('risk');
    expect(await local('NGL-O004', { configuration: 'prod' }, 'app')).toBe('pass');
    expect(await local('NGL-O004', { configuration: 'missing' }, 'app')).toBe('unknown');
  });
  it('checks consumers, manifest ownership and exact exports without reading sources', async () => {
    const policy = { imports: [{ owner: 'root', name: 'clsx', scope: 'runtime' }] };
    const manifest = {
      name: '@tienda/plugin',
      version: '1.0.0',
      workspaces: ['apps/*'],
      exports: { '.': './index.js' },
      devDependencies: { clsx: '1.0.0' },
    };
    put('package.json', manifest);
    put('apps/tienda/package.json', { name: 'tienda', dependencies: { '@angular/core': '19.2.15' } });
    expect(await local('NGL-O010', policy)).toBe('risk');
    expect(await local('NGL-O012', { effectiveRoot: 'root' })).toBe('risk');
    expect(await local('NGL-O012', { effectiveRoot: 'apps/tienda' })).toBe('pass');
    expect(await local('NGL-O014')).toBe('risk');
    put('package.json', {
      ...manifest,
      dependencies: { clsx: '1.0.0' },
      exports: { './extra': './extra.js' },
    });
    expect(await local('NGL-O010', policy)).toBe('pass');
    expect(await local('NGL-O014')).toBe('risk');
    put('extra.js', 'never executed');
    expect(await local('NGL-O014')).toBe('pass');
    put('package.json', { ...manifest, exports: { './*': './*.js' } });
    expect(await local('NGL-O014')).toBe('unknown');
  });
  it('compares only confirmed active roots before Nx name deduplication', async () => {
    put('nx.json', {});
    for (const root of ['apps/a', 'apps/b'])
      put(root + '/project.json', { name: 'ofertas', root, targets: {} });
    expect(await local('NGL-O013')).toBe('unknown');
    expect(await local('NGL-O013', { activeRoots: ['apps/a', 'apps/b'] })).toBe('risk');
    expect(await local('NGL-O013', { activeRoots: ['apps/a'] })).toBe('pass');
    expect(await local('NGL-O013', { activeRoots: ['apps/c'] })).toBe('unknown');
  });
  it('requires a compatible unambiguous native slot in npm v3', async () => {
    const { pkg, version } = samples['NGL-O011'].policy;
    function lock(extra: object) {
      put('package-lock.json', {
        name: 'demo',
        lockfileVersion: 3,
        packages: {
          '': { dependencies: { rollup: version } },
          'node_modules/rollup': { version, optionalDependencies: { [pkg]: version } },
          ...extra,
        },
      });
    }
    lock({});
    expect(await local('NGL-O011')).toBe('risk');
    const v = { version, os: ['linux'], cpu: ['x64'] };
    lock({ ['node_modules/' + pkg]: v });
    expect(await local('NGL-O011')).toBe('pass');
    lock({ ['node_modules/' + pkg]: { ...v, libc: ['glibc'] } });
    expect(await local('NGL-O011')).toBe('pass');
    lock({ ['node_modules/' + pkg]: { ...v, libc: ['musl'] } });
    expect(await local('NGL-O011')).toBe('risk');
    lock({ ['node_modules/other/node_modules/' + pkg]: v, ['node_modules/nested/node_modules/' + pkg]: v });
    expect(await local('NGL-O011')).toBe('unknown');
    lock({ ['node_modules/other/node_modules/' + pkg]: v });
    expect(await local('NGL-O011')).toBe('unknown');
  });
  it('separates similar prefixes and defers unknown builders and import ownership', async () => {
    const o = input('NGL-O004');
    o.report!.observations[0]!.data.media = '/media-v2/';
    expect(await assess(o)).toBe('pass');
    o.report!.observations[0]!.data.media = '/media/site/';
    expect(await assess(o)).toBe('risk');
    put('angular.json', {
      version: 1,
      projects: {
        app: {
          root: '',
          projectType: 'application',
          architect: {
            build: { builder: 'custom:build', options: { outputPath: { base: 'dist', media: 'media' } } },
          },
        },
      },
    });
    expect(await local('NGL-O004', {}, 'app')).toBe('unknown');
    const use = input('NGL-O010');
    use.requirements.checks[0]!.policy.ownership = 'shared';
    expect(await assess(use)).toBe('unknown');
    use.requirements.checks[0]!.policy.ownership = 'each-package';
    use.report!.observations[0]!.data.imports = [
      { owner: 'packages/cart', name: 'clsx', scope: 'unresolved' },
    ];
    expect(await assess(use)).toBe('unknown');
  });
  it('requires actual lookup evidence on request', async () => {
    const o = input('NGL-O012', 'after');
    o.requirements.checks[0]!.policy.requireLookup = true;
    expect(await assess(o)).toBe('unknown');
    const d = o.report!.observations[0]!.data;
    d.lookup = 'absent';
    expect(await assess(o)).toBe('unknown');
    const resolution = {
      owner: 'apps/tienda',
      dependency: '@angular/core',
      graphExit: 0,
      installed: '21.2.4',
      cli: '21.2.2',
      manifestSha256: 'a'.repeat(64),
    };
    d.resolution = resolution;
    expect(await assess(o)).toBe('unknown');
    d.manifests = [{ root: 'apps/tienda', packages: ['@angular/core'], sha256: 'a'.repeat(64) }];
    expect(await assess(o)).toBe('risk');
    for (const patch of [
      { owner: 'root' },
      { dependency: 'other' },
      { graphExit: 1 },
      { installed: null },
      { manifestSha256: 'c'.repeat(64) },
      { manifestSha256: 'bad' },
    ]) {
      d.resolution = { ...resolution, ...patch };
      expect(await assess(o)).toBe('unknown');
    }
    d.resolution = resolution;
    o.report!.observations[0]!.data.lookup = 'present';
    expect(await assess(o)).toBe('pass');
  });
  it('distinguishes a temporary manifest warning from a failed installation', async () => {
    const o = input('NGL-O025', 'after'),
      p = o.requirements.checks[0]!.policy,
      d = o.report!.observations[0]!.data;
    const target = { target: '@angular/cli', version: '16.2.14' };
    p.install = target;
    p.requireLookup = true;
    const install = {
      ...target,
      role: 'temporary',
      root: 'temp-cli-install',
      manager: 'yarn',
      managerVersion: '4.2.2',
      declaration: 'absent',
      options: ['no-lockfile'],
      status: 'error',
      exit: 1,
      diagnostic: 'syntax',
    };
    expect(await assess(o)).toBe('unknown');
    d.installation = install;
    const result = (await run(o)).observations!.checks[0]!;
    expect(result.status).toBe('risk');
    expect(result.detail).toMatch(/temporary.*syntax.*--no-lockfile.*Application lookup unobserved/);
    d.installation = { ...install, declaration: 'present' };
    expect(await assess(o)).toBe('risk');
    const good = { ...install, exit: 0, status: 'ok', diagnostic: 'none', options: [] };
    d.installation = good;
    expect(await assess(o)).toBe('unknown');
    d.lookup = 'present';
    expect(await assess(o)).toBe('pass');
    d.lookup = 'absent';
    expect(await assess(o)).toBe('risk');
    d.lookup = 'present';
    for (const patch of [
      { status: 'cancelled' },
      { role: 'application' },
      { target: 'other' },
      { version: '16.2.15' },
      { root: 'root' },
      { options: ['--auth=secret'] },
      { exit: 1 },
      { diagnostic: 'network' },
    ]) {
      d.installation = { ...good, ...patch };
      expect(await assess(o)).toBe('unknown');
    }
    d.installation = { ...install, diagnostic: 'network' };
    expect((await run(o)).observations!.checks[0]!.detail).not.toContain('--no-lockfile');
  });
  it('reports disabled checks as incomplete', async () => {
    put('nglaunch.config.json', { rules: { 'NGL-O004': { enabled: false } } });
    expect(await assess(input('NGL-O004', 'after'))).toBe('unknown');
  });
});
