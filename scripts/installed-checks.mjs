import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export function setup(work, fixture, env) {
  cpSync(
    join(import.meta.dirname, '../fixtures/integration/audit-npm/audit.json'),
    join(fixture, 'audit.json'),
  );
  writeFileSync(
    join(fixture, 'run.json'),
    JSON.stringify({ success: false, numFailedTestSuites: 1, numFailedTests: 0 }),
  );
  writeFileSync(join(fixture, 'run.xml'), '<testsuites><testsuite failures="1"/></testsuites>');
  writeFileSync(join(fixture, 'policy.json'), '{"failOn":{"newFindingsOnly":true}}');
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=Smoke', '-c', 'user.email=smoke@example.invalid', ...args], {
      cwd: fixture,
      env,
      stdio: 'pipe',
    });
  git('init', '-q');
  git('add', '.');
  git('commit', '-qm', 'Fixture');
  writeFileSync(join(fixture, 'README.md'), 'Synthetic change\n');
  git('add', 'README.md');
  git('commit', '-qm', 'Change fixture');
  const log = join(work, 'attempts');
  const guarded = {
    ...env,
    NGL_NETWORK_LOG: log,
    NODE_OPTIONS: '--require="' + join(import.meta.dirname, 'deny-network.cjs').replaceAll('\\', '/') + '"',
  };
  const probe = spawnSync(process.execPath, ['-e', "require('node:net').connect(1,'127.0.0.1')"], {
    env: guarded,
  });
  assert.notEqual(probe.status, 0);
  assert.equal(readFileSync(log, 'utf8'), 'connect\n');
  rmSync(log);
  return { guarded, verify: () => assert.equal(existsSync(log), false, 'Detected network activity') };
}

export async function exercise(client, tools, scan, fixture, run) {
  const used = new Set();
  const call = async (name, args = {}) => {
    const result = await client.callTool({ name, arguments: args });
    assert.ok(!result.isError, name + ' ' + result.content[0]?.text.slice(0, 120));
    used.add(name);
    return result.structuredContent;
  };
  const cli = (args, status = 0) => {
    const result = run([...args, '-w', fixture, '--format', 'json']);
    assert.equal(result.status, status, args[0] + ' ' + result.stderr.slice(0, 150));
    return JSON.parse(result.stdout);
  };
  const health = await call('workspace_health', { pageSize: 50, minSeverity: 'info' });
  const finding = health.findings.find((f) => f.ruleId === 'NGL-G001');
  assert.ok(finding);
  const id = { ruleId: finding.ruleId, fingerprint: finding.fingerprint };
  const explanation = await call('explain_finding', id);
  assert.ok(explanation.finding.evidence.length);
  assert.deepEqual(
    explanation.finding.evidence,
    scan.findings.find((f) => f.fingerprint === id.fingerprint).evidence,
  );
  for (const name of ['check_compatibility', 'configuration_health', 'analyze_dependencies']) {
    const page = await call(name);
    assert.ok(page.findings.every((f) => scan.findings.some((s) => s.fingerprint === f.fingerprint)));
  }
  const invalid = await client.callTool({ name: 'workspace_health', arguments: { cursor: 'invalid' } });
  assert.ok(invalid.isError);
  const abort = new AbortController();
  const pending = client.callTool({ name: 'workspace_health', arguments: {} }, { signal: abort.signal });
  abort.abort();
  await assert.rejects(pending);
  assert.equal((await call('workspace_health', { pageSize: 1 })).page.size, 1);
  cli(['audit', '--input', join(fixture, 'audit.json')]);
  assert.equal(used.size, 5);
  assert.deepEqual([...used].sort(), tools.map((t) => t.name).sort());
}
