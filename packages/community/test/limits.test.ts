import { resolve } from 'node:path';
import { REPO_ROOT } from '@nglaunch/test-harness';
import { expect, it } from 'vitest';
import { createHelpers } from '../src/mcp/server.js';

const helpers = (timeoutMs = 1000) =>
  createHelpers({
    root: resolve(REPO_ROOT, 'fixtures/synthetic/nx-monorepo'),
    edition: 'community',
    extraRules: [],
    maxResponseBytes: 8192,
    timeoutMs,
    log: () => {},
  });
it('keeps all results when shrinking the last page to a UTF-8 byte budget', async () => {
  const h = helpers();
  const r = await h.runScan(['configuration'], new AbortController().signal);
  const example = r.findings.find((f) => !f.suppressed && f.severity !== 'info')!;
  r.findings = Array.from({ length: 12 }, (_, i) => ({
    ...example,
    title: '🔬'.repeat(700),
    fingerprint: String(i),
  }));
  const ids: string[] = [];
  let cursor: string | undefined;
  do {
    const response = h.ok(h.page(r, { pageSize: 50, cursor }));
    expect(Buffer.byteLength(response.content[0]!.text)).toBeLessThanOrEqual(8192);
    const { findings, page } = response.structuredContent;
    ids.push(...findings.map((f) => f.fingerprint));
    expect(ids.length).toBeLessThanOrEqual(12);
    expect(page.size).toBeGreaterThan(0);
    cursor = page.nextCursor;
  } while (cursor);
  expect(ids).toEqual(r.findings.map((f) => f.fingerprint));
  expect(() => h.ok({ title: '🔬'.repeat(3000) })).toThrow(/Response exceeds/);
});
it('distinguishes cancellation from timeout and stays usable', async () => {
  const h = helpers(10);
  const outer = new AbortController();
  const pending = h.guard(outer.signal, async () => new Promise(() => {}));
  outer.abort();
  await expect(pending).rejects.toMatchObject({ code: 'E_CANCELLED' });
  await expect(h.guard(outer.signal, async () => false)).rejects.toMatchObject({ code: 'E_CANCELLED' });
  const { signal } = new AbortController();
  await expect(h.guard(signal, async () => new Promise(() => {}))).rejects.toMatchObject({
    code: 'E_TIMEOUT',
  });
  expect(await h.guard(signal, async () => true)).toBe(true);
});

it('cleans both MCP channels and excludes raw internal errors from diagnostics', () => {
  const h = helpers(),
    token = ['ghp', 'T'.repeat(36)].join('_');
  const log: string[] = [];
  h.opts.log = (s) => log.push(s);
  const r = h.ok({ message: token + '\u001b[31m\u202e', nested: { [token]: 'Bearer ' + token } });
  expect(JSON.parse(r.content[0]!.text)).toEqual(r.structuredContent);
  expect(JSON.stringify(r)).not.toContain(token);
  expect(JSON.stringify(h.fail(new Error(token))) + log.join('')).not.toContain(token);
});
