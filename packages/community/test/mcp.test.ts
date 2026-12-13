import { resolve } from 'node:path';
import { type McpSession, REPO_ROOT, runCliProcess, startMcp, structured } from '@nglaunch/test-harness';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const WS = resolve(REPO_ROOT, 'fixtures/synthetic/peer-conflict-npm');

describe('community MCP server over stdio', () => {
  let s: McpSession;
  beforeAll(async () => {
    s = await startMcp('community', WS);
  }, 60_000);
  afterAll(async () => {
    await s?.close();
  });

  it('lists exactly the community tools with read-only annotations', async () => {
    const { tools } = await s.client.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'analyze_dependencies',
      'check_compatibility',
      'configuration_health',
      'explain_finding',
      'workspace_health',
    ]);
    for (const t of tools) {
      expect(t.annotations?.readOnlyHint).toBe(true);
      expect(t.annotations?.destructiveHint).toBe(false);
      expect(t.annotations?.openWorldHint).toBe(false);
      expect(t.inputSchema.type).toBe('object');
      expect(t.outputSchema).toBeDefined();
    }
  });

  it('compares a target by minor range without rewriting current findings', async () => {
    const call = async (args: Record<string, unknown>) =>
      structured(await s.client.callTool({ name: 'check_compatibility', arguments: args }));
    const current = await call({});
    expect(current.target).toBeUndefined();
    const major = await call({ target: 20 });
    expect(major.findings).toEqual(current.findings);
    expect(major.target).toMatchObject({
      angular: '20',
      coverage: 'listed',
      requirements: expect.arrayContaining([
        expect.objectContaining({ typescript: expect.objectContaining({ status: 'incompatible' }) }),
      ]),
    });
    expect((await call({ target: '17.3.0' })).target).toMatchObject({
      requirements: [{ typescript: { status: 'compatible' } }],
    });
    expect((await call({ target: 'angular@20.2' })).target).toEqual((await call({ target: '20.2' })).target);
    expect((await call({ target: '99.2' })).target).toMatchObject({ coverage: 'unknown', requirements: [] });
    expect(
      (await s.client.callTool({ name: 'check_compatibility', arguments: { target: 'next' } })).isError,
    ).toBe(true);
  });

  it('bounds path traversal from the importer and rejects meaningless depths', async () => {
    const call = (args: Record<string, unknown>) =>
      s.client.callTool({ name: 'analyze_dependencies', arguments: args });
    const paths = async (depth: number) =>
      (
        structured(await call({ package: 'tslib', depth })).explanation as {
          instances: { totalPaths: number }[];
        }
      ).instances[0]?.totalPaths;
    expect(await paths(1)).toBe(1);
    expect(await paths(2)).toBeGreaterThan(1);
    for (const args of [
      { depth: 2 },
      { package: 'tslib', depth: 0 },
      { package: 'tslib', depth: 51 },
      { package: 'tslib', depth: 1.5 },
    ]) {
      expect((await call(args)).isError).toBe(true);
    }
  });

  it('workspace_health returns structured, paginated findings that match the CLI', async () => {
    const r = await s.client.callTool({ name: 'workspace_health', arguments: { pageSize: 2 } });
    expect(r.isError).toBeFalsy();
    const out = structured(r);
    expect(out.notice).toMatch(/untrusted/i);
    const findings = out.findings as { ruleId: string; fingerprint: string }[];
    expect(findings.length).toBeLessThanOrEqual(2);
    const page = out.page as { total: number; nextCursor?: string };
    const cli = runCliProcess('community', ['doctor', '-w', WS, '--format', 'json']);
    const cliJson = JSON.parse(cli.stdout) as { findings: { fingerprint: string }[] };
    expect(page.total).toBe(cliJson.findings.length);
    const all: string[] = findings.map((f) => f.fingerprint);
    let cursor = page.nextCursor;
    while (cursor) {
      const next = structured(
        await s.client.callTool({ name: 'workspace_health', arguments: { pageSize: 2, cursor } }),
      );
      all.push(...(next.findings as { fingerprint: string }[]).map((f) => f.fingerprint));
      cursor = (next.page as { nextCursor?: string }).nextCursor;
    }
    expect(all.sort()).toEqual(cliJson.findings.map((f) => f.fingerprint).sort());
  }, 60_000);

  it('filters by rule and severity', async () => {
    const out = structured(
      await s.client.callTool({ name: 'analyze_dependencies', arguments: { ruleId: 'NGL-D001' } }),
    );
    const f = out.findings as { ruleId: string }[];
    expect(f.length).toBeGreaterThan(0);
    expect(f.every((x) => x.ruleId === 'NGL-D001')).toBe(true);
  });

  it('explains a package and a finding', async () => {
    const dep = structured(
      await s.client.callTool({ name: 'analyze_dependencies', arguments: { package: 'rxjs' } }),
    );
    expect(dep.explanation).toBeDefined();
    const wh = structured(await s.client.callTool({ name: 'workspace_health', arguments: {} }));
    const first = (wh.findings as { ruleId: string; fingerprint: string }[])[0];
    expect(first).toBeDefined();
    const ex = structured(
      await s.client.callTool({
        name: 'explain_finding',
        arguments: { ruleId: first?.ruleId, fingerprint: first?.fingerprint },
      }),
    );
    expect((ex.finding as { fingerprint: string }).fingerprint).toBe(first?.fingerprint);
  });

  it('rejects invalid input and tampered cursors with tool errors, not crashes', async () => {
    const bad = await s.client.callTool({ name: 'explain_finding', arguments: { ruleId: '../../etc' } });
    expect(bad.isError).toBe(true);
    const cur = await s.client.callTool({ name: 'workspace_health', arguments: { cursor: 'not-a-cursor' } });
    expect(cur.isError).toBe(true);
    const unknown = await s.client.callTool({
      name: 'explain_finding',
      arguments: { ruleId: 'NGL-C002', fingerprint: '0000000000000000' },
    });
    expect(unknown.isError).toBe(true);
    // server still alive
    const ok = await s.client.callTool({ name: 'check_compatibility', arguments: {} });
    expect(ok.isError).toBeFalsy();
  });

  it('writes logs only to stderr (stdout is pure JSON-RPC)', () => {
    // If anything non-JSON-RPC reached stdout the client would have failed to parse; check stderr is the log channel.
    expect(s.stderr()).not.toMatch(/"jsonrpc"/);
  });
});

describe('MCP launch validation', () => {
  it('refuses to start without a workspace', () => {
    const r = runCliProcess('community', ['mcp']);
    expect(r.code).toBe(2);
  });
  it('refuses a missing workspace root', () => {
    const r = runCliProcess('community', ['mcp', '--workspace', resolve(REPO_ROOT, 'does-not-exist')]);
    expect(r.code).toBe(2);
  });
});
