import { mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { REPO_ROOT, runCliProcess } from '@nglaunch/test-harness';
import { afterAll, describe, expect, it } from 'vitest';

const fx = (n: string) => resolve(REPO_ROOT, 'fixtures/synthetic', n);
const tmp = mkdtempSync(join(tmpdir(), 'nglaunch-cli-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('community CLI contract', () => {
  it('doctor without thresholds exits 0 even with findings', () => {
    const r = runCliProcess('community', ['doctor', '-w', fx('peer-conflict-npm')]);
    expect(r.code).toBe(0);
    expect(r.stdout).toMatch(/NGL-D001/);
  });

  it('--fail-on high exits 1 on a failing fixture and 0 on a healthy one', () => {
    expect(
      runCliProcess('community', ['doctor', '-w', fx('peer-conflict-npm'), '--fail-on', 'high']).code,
    ).toBe(1);
    expect(runCliProcess('community', ['doctor', '-w', fx('ng17-healthy'), '--fail-on', 'high']).code).toBe(
      0,
    );
  });

  it('--require-complete exits 3 when coverage is incomplete', () => {
    const r = runCliProcess('community', [
      'doctor',
      '-w',
      fx('ng17-ts-mismatch-nolock'),
      '--require-complete',
    ]);
    expect(r.code).toBe(3);
  });

  it('usage errors exit 2', () => {
    expect(runCliProcess('community', ['doctor', '--format', 'xml']).code).toBe(2);
    expect(runCliProcess('community', ['nope']).code).toBe(2);
    expect(runCliProcess('community', ['doctor', '--online', '-w', fx('ng17-healthy')]).code).toBe(2);
    expect(runCliProcess('community', ['doctor', '-w', resolve(tmp, 'missing')]).code).toBe(2);
  });

  it('pro-only commands explain the edition instead of failing silently', () => {
    const r = runCliProcess('community', ['migrate', '--target-angular', '22']);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/Pro/);
  });

  it('json output is deterministic and contains no absolute paths', () => {
    const a = runCliProcess('community', ['doctor', '-w', fx('drift-npm'), '--format', 'json']);
    const b = runCliProcess('community', ['doctor', '-w', fx('drift-npm'), '--format', 'json']);
    const strip = (s: string) => s.replace(/"durationMs": \d+/g, '"durationMs": 0');
    expect(strip(a.stdout)).toBe(strip(b.stdout));
    expect(a.stdout).not.toContain(REPO_ROOT);
    const j = JSON.parse(a.stdout) as { schemaVersion: string; tool: { edition: string } };
    expect(j.schemaVersion).toBe('1.0.0');
    expect(j.tool.edition).toBe('community');
  });

  it('markdown output renders a table/heading', () => {
    const r = runCliProcess('community', ['doctor', '-w', fx('nx-mismatch'), '--format', 'markdown']);
    expect(r.stdout).toMatch(/^#/m);
  });

  it('writes --output atomically and refuses symlinked targets', () => {
    const out = join(tmp, 'scan.json');
    expect(
      runCliProcess('community', ['doctor', '-w', fx('ng17-healthy'), '--format', 'json', '-o', out]).code,
    ).toBe(0);
    expect(JSON.parse(readFileSync(out, 'utf8')).reportType).toBe('scan');
    const victim = join(tmp, 'victim.txt');
    writeFileSync(victim, 'keep');
    const link = join(tmp, 'link.json');
    symlinkSync(victim, link);
    const r = runCliProcess('community', [
      'doctor',
      '-w',
      fx('ng17-healthy'),
      '--format',
      'json',
      '-o',
      link,
    ]);
    expect(r.code).toBe(2);
    expect(readFileSync(victim, 'utf8')).toBe('keep');
  });

  it('explain and rules list the catalog', () => {
    const r = runCliProcess('community', ['rules', '--format', 'json']);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('NGL-C001');
    expect(r.stdout).not.toContain('NGL-M001');
    const e = runCliProcess('community', ['explain', '--rule', 'NGL-D001']);
    expect(e.code).toBe(0);
    expect(runCliProcess('community', ['explain', '--rule', 'NGL-Z999']).code).toBe(2);
  });

  it('audit imports a real npm audit and reports A001', () => {
    const ws = resolve(REPO_ROOT, 'fixtures/integration/audit-npm');
    const r = runCliProcess('community', [
      'audit',
      '-w',
      ws,
      '-i',
      join(ws, 'audit.json'),
      '--audit-date',
      '2026-12-10',
      '--format',
      'json',
    ]);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('NGL-A001');
  });

  it('honors NO_COLOR and strips control characters', () => {
    const r = runCliProcess('community', ['doctor', '-w', fx('nx-mismatch')], {
      FORCE_COLOR: '1',
      NO_COLOR: '1',
    });
    // biome-ignore lint/suspicious/noControlCharactersInRegex: asserting absence of ANSI escapes
    expect(r.stdout).not.toMatch(/\u001b\[/);
  });
});
