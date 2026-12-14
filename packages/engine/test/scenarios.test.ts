import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { buildWorkspaceModel } from '@nglaunch/adapters';
import { FsFileSource, NgLaunchError, ScanResult } from '@nglaunch/core';
import { afterAll, describe, expect, it } from 'vitest';
import {
  allRuleMeta,
  buildAuditReport,
  explainPackage,
  explainRule,
  loadConfig,
  scan,
} from '../src/index.js';

const REPO = resolve(import.meta.dirname, '../../..');
const NOW = new Date('2026-12-11T00:00:00Z');
const tmp = mkdtempSync(join(tmpdir(), 'nglaunch-scn-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));
let n = 0;

type Files = Record<string, string | object>;
function ws(files: Files, copy: Record<string, string> = {}): string {
  const dir = join(tmp, `w${n++}`);
  mkdirSync(dir, { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, rel)), { recursive: true });
    writeFileSync(join(dir, rel), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  }
  for (const [rel, from] of Object.entries(copy)) cpSync(resolve(REPO, from), join(dir, rel));
  return realpathSync.native(dir);
}
async function run(dir: string, extra: Partial<Parameters<typeof scan>[0]> = {}) {
  const out = await scan({
    source: new FsFileSource(dir),
    edition: 'community',
    command: 'doctor',
    now: NOW,
    redactRoot: dir,
    ...extra,
  });
  expect(() => ScanResult.parse(out.result)).not.toThrow();
  return { ...out, ids: new Set(out.result.findings.map((f) => f.ruleId)) };
}
const ng = (v: string, extra: Record<string, string> = {}) => ({
  '@angular/core': v,
  '@angular/common': v,
  '@angular/compiler': v,
  ...extra,
});

describe('workspace scenarios', () => {
  it('pnpm workspace with angular.json, missing roots/files, packageManager mismatch and multiple lockfiles', async () => {
    const dir = ws(
      {
        'package.json': {
          name: 'p',
          packageManager: 'yarn@4.5.0',
          volta: { node: '18.10.0' },
          dependencies: ng('17.3.0', { rxjs: '7.8.2', 'zone.js': '0.14.10', tslib: '2.9.1' }),
          devDependencies: { typescript: '5.4.5' },
        },
        'pnpm-workspace.yaml': 'packages:\n  - "projects/{a,b}"\n',
        'projects/a/package.json': { name: 'a', version: '1.0.0' },
        'projects/b/package.json': { name: 'b', version: '1.0.0' },
        'package-lock.json': { lockfileVersion: 3, packages: { '': { name: 'p' } } },
        '.nvmrc': 'v20.11.1\n',
        '.gitlab-ci.yml': 'image: node:16-alpine\ntest:\n  script: [npm test]\n',
        'tsconfig.json': '{ "compilerOptions": { "strict": true } }',
        'tsconfig.broken.json': '{ "compilerOptions": ',
        'angular.json': {
          version: 1,
          projects: {
            app: {
              projectType: 'application',
              root: 'projects/missing',
              sourceRoot: 'projects/missing/src',
              architect: {
                build: {
                  builder: '@angular-devkit/build-angular:browser',
                  options: { tsConfig: 'tsconfig.json', main: 'nope/main.ts', styles: ['nope.css'] },
                },
              },
            },
          },
        },
      },
      { 'pnpm-lock.yaml': 'fixtures/integration/lock-pnpm/pnpm-lock.yaml' },
    );
    const { ids, result, model } = await run(dir);
    expect(model.manifests.map((m) => m.name).sort()).toEqual(['a', 'b', 'p']);
    for (const id of [
      'NGL-W001',
      'NGL-W003',
      'NGL-G004',
      'NGL-G005',
      'NGL-G007',
      'NGL-G008',
      'NGL-G009',
      'NGL-W006',
    ])
      expect(ids, `${id} in ${[...ids]}`).toContain(id);
    expect(model.ciNode.some((c) => c.path === '.gitlab-ci.yml')).toBe(true);
    expect(JSON.stringify(result)).not.toContain(dir);
  });

  it("Yarn Plug'n'Play: detects PnP without reading .pnp.cjs", async () => {
    const dir = ws(
      {
        'package.json': {
          name: 'b',
          packageManager: 'yarn@4.19.0',
          dependencies: ng('17.3.0', { rxjs: '7.8.2', 'zone.js': '0.14.10', tslib: '2.9.1' }),
          devDependencies: { typescript: '5.4.5' },
        },
        '.pnp.cjs': 'throw new Error("must never be evaluated or read")',
        '.yarnrc.yml': 'npmAuthToken: secret-should-not-be-read\n',
      },
      { 'yarn.lock': 'fixtures/integration/lock-berry/yarn.lock' },
    );
    const { model, result } = await run(dir);
    expect(model.pnp).toBe(true);
    expect(model.primaryLockfile?.manager).toMatch(/^yarn/);
    expect(JSON.stringify(result)).not.toContain('secret-should-not-be-read');
    expect(JSON.stringify(result)).toMatch(/Plug'n'Play/);
  });

  it('npm lockfile v1, v2 and unsupported versions', async () => {
    const manifest = { name: 'x', dependencies: { '@angular/core': '17.3.0', rxjs: '7.8.2' } };
    const v1 = ws({
      'package.json': manifest,
      'package-lock.json': {
        lockfileVersion: 1,
        dependencies: {
          '@angular/core': { version: '17.3.0', requires: { tslib: '^2.3.0' } },
          rxjs: {
            version: '7.8.2',
            requires: { tslib: '^2.1.0' },
            dependencies: { tslib: { version: '2.1.0' } },
          },
          tslib: { version: '2.9.1' },
        },
      },
    });
    const r1 = await run(v1);
    expect(r1.model.graph?.versionsOf('tslib').sort()).toEqual(['2.1.0', '2.9.1']);
    expect(r1.result.coverage.find((c) => c.analysis === 'peer-metadata')?.status).not.toBe('pass');
    const v2 = ws({
      'package.json': manifest,
      'package-lock.json': {
        lockfileVersion: 2,
        packages: {
          '': manifest,
          'node_modules/@angular/core': { version: '17.3.0', peerDependencies: { rxjs: '^6.5.3 || ^7.4.0' } },
          'node_modules/rxjs': { version: '7.8.2' },
          'node_modules/broken': {},
        },
      },
    });
    const r2 = await run(v2);
    expect(r2.model.graph?.versionsOf('@angular/core')).toEqual(['17.3.0']);
    const v9 = ws({ 'package.json': manifest, 'package-lock.json': { lockfileVersion: 9 } });
    expect((await run(v9)).ids).toContain('NGL-W007');
    const empty = ws({ 'package.json': manifest, 'package-lock.json': { lockfileVersion: 3 } });
    expect((await run(empty)).ids).toContain('NGL-W007');
  });

  it('reads installed manifests only when requested', async () => {
    const dir = ws(
      {
        'node_modules/@angular/core/package.json': { name: '@angular/core', version: '17.3.0' },
        'node_modules/typescript/package.json': { name: 'typescript', version: '5.9.2' },
      },
      {
        'package.json': 'fixtures/integration/lock-npm/package.json',
        'package-lock.json': 'fixtures/integration/lock-npm/package-lock.json',
      },
    );
    const off = await run(dir);
    expect(off.model.installed.size).toBe(0);
    const on = await run(dir, { readInstalled: true });
    expect(on.model.installed.get('typescript')?.version).toBe('5.9.2');
  });

  it('compatibility: TS/RxJS/zone mismatches, tooling major, uncovered and unsupported versions, overrides', async () => {
    const a = await run(
      ws({
        'package.json': {
          name: 'c',
          engines: { node: '>=16' },
          dependencies: ng('18.2.0', { rxjs: '6.0.0', 'zone.js': '0.11.0' }),
          devDependencies: {
            typescript: '4.9.5',
            '@angular/cli': '17.3.0',
            '@angular-devkit/build-angular': '17.3.0',
          },
          overrides: { '@angular/core': '18.1.0' },
        },
      }),
    );
    for (const id of ['NGL-C002', 'NGL-C003', 'NGL-C010', 'NGL-C009', 'NGL-C004', 'NGL-D004'])
      expect(a.ids, `${id} in ${[...a.ids]}`).toContain(id);
    const future = await run(ws({ 'package.json': { name: 'f', dependencies: ng('99.0.0') } }));
    expect(future.ids).toContain('NGL-C007');
    const old = await run(ws({ 'package.json': { name: 'o', dependencies: ng('12.2.0') } }));
    expect(old.ids).toContain('NGL-C008');
  });

  it('tsconfig cycles and non-Angular workspaces', async () => {
    const cyc = await run(
      ws({
        'package.json': { name: 't', dependencies: ng('19.2.0') },
        'tsconfig.json': { extends: './tsconfig.a.json' },
        'tsconfig.a.json': { extends: './tsconfig.json' },
      }),
    );
    expect(cyc.ids).toContain('NGL-G002');
    const plain = await run(ws({ 'package.json': { name: 'plain', dependencies: { lodash: '4.17.21' } } }));
    expect(plain.ids).toContain('NGL-W005');
    const nothing = await run(ws({ 'README.md': 'hi' }));
    expect(nothing.result.summary).toBeDefined();
  });

  it('honors nglaunch.config.json (disable, severity, suppression) and rejects invalid config', async () => {
    const files = { 'package.json': { name: 'cfg', dependencies: ng('12.2.0') } };
    const dir = ws({
      ...files,
      'nglaunch.config.json': {
        rules: { 'NGL-W002': { enabled: false }, 'NGL-C008': { severity: 'info' }, junk: 1 },
        suppressions: [{ rule: 'NGL-C001', reason: 'accepted for now', expires: '2099-01-01' }],
      },
    });
    const r = await run(dir);
    expect(r.ids).not.toContain('NGL-W002');
    expect(r.result.findings.find((f) => f.ruleId === 'NGL-C008')?.severity).toBe('info');
    expect((await run(dir, { noConfig: true })).ids).toContain('NGL-W002');
    for (const bad of [
      '[]',
      JSON.stringify({ suppressions: [{ rule: 'NGL-C001' }] }),
      JSON.stringify({ suppressions: [{ rule: 'NGL-C001', reason: 'valid', expires: 'tomorrow' }] }),
    ]) {
      const d = ws({ ...files, 'nglaunch.config.json': bad });
      await expect(loadConfig(new FsFileSource(d))).rejects.toThrow(NgLaunchError);
    }
  });

  it('category and project filtering, cancellation', async () => {
    const dir = realpathSync.native(resolve(REPO, 'fixtures/synthetic/nx-monorepo'));
    const only = await run(dir, { categories: ['configuration'], projects: ['shop'] });
    expect(only.result.findings.every((f) => f.category === 'configuration')).toBe(true);
    expect(only.result.findings.some((f) => f.project === 'admin')).toBe(false);
    const ac = new AbortController();
    ac.abort();
    await expect(run(dir, { signal: ac.signal })).rejects.toThrow(/cancel/i);
  });
});

describe('more compatibility branches', () => {
  it('Nx matrix: unknown pairs, plugin drift and aligned versions', async () => {
    const unknown = await run(
      ws({
        'package.json': {
          name: 'n',
          dependencies: ng('22.3.0', { rxjs: '7.8.2' }),
          devDependencies: { nx: '22.3.0', '@nx/angular': '22.1.0', '@nx/js': '22.3.0', typescript: '5.9.3' },
        },
        'nx.json': { plugins: ['@nx/js/typescript', { plugin: '@nx/angular/plugin' }] },
      }),
    );
    expect(unknown.ids).toContain('NGL-C005');
    const ok = await run(
      ws({
        'package.json': {
          name: 'n2',
          dependencies: ng('20.1.0', { rxjs: '7.8.2', 'zone.js': '0.15.1' }),
          devDependencies: { nx: '21.3.0', '@nx/angular': '21.3.0', typescript: '5.8.3' },
        },
        'nx.json': {},
      }),
    );
    expect(ok.ids).not.toContain('NGL-C005');
    expect(ok.ids).not.toContain('NGL-C006');
    const ranges = await run(
      ws({
        'package.json': {
          name: 'n3',
          dependencies: { '@angular/core': '^19.0.0', '@angular/common': '~19.1.0', rxjs: 'latest' },
          devDependencies: { typescript: 'github:microsoft/TypeScript', nx: 'workspace:*' },
        },
      }),
    );
    expect(ranges.result.findings.every((f) => f.confidence !== 'high' || f.ruleId !== 'NGL-C002')).toBe(
      true,
    );
  });
  it('audit without a lockfile keeps advisories uncorrelated', async () => {
    const dir = ws({ 'package.json': { name: 'x', dependencies: { lodash: '4.17.15' } } });
    const model = await buildWorkspaceModel(new FsFileSource(dir));
    const text = readFileSync(resolve(REPO, 'fixtures/integration/audit-npm/audit.json'), 'utf8');
    const r = buildAuditReport(model, { text, label: 'audit.json' }, 'community', NOW);
    expect(r.advisories.length).toBeGreaterThan(0);
    expect(r.findings.some((f) => f.confidence === 'medium' || f.confidence === 'high')).toBe(true);
  });
});

describe('audit, explain', () => {
  it('builds an audit report with A001 and flags stale input (A002)', async () => {
    const dir = realpathSync.native(resolve(REPO, 'fixtures/integration/audit-npm'));
    const model = await buildWorkspaceModel(new FsFileSource(dir));
    const text = readFileSync(join(dir, 'audit.json'), 'utf8');
    const fresh = buildAuditReport(model, { text, label: 'audit.json', ageDays: 1 }, 'community', NOW);
    expect(fresh.findings.some((f) => f.ruleId === 'NGL-A001')).toBe(true);
    expect(fresh.findings.some((f) => f.ruleId === 'NGL-A002')).toBe(false);
    const stale = buildAuditReport(model, { text, label: 'audit.json', ageDays: 30 }, 'community', NOW);
    expect(stale.findings.some((f) => f.ruleId === 'NGL-A002')).toBe(true);
    const lodash = fresh.advisories.find((a) => a.package === 'lodash');
    expect(lodash?.instances.length).toBeGreaterThan(0);
    expect(lodash?.scope).toBe('prod');
  });
  for (const pm of ['pnpm', 'yarn1', 'berry']) {
    it(`audit report from ${pm}`, async () => {
      const dir = realpathSync.native(resolve(REPO, `fixtures/integration/audit-${pm}`));
      const model = await buildWorkspaceModel(new FsFileSource(dir));
      const text = readFileSync(join(dir, 'audit.json'), 'utf8');
      const r = buildAuditReport(model, { text, label: 'audit.json' }, 'community', NOW);
      expect(r.advisories.length).toBeGreaterThan(0);
      expect(r.advisories.some((a) => a.instances.length > 0)).toBe(true);
    });
  }

  it('explains packages and rules', async () => {
    const dir = realpathSync.native(resolve(REPO, 'fixtures/integration/lock-npm'));
    const model = await buildWorkspaceModel(new FsFileSource(dir));
    const e = explainPackage(model, 'tslib', 'community');
    expect(e.instances.length).toBeGreaterThan(0);
    const pro = explainPackage(model, 'tslib', 'pro');
    expect(JSON.stringify(pro).length).toBeGreaterThanOrEqual(JSON.stringify(e).length);
    expect(explainPackage(model, 'not-installed', 'community').instances).toEqual([]);
    expect(() => explainPackage(model, '../evil', 'community')).toThrow(NgLaunchError);
    expect(explainRule('NGL-C001').id).toBe('NGL-C001');
    expect(explainRule('ngl-c001').id).toBe('NGL-C001');
    expect(() => explainRule('NGL-Z999')).toThrow(NgLaunchError);
    const ids = allRuleMeta().map((r) => r.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const r of allRuleMeta()) {
      expect(r.docs.rationale.length, r.id).toBeGreaterThan(10);
      expect(r.docs.fix.length, r.id).toBeGreaterThan(10);
      expect(r.docs.falsePositives.length, r.id).toBeGreaterThan(3);
    }
  });
});

describe('named build configurations', () => {
  const app = (build: object) =>
    ws({
      'package.json': { name: 'demo' },
      'angular.json': { version: 1, projects: { demo: { root: '', architect: { build } } } },
      'tsconfig.json': {},
    });
  it('flags missing defaults independently of base options and reports the source pointer', async () => {
    const { result } = await run(app({ defaultConfiguration: 'broken', configurations: { production: {} } }));
    const found = result.findings.find((f) => f.ruleId === 'NGL-G012');
    expect(found?.evidence[0]?.pointer).toBe('/projects/demo/architect/build/defaultConfiguration');
    expect(found?.message).toContain('broken');
  });
  it('distinguishes missing files in two named variants and retains base checks', async () => {
    const { result, ids } = await run(
      app({
        options: { tsConfig: 'missing.json' },
        defaultConfiguration: 'production',
        configurations: { production: { tsConfig: 'missing.json' }, 'ci/a~b': { tsConfig: 'missing.json' } },
      }),
    );
    expect(ids.has('NGL-G012')).toBe(false);
    const paths = result.findings.filter((f) => f.ruleId === 'NGL-G009');
    expect(new Set(paths.map((f) => f.fingerprint)).size).toBe(3);
    expect(paths.map((f) => f.evidence[0]?.pointer)).toContain(
      '/projects/demo/architect/build/configurations/ci~1a~0b/tsConfig',
    );
  });
  it('accepts valid options and skips unresolved dynamic paths', async () => {
    const { ids } = await run(
      app({
        options: { tsConfig: 'tsconfig.json' },
        defaultConfiguration: 'qa,production',
        configurations: {
          qa: { main: '{dynamic}/index.ts' },
          production: { tsConfig: '{workspaceRoot}/tsconfig.json' },
        },
      }),
    );
    expect([...ids]).not.toContain('NGL-G009');
    expect([...ids]).not.toContain('NGL-G012');
  });
  it('reads Nx paths and honors inherited defaults without leaking unrelated projects', async () => {
    const dir = ws({
      'apps/different/project.json': { name: 'different', targets: {} },
      'package.json': { name: 'demo' },
      'nx.json': { targetDefaults: { build: { configurations: { production: {} } } } },
      'apps/test/project.json': {
        name: 'test',
        targets: {
          build: {
            defaultConfiguration: 'production',
            configurations: { custom: { tsConfig: '{projectRoot}/tsconfig.missing.json' } },
          },
        },
      },
    });
    const { result, ids } = await run(dir);
    expect(ids.has('NGL-G012')).toBe(false);
    expect(result.findings.find((f) => f.ruleId === 'NGL-G009')?.evidence[0]?.pointer).toBe(
      '/targets/build/configurations/custom/tsConfig',
    );
    expect((await run(dir, { projects: ['different'] })).ids.has('NGL-G009')).toBe(false);
  });
  it('checks Nx package-based targets, including variants without options', async () => {
    const { ids } = await run(
      ws({
        'nx.json': {},
        'package.json': {
          name: 'pkg',
          nx: {
            targets: { build: { defaultConfiguration: 'ci', configurations: { qa: { main: 'absent.ts' } } } },
          },
        },
      }),
    );
    expect(ids.has('NGL-G012')).toBe(true);
    expect(ids.has('NGL-G009')).toBe(true);
  });
});

describe('release preflight regressions', () => {
  it.each([
    ['14.2.0-next.0', '^14.0.0', true],
    ['14.2.0-next.1', '^14.2.0-next.0', false],
    ['14.3.0-next.0', '^14.2.0-next.0', true],
    ['15.0.0', '^14.0.0', true],
    ['14.1.1', '^14.0.0', false],
  ] as const)('checks a resolved peer %s against %s', async (version, range, conflict) => {
    const core = '@angular/compiler-cli',
      builder = '@angular-devkit/build-angular';
    const pkg = { name: 'app', dependencies: { [core]: version, [builder]: '14.1.1' } };
    const dir = ws({
      'package.json': pkg,
      'package-lock.json': {
        lockfileVersion: 3,
        packages: {
          '': pkg,
          ['node_modules/' + builder]: { version: '14.1.1', peerDependencies: { [core]: range } },
          ['node_modules/' + core]: { version },
        },
      },
    });
    const { result } = await run(dir);
    const finding = result.findings.find((f) => f.ruleId === 'NGL-D001');
    expect(!!finding).toBe(conflict);
    if (conflict)
      expect(finding).toMatchObject({
        actual: core + '@' + version,
        expected: range,
        source: { ruleRevision: 'NGL-D001@2' },
      });
  });
  it('reports missing replacement inputs and outputs per variant, skips dynamic and private paths', async () => {
    const dir = ws({
      'package.json': { name: 'a' },
      'src/main.ts': '',
      'angular.json': {
        projects: {
          'a/b': {
            root: '',
            architect: {
              build: {
                builder: '@angular/build:application',
                options: { fileReplacements: [{ replace: 'src/main.ts', with: 'src/main.ts' }] },
                configurations: {
                  'prod/~': {
                    fileReplacements: [
                      { replace: '{projectRoot}/src/main.ts', with: '{workspaceRoot}/src/prod.ts' },
                      { replace: 'src/other.ts', with: '$ENV_FILE' },
                      { replace: '../outside', with: '.env' },
                      null,
                    ],
                  },
                },
              },
            },
          },
        },
      },
    });
    const f = (await run(dir)).result.findings.filter((v) => v.ruleId === 'NGL-G009');
    expect(f.map((v) => v.evidence[0]?.pointer).sort()).toEqual(
      ['0/with', '1/replace'].map(
        (s) => '/projects/a~1b/architect/build/configurations/prod~1~0/fileReplacements/' + s,
      ),
    );
    expect(new Set(f.map((v) => v.fingerprint)).size).toBe(2);
    writeFileSync(join(dir, 'src/prod.ts'), '');
    writeFileSync(join(dir, 'src/other.ts'), '');
    expect((await run(dir)).ids.has('NGL-G009')).toBe(false);
  });
  it('checks Nx project replacements without interpreting unrelated custom options', async () => {
    const opts = {
      fileReplacements: [{ replace: '{projectRoot}/before.ts', with: '{projectRoot}/after.ts' }],
    };
    const dir = ws({
      'package.json': { name: 'app' },
      'nx.json': {},
      'apps/demo/project.json': {
        name: 'demo',
        targets: {
          build: { executor: '@nx/angular:application', options: opts },
          other: { executor: 'custom:pack', options: opts },
        },
      },
    });
    const out = (await run(dir)).result.findings.filter((v) => v.ruleId === 'NGL-G009');
    expect(out).toHaveLength(2);
    expect(out.every((f) => f.path === 'apps/demo/project.json' && f.title.includes('apps/demo/'))).toBe(
      true,
    );
  });
});
it('matches an npm alias only when a lockfile slot corroborates the mapping', async () => {
  const alias = '@typescript/lib-dom',
    target = '@types/web';
  const manifest = { name: 'app', dependencies: { [alias]: 'npm:' + target + '@^0.0.99' } };
  for (const location of [alias, target]) {
    const dir = ws({
      'package.json': manifest,
      'package-lock.json': {
        lockfileVersion: 3,
        packages: { '': manifest, ['node_modules/' + location]: { name: target, version: '0.0.99' } },
      },
    });
    const model = await buildWorkspaceModel(new FsFileSource(dir), {});
    const result = explainPackage(model, alias, 'community');
    expect(result.aliases).toMatchObject([{ alias, target }]);
    expect(result.instances.length).toBe(location === alias ? 1 : 0);
    expect(explainPackage(model, target, 'pro').aliases).toEqual(result.aliases);
  }
});
