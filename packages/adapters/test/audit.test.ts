import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseAuditReport } from '../src/index.js';

const fx = (p: string) => readFileSync(join(import.meta.dirname, '../../../fixtures/integration', p), 'utf8');

describe('audit importers on captured tool output', () => {
  for (const [dir, format] of [
    ['audit-npm', 'npm-v2'],
    ['audit-pnpm', 'pnpm'],
    ['audit-yarn1', 'yarn-classic'],
    ['audit-berry', 'yarn-berry'],
  ] as const) {
    it(`${dir} -> ${format}`, () => {
      const r = parseAuditReport(fx(`${dir}/audit.json`), 'audit.json');
      expect(r.format).toBe(format);
      const pkgs = new Set(r.advisories.map((a) => a.package));
      expect(pkgs.has('@angular/core')).toBe(true);
      expect(pkgs.has('lodash')).toBe(true);
      expect(pkgs.has('minimist')).toBe(true);
      const ng = r.advisories.find((a) => a.id === 'GHSA-prjf-86w9-mfqv');
      expect(ng?.severity).toBe('high');
      expect(ng?.package).toBe('@angular/core');
      // ids are unique per package
      const keys = r.advisories.map((a) => `${a.id}|${a.package}`);
      expect(new Set(keys).size).toBe(keys.length);
    });
  }
  it('npm v2 exposes fix metadata', () => {
    const r = parseAuditReport(fx('audit-npm/audit.json'), 'audit.json');
    const ng = r.advisories.find((a) => a.package === '@angular/core');
    expect(ng?.fix).toMatchObject({ available: true, package: '@angular/core', semverMajor: true });
  });
  it('rejects malformed and unknown input with typed errors', () => {
    expect(() => parseAuditReport('', 'x')).toThrowError(/empty/);
    expect(() => parseAuditReport('{not json', 'x')).toThrowError(/Invalid JSON/);
    expect(() => parseAuditReport('{"foo":1}', 'x')).toThrowError(/Unrecognized/);
    expect(() => parseAuditReport('{"error":{"code":"ENOLOCK"}}', 'x')).toThrowError(/error object/);
  });
});
