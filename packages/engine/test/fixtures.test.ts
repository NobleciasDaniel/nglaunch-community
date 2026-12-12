import { readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { FsFileSource, ScanResult } from '@nglaunch/core';
import { describe, expect, it } from 'vitest';
import { scan } from '../src/index.js';

const root = join(import.meta.dirname, '../../../fixtures/synthetic');
const NOW = new Date('2026-12-11T00:00:00Z');

describe('synthetic fixture expectations (implementation-independent)', () => {
  for (const name of readdirSync(root).sort()) {
    const exp = JSON.parse(readFileSync(join(root, name, 'expected.json'), 'utf8')) as {
      mustInclude: string[];
      mustExclude: string[];
      severity?: Record<string, string>;
      confidence?: Record<string, string>;
    };
    it(name, async () => {
      const dir = realpathSync.native(join(root, name));
      const { result } = await scan({
        source: new FsFileSource(dir),
        edition: 'community',
        command: 'doctor',
        now: NOW,
        redactRoot: dir,
      });
      expect(() => ScanResult.parse(result)).not.toThrow();
      const ids = new Set(result.findings.map((f) => f.ruleId));
      const failedRules = result.errors.filter((e) => e.message.startsWith('Rule '));
      expect(failedRules).toEqual([]);
      for (const id of exp.mustInclude)
        expect(ids, `${name} should include ${id}; got ${[...ids].join(',')}`).toContain(id);
      for (const id of exp.mustExclude) expect(ids, `${name} should exclude ${id}`).not.toContain(id);
      for (const [id, sev] of Object.entries(exp.severity ?? {}))
        expect(result.findings.find((f) => f.ruleId === id)?.severity).toBe(sev);
      for (const [id, c] of Object.entries(exp.confidence ?? {}))
        expect(result.findings.find((f) => f.ruleId === id)?.confidence).toBe(c);
      expect(JSON.stringify(result)).not.toContain(dir);
    });
  }
});
