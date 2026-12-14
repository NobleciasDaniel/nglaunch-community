import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  canonicalJson,
  classifySpec,
  coerceVersion,
  compareVersions,
  coverageIncomplete,
  DEFAULT_POLICY,
  dedupeAndSort,
  ExitCode,
  evaluatePolicy,
  type Finding,
  FsFileSource,
  isBaselineLike,
  isDeniedPath,
  isNgLaunchError,
  isValidVersion,
  majorOf,
  materialize,
  meetsThreshold,
  minVersion,
  NgLaunchError,
  normalizeRelative,
  parseJsoncSafe,
  parseJsonSafe,
  parsePolicy,
  parseYamlSafe,
  type RuleDefinition,
  type RuleMeta,
  RuleRegistry,
  rangeOf,
  rangeSubset,
  rangesIntersect,
  redact,
  resolveContained,
  resolveWorkspaceRoot,
  satisfies,
  toErrorMessage,
} from '@nglaunch/core';
import { afterAll, describe, expect, it } from 'vitest';

const tmp = mkdtempSync(join(tmpdir(), 'nglaunch-core-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const meta: RuleMeta = {
  id: 'NGL-X001',
  category: 'workspace',
  title: 't',
  defaultSeverity: 'high',
  edition: 'community',
  revision: '1',
  docs: { rationale: 'r', fix: 'f', falsePositives: 'fp', sources: [] },
};
const mk = (over: Partial<Finding> = {}, identity: unknown[] = ['a']): Finding => ({
  ...materialize(meta, {
    identity,
    confidence: 'high',
    title: 'T',
    message: 'M',
    evidence: [{ kind: 'manifest', path: 'package.json', excerpt: 'x' }],
  }),
  ...over,
});

describe('semver utils', () => {
  it('classifies specifiers', () => {
    expect(classifySpec('workspace:^1.0.0')).toEqual({ kind: 'workspace', range: '^1.0.0' });
    expect(classifySpec('workspace:')).toEqual({ kind: 'workspace', range: '*' });
    expect(classifySpec('catalog:').kind).toBe('catalog');
    expect(classifySpec('npm:foo@^2')).toEqual({ kind: 'alias', aliasOf: 'foo', range: '^2' });
    expect(classifySpec('npm:foo')).toEqual({ kind: 'alias', aliasOf: 'foo', range: '*' });
    expect(classifySpec('file:../x').kind).toBe('file');
    expect(classifySpec('github:a/b').kind).toBe('git');
    expect(classifySpec('a/b#main').kind).toBe('git');
    expect(classifySpec('https://x.invalid/a.tgz').kind).toBe('url');
    expect(classifySpec('')).toEqual({ kind: 'range', range: '*' });
    expect(classifySpec('latest')).toEqual({ kind: 'tag', tag: 'latest' });
    expect(classifySpec('>>>').kind).toBe('invalid');
    expect(rangeOf('^1.2.3')).toBe('^1.2.3');
    expect(rangeOf('latest')).toBeUndefined();
  });
  it('compares versions and ranges', () => {
    expect(isValidVersion('1.2.3')).toBe(true);
    expect(isValidVersion(undefined)).toBe(false);
    expect(satisfies('1.2.3', '^1.0.0')).toBe(true);
    expect(satisfies('nope', '^1.0.0')).toBe(false);
    expect(satisfies('22.0.0-next.1', '>=21.0.0')).toBe(true);
    expect(minVersion('^17.3.0')).toBe('17.3.0');
    expect(minVersion('garbage((')).toBeUndefined();
    expect(majorOf('17.3.0')).toBe(17);
    expect(majorOf('~18.1.0')).toBe(18);
    expect(majorOf(undefined)).toBeUndefined();
    expect(majorOf('xyz')).toBeUndefined();
    expect(rangesIntersect('^1.0.0', '>=1.5.0')).toBe(true);
    expect(rangesIntersect('^1.0.0', '^2.0.0')).toBe(false);
    expect(rangesIntersect('((', '^1')).toBe(false);
    expect(rangeSubset('~1.2.0', '^1.0.0')).toBe(true);
    expect(rangeSubset('^1.0.0', '~1.2.0')).toBe(false);
    expect(rangeSubset('((', '^1')).toBe(false);
    expect(compareVersions('1.0.0', '2.0.0')).toBe(-1);
    expect(coerceVersion('v20.11')).toBe('20.11.0');
  });
});

describe('errors', () => {
  it('maps codes to exit codes', () => {
    expect(new NgLaunchError('E_USAGE', 'x').exitCode).toBe(ExitCode.USAGE);
    expect(new NgLaunchError('E_GIT', 'x').exitCode).toBe(ExitCode.INTERNAL);
    const e = new NgLaunchError('E_PARSE', 'p', { hint: 'h', cause: new Error('c') });
    expect(e.hint).toBe('h');
    expect(isNgLaunchError(e)).toBe(true);
    expect(isNgLaunchError(new Error('x'))).toBe(false);
    expect(toErrorMessage(e)).toBe('p');
    expect(toErrorMessage(42)).toBe('42');
  });
});

describe('safe parsing', () => {
  it('drops prototype-polluting keys and enforces depth', () => {
    const v = parseJsonSafe(
      '{"__proto__":{"polluted":1},"constructor":{"prototype":{"x":1}},"a":1}',
    ) as Record<string, unknown>;
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.keys(v)).toEqual(['a']);
    expect(() => parseJsonSafe('[[[[[[1]]]]]]', 3)).toThrow(NgLaunchError);
    expect(() => parseJsonSafe('{bad')).toThrow(NgLaunchError);
  });
  it('parses JSONC with comments and trailing commas, rejecting garbage', () => {
    expect(parseJsoncSafe('// c\n{"a": 1, /* x */ "b": [1,],}')).toEqual({ a: 1, b: [1] });
    expect(() => parseJsoncSafe('{"a": }')).toThrow(NgLaunchError);
    expect(parseJsoncSafe('{"__proto__": {"x": 1}}')).toEqual({});
  });
  it('limits YAML aliases (billion laughs)', () => {
    const bomb = [
      'a: &a ["x","x","x","x","x","x","x","x","x"]',
      ...Array.from({ length: 8 }, (_, i) => {
        const p = i === 0 ? 'a' : `l${i - 1}`;
        return `l${i}: &l${i} [*${p},*${p},*${p},*${p},*${p},*${p},*${p},*${p},*${p}]`;
      }),
    ].join('\n');
    expect(() => parseYamlSafe(bomb)).toThrow();
    expect(parseYamlSafe('a: 1\nb: [x]')).toEqual({ a: 1, b: ['x'] });
  });
  it('canonical JSON sorts keys', () => {
    expect(canonicalJson({ b: 1, a: { d: 1, c: 2 } })).toBe('{"a":{"c":2,"d":1},"b":1}');
  });
});

describe('path safety', () => {
  it('normalizes and rejects dangerous relative paths', () => {
    expect(normalizeRelative('./a//b/../c')).toBe('a/c');
    expect(normalizeRelative('a\\b')).toBe('a/b');
    for (const bad of [
      '',
      '/etc/passwd',
      'C:\\Windows',
      '//server/share',
      '../x',
      'a/../../x',
      'a\0b',
      'file.txt:stream',
      'CON',
      'nul.txt',
      'dir./x',
      'x ',
      'a'.repeat(5000),
    ]) {
      expect(() => normalizeRelative(bad), JSON.stringify(bad.slice(0, 20))).toThrow(NgLaunchError);
    }
  });
  it('distinguishes canonical siblings and differently cased directories', async () => {
    const { isWithin } = await import('../src/index.js');
    const root = join(tmp, 'Canonical');
    expect(isWithin(root, join(root, 'nested'))).toBe(true);
    expect(isWithin(root, join(tmp, 'canonical', 'file'))).toBe(false);
    expect(isWithin(root, join(tmp, 'CanonicalOther', 'file'))).toBe(false);
  });
  it('denies credential and environment files', () => {
    for (const p of [
      '.env',
      'apps/x/.env.local',
      '.npmrc',
      '.yarnrc.yml',
      'a/.ssh/config',
      'k.pem',
      '.pnp.cjs',
      'id_rsa',
    ])
      expect(isDeniedPath(p), p).toBe(true);
    for (const p of ['package.json', 'src/env.ts', 'environment.ts']) expect(isDeniedPath(p), p).toBe(false);
  });
  it('enforces realpath containment for symlinks', async () => {
    const root = join(tmp, 'ws');
    mkdirSync(root);
    writeFileSync(join(tmp, 'outside.json'), '{}');
    writeFileSync(join(root, 'inside.json'), '{}');
    symlinkSync(join(tmp, 'outside.json'), join(root, 'escape.json'));
    symlinkSync(join(root, 'nope'), join(root, 'dangling.json'));
    const real = await resolveWorkspaceRoot(root);
    expect(await resolveContained(real, 'inside.json')).toBe(join(real, 'inside.json'));
    expect(await resolveContained(real, 'missing.json')).toBeUndefined();
    expect(await resolveContained(real, 'dangling.json')).toBeUndefined();
    await expect(resolveContained(real, 'escape.json')).rejects.toThrow(/outside/);
    await expect(resolveWorkspaceRoot(join(root, 'inside.json'))).rejects.toThrow(/not a directory/);
    await expect(resolveWorkspaceRoot('')).rejects.toThrow();
    await expect(resolveWorkspaceRoot(join(tmp, 'nope'))).rejects.toThrow(/not found/);
  });
  it('FsFileSource refuses denied files, escapes and oversize files', async () => {
    const root = join(tmp, 'fs');
    mkdirSync(root);
    writeFileSync(join(root, '.env'), 'SECRET=1');
    writeFileSync(join(root, 'big.json'), 'x'.repeat(2 * 1024 * 1024));
    writeFileSync(join(root, 'ok.json'), '{}');
    writeFileSync(join(tmp, 'secret-outside.json'), '{}');
    symlinkSync(join(tmp, 'secret-outside.json'), join(root, 'link.json'));
    const src = new FsFileSource(await resolveWorkspaceRoot(root), { maxFileBytes: 1024 * 1024 });
    expect(await src.readText('ok.json')).toBe('{}');
    await expect(src.readText('.env')).rejects.toThrow(NgLaunchError);
    await expect(src.readText('big.json')).rejects.toThrow(NgLaunchError);
    await expect(src.readText('link.json')).rejects.toThrow(NgLaunchError);
    await expect(src.readText('../x')).rejects.toThrow(NgLaunchError);
  });
});

describe('redaction', () => {
  it('redacts URL credentials, tokens and absolute paths', () => {
    const s = redact(
      'https://user:pass@registry.example.invalid/x token ghp_' +
        'abcdefghijklmnopqrstuvwxyz0123456789 npm_' +
        'abcdefghijklmnopqrstuvwxyz0123456789 /home/alice/project/a.json',
      { workspaceRoot: '/home/alice/project' },
    );
    expect(s).not.toContain('pass@');
    expect(s).not.toContain('ghp_abcdef');
    expect(s).not.toContain('npm_abcdef');
    expect(s).not.toContain('/home/alice');
  });
});

describe('rule engine', () => {
  const rule = (over: Partial<RuleDefinition<object>> = {}): RuleDefinition<object> => ({
    ...meta,
    applies: () => true,
    evaluate: () => [
      {
        identity: ['a'],
        confidence: 'high',
        title: 'A',
        message: 'm',
        evidence: [{ kind: 'manifest', path: 'a' }],
      },
      {
        identity: ['a'],
        confidence: 'high',
        title: 'A',
        message: 'm',
        evidence: [{ kind: 'manifest', path: 'b' }],
      },
    ],
    ...over,
  });
  it('registers, rejects bad/duplicate ids, merges duplicate fingerprints', async () => {
    const reg = new RuleRegistry<object>().register(rule());
    expect(() => reg.register(rule())).toThrow(/Duplicate/);
    expect(() => new RuleRegistry().register(rule({ id: 'bad' }) as RuleDefinition<unknown>)).toThrow(
      /Invalid/,
    );
    const out = await reg.run({});
    expect(out.findings).toHaveLength(1);
    expect(out.findings[0]?.evidence).toHaveLength(2);
    expect(reg.get('NGL-X001')).toBeDefined();
  });
  it('handles disabled, not applicable, failing rules, overrides and suppressions', async () => {
    const reg = new RuleRegistry<object>().registerAll([
      rule(),
      rule({ id: 'NGL-X002', applies: () => 'no angular' }),
      rule({
        id: 'NGL-X003',
        evaluate: () => {
          throw new Error('boom');
        },
      }),
      rule({ id: 'NGL-X004' }),
    ]);
    const out = await reg.run(
      {},
      {
        disabled: new Set(['NGL-X004']),
        severityOverrides: { 'NGL-X001': 'low' },
        suppressions: [
          { rule: 'NGL-X001', reason: 'accepted', expires: '2099-01-01' },
          { rule: 'NGL-X003', reason: 'old', expires: '2000-01-01' },
        ],
        now: new Date('2026-12-11T00:00:00Z'),
      },
    );
    expect(out.notApplicable.map((n) => n.rule).sort()).toEqual(['NGL-X002', 'NGL-X004']);
    expect(out.failed[0]?.message).toBe('boom');
    expect(out.findings[0]?.severity).toBe('low');
    expect(out.findings[0]?.suppressed?.reason).toBe('accepted');
    expect(out.expiredSuppressions).toHaveLength(1);
  });
  it('propagates cancellation', async () => {
    const reg = new RuleRegistry<object>().register(
      rule({
        evaluate: () => {
          throw new NgLaunchError('E_CANCELLED', 'c');
        },
      }),
    );
    await expect(reg.run({})).rejects.toThrow('c');
  });
  it('sorts deterministically and checks thresholds', () => {
    const a = mk({ severity: 'low' }, ['1']);
    const b = mk({ severity: 'critical' }, ['2']);
    expect(dedupeAndSort([a, b]).map((f) => f.severity)).toEqual(['critical', 'low']);
    expect(meetsThreshold(b, 'high', 'medium')).toBe(true);
    expect(meetsThreshold(a, 'high', 'medium')).toBe(false);
    expect(meetsThreshold({ ...b, confidence: 'low' }, 'high', 'medium')).toBe(false);
  });
});

describe('policy', () => {
  const now = new Date('2026-12-11T00:00:00Z');
  it('parses and validates policies', () => {
    expect(parsePolicy('{}', 'p').failOn.severity).toBe(DEFAULT_POLICY.failOn.severity);
    expect(() => parsePolicy('{"failOn":{"severity":"extreme"}}', 'p')).toThrow(/Invalid policy/);
  });
  it('fails on violations, honors allowlists, overrides and expiry', () => {
    const f = mk({}, ['p']);
    const policy = parsePolicy(
      JSON.stringify({
        failOn: { severity: 'high' },
        allow: [{ rule: 'NGL-X001', reason: 'accepted risk', expires: '2000-01-01' }],
      }),
      'p',
    );
    const r = evaluatePolicy([f], policy, { coverageIncomplete: false, now });
    expect(r.exitCode).toBe(1);
    expect(r.expiredAllows).toHaveLength(1);
    const allowed = evaluatePolicy(
      [f],
      parsePolicy(
        JSON.stringify({
          allow: [{ rule: 'NGL-X001', fingerprint: f.fingerprint, reason: 'accepted risk' }],
        }),
        'p',
      ),
      { coverageIncomplete: false, now },
    );
    expect(allowed.exitCode).toBe(0);
    expect(allowed.suppressed).toHaveLength(1);
    const disabled = evaluatePolicy(
      [f],
      parsePolicy(JSON.stringify({ rules: { 'NGL-X001': { enabled: false } } }), 'p'),
      { coverageIncomplete: false, now },
    );
    expect(disabled.exitCode).toBe(0);
    const lowered = evaluatePolicy(
      [f],
      parsePolicy(JSON.stringify({ rules: { 'NGL-X001': { severity: 'low' } } }), 'p'),
      { coverageIncomplete: false, now },
    );
    expect(lowered.exitCode).toBe(0);
    const sup = evaluatePolicy([{ ...f, suppressed: { reason: 'r', by: 'config' } }], DEFAULT_POLICY, {
      coverageIncomplete: false,
      now,
    });
    expect(sup.suppressed[0]?.reason).toMatch(/config/);
  });
  it('returns 3 for incomplete coverage / unknown status when configured, 1 takes precedence', () => {
    const p = parsePolicy(JSON.stringify({ failOn: { partialCoverage: 'fail', unknown: 'fail' } }), 'p');
    const unknown = mk({ status: 'unknown' }, ['u']);
    expect(evaluatePolicy([unknown], p, { coverageIncomplete: true, now }).exitCode).toBe(3);
    expect(evaluatePolicy([unknown, mk({}, ['v'])], p, { coverageIncomplete: true, now }).exitCode).toBe(1);
    const warn = parsePolicy(JSON.stringify({ failOn: { partialCoverage: 'warn' } }), 'p');
    const w = evaluatePolicy([], warn, { coverageIncomplete: true, now });
    expect(w.exitCode).toBe(0);
    expect(w.warnings).toHaveLength(1);
    const stale = parsePolicy(JSON.stringify({ failOn: { staleBaseline: 'fail' } }), 'p');
    expect(evaluatePolicy([], stale, { coverageIncomplete: false, baselineStale: true, now }).exitCode).toBe(
      3,
    );
  });
  it('newFindingsOnly requires and uses a baseline', () => {
    const f = mk({}, ['n']);
    const p = parsePolicy(JSON.stringify({ failOn: { newFindingsOnly: true } }), 'p');
    expect(() => evaluatePolicy([f], p, { coverageIncomplete: false, now })).toThrow(/baseline/);
    expect(
      evaluatePolicy([f], p, {
        coverageIncomplete: false,
        now,
        baselineFingerprints: new Set([f.fingerprint]),
      }).exitCode,
    ).toBe(0);
  });
  it('detects incomplete coverage and baselines', () => {
    expect(coverageIncomplete({ coverage: [{ analysis: 'a', status: 'partial' }], errors: [] })).toBe(true);
    expect(coverageIncomplete({ coverage: [{ analysis: 'a', status: 'skipped' }], errors: [] })).toBe(false);
    expect(isBaselineLike({ reportType: 'baseline' })).toBe(true);
    expect(isBaselineLike(null)).toBe(false);
  });
});

describe('calendar dates in policy exceptions', () => {
  it('rejects nonexistent days and accepts a leap day', () => {
    const policy = (expires: string) =>
      parsePolicy(JSON.stringify({ allow: [{ rule: 'NGL-X001', reason: 'test', expires }] }), 'p');
    for (const v of ['2099-02-29', '2099-13-01', '2099-04-31'])
      expect(() => policy(v)).toThrow(/Invalid policy/);
    const p = policy('2028-02-29');
    const run = (t: string) =>
      evaluatePolicy([mk({}, ['test'])], p, { coverageIncomplete: false, now: new Date(t) }).exitCode;
    expect(run('2028-02-29T23:59:59.999Z')).toBe(0);
    expect(run('2028-03-01T00:00:00.000Z')).toBe(1);
  });
});
