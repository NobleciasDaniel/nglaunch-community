import { NgLaunchError } from '@nglaunch/core';
import { describe, expect, it } from 'vitest';
import {
  declaredDeps,
  globToRegExp,
  matchWorkspaceDirs,
  normalizeSeverity,
  parseAuditReport,
  parseManifest,
  parsePnpmKey,
  parsePnpmLockfile,
  parseYarnLockfile,
} from '../src/index.js';

describe('glob', () => {
  it('matches workspace patterns', () => {
    expect(globToRegExp('packages/*').test('packages/a')).toBe(true);
    expect(globToRegExp('packages/*').test('packages/a/b')).toBe(false);
    expect(globToRegExp('apps/**').test('apps/a/b/c')).toBe(true);
    expect(globToRegExp('**/lib').test('a/b/lib')).toBe(true);
    expect(globToRegExp('./libs/').test('libs')).toBe(true);
    expect(globToRegExp('').test('.')).toBe(true);
    expect(globToRegExp('p?ck').test('pack')).toBe(true);
    expect(globToRegExp('{apps,libs}/*').test('libs/x')).toBe(true);
    expect(globToRegExp('{apps,libs}/*').test('tools/x')).toBe(false);
    expect(globToRegExp('a{b').test('a{b')).toBe(true);
    expect(globToRegExp('x/a**b').test('x/aZZb')).toBe(true);
    expect(globToRegExp('a.b+c').test('aXb+c')).toBe(false);
    expect(matchWorkspaceDirs(['libs/*', '!libs/legacy'], ['libs/a', 'libs/legacy', 'apps/x'])).toEqual([
      'libs/a',
    ]);
  });
});

describe('manifest', () => {
  it('parses fields, workspaces object form, nested overrides and optional peers', () => {
    const m = parseManifest(
      JSON.stringify({
        name: 'x',
        version: '1.0.0',
        private: true,
        packageManager: 'pnpm@9.0.0',
        nx: { tags: [] },
        workspaces: { packages: ['a/*', 3] },
        dependencies: { a: '^1', bad: 5 },
        peerDependencies: { p: '^1', q: '^2' },
        peerDependenciesMeta: { q: { optional: true }, p: { optional: false } },
        overrides: { foo: { '.': '1.0.0', bar: '2.0.0' }, baz: '3.0.0' },
        resolutions: { r: '1.0.0' },
        pnpm: { overrides: { s: '1.0.0' } },
        volta: { node: '20.11.1' },
        engines: { node: '>=20' },
      }),
      'package.json',
    );
    expect(m.workspaces).toEqual(['a/*']);
    expect(m.dependencies).toEqual({ a: '^1' });
    expect(m.peerOptional).toEqual(['q']);
    expect(m.overrides).toMatchObject({ foo: '1.0.0', 'foo > bar': '2.0.0', baz: '3.0.0' });
    expect(m.private).toBe(true);
    expect(m.packageManager).toBe('pnpm@9.0.0');
    expect(declaredDeps(m).map((d) => d.field)).toContain('peerDependencies');
    const bare = parseManifest('{}', 'p.json');
    expect(bare.name).toBeUndefined();
    expect(bare.workspaces).toEqual([]);
    expect(() => parseManifest('[]', 'p.json')).toThrow();
  });
});

describe('pnpm lockfile variants', () => {
  it('parses keys for v5, v6 and v9', () => {
    expect(parsePnpmKey('/@s/a/1.0.0_peer@1', 5)).toEqual({ name: '@s/a', version: '1.0.0' });
    expect(parsePnpmKey('/a', 5)).toBeUndefined();
    expect(parsePnpmKey('/@s/a@1.0.0(p@1)', 6)).toEqual({ name: '@s/a', version: '1.0.0' });
    expect(parsePnpmKey('a@2.0.0', 9)).toEqual({ name: 'a', version: '2.0.0' });
    expect(parsePnpmKey('noversion', 9)).toBeUndefined();
  });
  it('v5 single project (partial)', () => {
    const r = parsePnpmLockfile(
      [
        'lockfileVersion: 5.4',
        'specifiers:',
        '  a: ^1.0.0',
        'dependencies:',
        '  a: 1.0.0_b@2.0.0',
        'packages:',
        '  /a/1.0.0_b@2.0.0:',
        '    dependencies:',
        '      c: 3.0.0',
        '    peerDependencies:',
        '      b: ^2.0.0',
        '    dev: false',
        '  /c/3.0.0:',
        '    dev: true',
      ].join('\n'),
      'pnpm-lock.yaml',
      100,
    );
    expect(r.peerMetadata).toBe('partial');
    expect(r.graph.status).toBe('partial');
    expect(r.graph.importers[0]?.dependencies.a).toEqual({ range: '^1.0.0', resolved: '1.0.0' });
  });
  it('v6 with importers, links and file deps', () => {
    const r = parsePnpmLockfile(
      [
        "lockfileVersion: '6.0'",
        'importers:',
        '  .:',
        '    dependencies:',
        '      lib:',
        '        specifier: workspace:*',
        '        version: link:packages/lib',
        '      local:',
        '        specifier: file:../x',
        '        version: file:../x',
        '      a:',
        '        specifier: ^1.0.0',
        '        version: 1.0.0(b@2.0.0)',
        '      alias:',
        '        specifier: npm:a@1.0.0',
        '        version: /a@1.0.0',
        '  packages/lib:',
        '    devDependencies:',
        '      a:',
        '        specifier: ^1.0.0',
        '        version: 1.0.0',
        'packages:',
        '  /a@1.0.0(b@2.0.0):',
        '    resolution: {integrity: sha512-x}',
        '    peerDependencies:',
        '      b: ^2.0.0',
        '    peerDependenciesMeta:',
        '      b:',
        '        optional: true',
        '    optionalDependencies:',
        '      o: 1.0.0',
      ].join('\n'),
      'pnpm-lock.yaml',
      100,
    );
    expect(r.peerMetadata).toBe('pass');
    const root = r.graph.importers.find((i) => i.path === '.');
    expect(root?.dependencies.lib?.resolved).toBe('workspace');
    expect(root?.dependencies.alias?.resolved).toBe('1.0.0');
    expect(r.graph.importers).toHaveLength(2);
  });
  it('rejects unsupported versions and non-mappings', () => {
    expect(parsePnpmLockfile("lockfileVersion: '4.0'", 'p', 10).graph.status).toBe('unknown');
    expect(parsePnpmLockfile('lockfileVersion: x', 'p', 10).graph.status).toBe('unknown');
    expect(() => parsePnpmLockfile('- a', 'p', 10)).toThrow(NgLaunchError);
  });
  it('enforces node limits', () => {
    const lines = ["lockfileVersion: '9.0'", 'packages:'];
    for (let i = 0; i < 20; i++) lines.push(`  p${i}@1.0.0:`, '    resolution: {integrity: x}');
    const r = parsePnpmLockfile(lines.join('\n'), 'p', 5);
    expect(r.graph.status).not.toBe('pass');
  });
});

describe('yarn lockfile edge cases', () => {
  it('handles empty and garbage yarn classic input', () => {
    const r = parseYarnLockfile('# yarn lockfile v1\n\n', 'yarn.lock', 10, [], new Map());
    expect(r.graph.nodes).toEqual([]);
  });
});

describe('audit parser edge cases', () => {
  it('normalizes severities', () => {
    expect(normalizeSeverity('moderate')).toBe('medium');
    expect(normalizeSeverity('CRITICAL')).toBe('critical');
    expect(normalizeSeverity(undefined)).toBe('info');
  });
  it('rejects empty, unknown and malformed inputs', () => {
    expect(() => parseAuditReport('', 'a.json')).toThrow(NgLaunchError);
    expect(() => parseAuditReport('{"hello":1}', 'a.json')).toThrow(/Unrecognized/);
    expect(() => parseAuditReport('[1,2]', 'a.json')).toThrow(NgLaunchError);
    expect(() => parseAuditReport('{"error":{"code":"ENOLOCK","summary":"no lock"}}', 'a.json')).toThrow();
  });
  it('npm v2 with via strings, ranges and unsafe urls', () => {
    const r = parseAuditReport(
      JSON.stringify({
        auditReportVersion: 2,
        vulnerabilities: {
          a: {
            name: 'a',
            severity: 'high',
            isDirect: true,
            via: [
              {
                source: 1,
                name: 'a',
                title: 'Bad',
                url: 'javascript:alert(1)',
                severity: 'high',
                range: '<2.0.0',
              },
              'b',
            ],
            range: '<2.0.0',
            nodes: ['node_modules/a'],
            fixAvailable: { name: 'a', version: '2.0.0', isSemVerMajor: true },
          },
          b: {
            name: 'b',
            severity: 'moderate',
            via: [
              {
                source: 2,
                name: 'b',
                title: 'B',
                url: 'https://github.com/advisories/GHSA-aaaa-bbbb-cccc',
                severity: 'moderate',
                range: '*',
              },
            ],
            nodes: [],
            fixAvailable: false,
          },
        },
      }),
      'audit.json',
    );
    expect(r.format).toBe('npm-v2');
    const a = r.advisories.find((x) => x.package === 'a');
    expect(a?.id).toBe('npm:1');
    expect(JSON.stringify(a)).not.toContain('javascript:');
    expect(r.advisories.find((x) => x.package === 'b')?.id).toBe('GHSA-aaaa-bbbb-cccc');
  });
  it('npm v1 legacy advisories', () => {
    const r = parseAuditReport(
      JSON.stringify({
        advisories: {
          '7': {
            id: 7,
            module_name: 'm',
            severity: 'low',
            title: 'T',
            url: 'https://npmjs.com/advisories/7',
            vulnerable_versions: '<1.2.0',
            patched_versions: '>=1.2.0',
            findings: [{ version: '1.0.0', paths: ['x>m'], dev: true }],
          },
        },
        metadata: {},
      }),
      'a.json',
    );
    expect(r.format).toBe('npm-v1');
    expect(r.advisories[0]?.package).toBe('m');
  });
});
