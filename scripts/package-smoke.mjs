#!/usr/bin/env node
/**
 * Packs dist/community into release/, installs each tarball into a clean temporary
 * prefix (offline, no scripts), and exercises the installed binaries: --version, a scan,
 * and an MCP session over stdio. Verifies the analyzed fixture is byte-for-byte unchanged.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { exercise, protocolCheck, setup } from './installed-checks.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const RELEASE = join(ROOT, 'release');
const version = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')).version;
mkdirSync(RELEASE, { recursive: true });
const log = (m) => console.log(`[smoke] ${m}`);
const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const shell = process.platform === 'win32'; // Node refuses to spawn .cmd files without a shell

function hashTree(dir) {
  const h = createHash('sha256');
  const walk = (d) => {
    for (const e of readdirSync(d).sort()) {
      const p = join(d, e);
      const st = statSync(p);
      if (st.isDirectory()) walk(p);
      else h.update(relative(dir, p)).update(readFileSync(p));
    }
  };
  walk(dir);
  return h.digest('hex');
}

const ALLOWED = [
  /^package\/package\.json$/,
  /^package\/bin\/nglaunch(-pro)?\.mjs$/,
  /^package\/schemas\/v1\/(?:[a-z-]+\.schema|index)\.json$/,
  /^package\/README\.md$/,
  /^package\/THIRD_PARTY_NOTICES\.md$/,
  /^package\/LICENSE(-PRO\.md)?$/,
];
const results = {};
const EDITIONS = ['community'].filter((e) => existsSync(join(ROOT, 'dist', e, 'package.json')));
for (const edition of EDITIONS) {
  const dist = join(ROOT, 'dist', edition);
  const manifest = JSON.parse(readFileSync(join(dist, 'package.json'), 'utf8'));
  for (const k of ['exports', 'main', 'dependencies', 'optionalDependencies', 'scripts', 'peerDependencies'])
    assert.equal(manifest[k], undefined);
  assert.equal(manifest.version, version);
  assert.equal(manifest.name, edition === 'community' ? '@nglaunch/cli' : '@nglaunch/pro');
  const command = edition === 'community' ? 'nglaunch' : 'nglaunch-pro';
  assert.deepEqual(manifest.bin, { [command]: `bin/${command}.mjs` });
  assert.equal(manifest.private === true, edition !== 'community');
  const out = execFileSync(
    npm,
    ['pack', '--ignore-scripts', join(ROOT, 'dist', edition), '--pack-destination', RELEASE, '--json'],
    {
      encoding: 'utf8',
      shell,
    },
  );
  const info = JSON.parse(out)[0];
  const dry = JSON.parse(
    execFileSync(npm, ['pack', '--ignore-scripts', join(ROOT, 'dist', edition), '--dry-run', '--json'], {
      encoding: 'utf8',
      shell,
    }),
  )[0];
  assert.deepEqual(dry.files, info.files);
  const expected = [
    'README.md',
    'package.json',
    'THIRD_PARTY_NOTICES.md',
    ...(edition === 'pro' ? ['studio.html'] : []),
    ...manifest.files.filter((f) => f.startsWith('LICENSE')),
    manifest.bin[command],
    ...readdirSync(join(ROOT, 'schemas/v1')).map((f) => 'schemas/v1/' + f),
  ];
  assert.equal(expected.filter((f) => f.startsWith('LICENSE')).length, 1);
  assert.deepEqual(info.files.map((f) => f.path).sort(), expected.sort());
  assert.equal(dry.integrity, info.integrity);
  assert.ok(info.files.some((f) => f.path === 'LICENSE'));
  assert.ok(info.files.some((f) => f.path === 'THIRD_PARTY_NOTICES.md'));
  const bad = info.files
    .map((f) => `package/${f.path}`)
    .filter((p) => !(edition === 'pro' && p === 'package/studio.html') && !ALLOWED.some((r) => r.test(p)));
  if (bad.length) throw new Error(`${edition}: unexpected files in tarball: ${bad.join(', ')}`);
  if (edition === 'community' && info.files.some((f) => f.path.includes('LICENSE-PRO')))
    throw new Error('Pro license in Community tarball');
  log(
    `${info.filename}: ${info.files.length} files, ${(info.size / 1024).toFixed(0)} KiB packed, ${(info.unpackedSize / 1024).toFixed(0)} KiB unpacked`,
  );
  results[edition] = {
    tarball: join(RELEASE, info.filename),
    size: info.size,
    files: info.files.length,
    integrity: info.integrity,
  };
}

const work = mkdtempSync(join(tmpdir(), 'nglaunch-smoke-'));
try {
  const fixture = join(work, 'workspace');
  cpSync(join(ROOT, 'fixtures/synthetic/nx-monorepo'), fixture, { recursive: true });
  const env = {
    ...(process.env.SystemRoot ? { SystemRoot: process.env.SystemRoot } : {}),
    PATH: process.env.PATH,
    HOME: work,
    npm_config_cache: join(work, 'npm-cache'),
    NO_COLOR: '1',
  };
  const { guarded, verify } = setup(work, fixture, env);
  const before = hashTree(fixture);
  for (const [edition, bin] of [['community', 'nglaunch']].filter(([e]) => EDITIONS.includes(e))) {
    const prefix = join(work, `prefix-${edition}`);
    execFileSync(
      npm,
      [
        'install',
        '--global',
        '--prefix',
        prefix,
        '--offline',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        results[edition].tarball,
      ],
      { env, stdio: 'pipe', shell },
    );
    const installed = join(
      prefix,
      process.platform === 'win32' ? '' : 'lib',
      'node_modules',
      '@nglaunch',
      edition === 'community' ? 'cli' : 'pro',
    );
    const notices = readFileSync(join(installed, 'THIRD_PARTY_NOTICES.md'), 'utf8');
    assert.ok(notices.includes('Yarn Contributors.') && !notices.includes('No license file'));
    if (edition !== 'community')
      assert.ok(notices.includes('Isaac Z. Schlueter') && notices.includes('NgLaunch contributors'));
    for (const f of [...readdirSync(installed, { recursive: true, withFileTypes: true })]) {
      assert.ok(!f.isSymbolicLink());
      if (f.isFile()) {
        const file = join(f.parentPath, f.name);
        const name = relative(installed, file);
        assert.deepEqual(readFileSync(file), readFileSync(join(ROOT, 'dist', edition, name)));
      }
    }
    const exe = process.platform === 'win32' ? join(prefix, `${bin}.cmd`) : join(prefix, 'bin', bin);
    const run = (args) =>
      spawnSync(exe, args, {
        env: guarded,
        encoding: 'utf8',
        cwd: work,
        shell: process.platform === 'win32',
      });
    assert.equal(existsSync(join(installed, 'studio.html')), edition === 'pro');
    if (edition === 'pro') {
      const path = run(['studio']);
      assert.equal(path.status, 0, path.stderr);
      assert.equal(
        realpathSync.native(path.stdout.trim()),
        realpathSync.native(join(installed, 'studio.html')),
      );
      const page = readFileSync(join(installed, 'studio.html'), 'utf8');
      for (const tag of ['style', 'script']) {
        const body = page.split('<' + tag + '>')[1].split('</' + tag + '>')[0];
        assert.ok(
          page.includes(tag + "-src 'sha256-" + createHash('sha256').update(body).digest('base64') + "'"),
        );
      }
      assert.ok(page.includes("connect-src 'none'") && !page.includes('unsafe-inline'));
    }
    const v = run(['--version']);
    if (v.status !== 0 || v.stdout.trim() !== `${bin} ${version} (${edition})`)
      throw new Error(`${bin} --version failed: ${v.stderr}`);
    const scan = run(['doctor', '-w', fixture, '--format', 'json']);
    if (scan.status !== 0) throw new Error(`${bin} doctor failed (${scan.status}): ${scan.stderr}`);
    const findings = JSON.parse(scan.stdout).findings.length;
    const gate = run(['doctor', '-w', fixture, '--fail-on', 'high']);
    if (gate.status !== 1) throw new Error(`${bin} --fail-on high expected exit 1, got ${gate.status}`);
    {
      const proOnly = run(['migrate', '--target-angular', '22']);
      if (proOnly.status !== 2) throw new Error('Community should reject Pro-only commands with exit 2');
    }
    const installedMjs = join(
      prefix,
      process.platform === 'win32' ? '' : 'lib',
      'node_modules',
      '@nglaunch',
      edition === 'pro' ? 'pro' : 'cli',
      'bin',
      `${bin}.mjs`,
    );
    // On Windows launch node directly (the .cmd shim needs a shell); elsewhere use the installed shim.
    const mcpCmd =
      process.platform === 'win32'
        ? { command: process.execPath, args: [installedMjs] }
        : { command: exe, args: [] };
    const transport = new StdioClientTransport({
      command: mcpCmd.command,
      args: [...mcpCmd.args, 'mcp', '--workspace', fixture],
      env: guarded,
      stderr: 'pipe',
    });
    const client = new Client({ name: 'nglaunch-smoke', version: '0.0.0' });
    const during = hashTree(fixture);
    await protocolCheck(installedMjs, fixture, guarded, edition === 'community' ? 5 : 12);
    await client.connect(transport);
    const { tools } = await client.listTools();
    try {
      await exercise(client, tools, JSON.parse(scan.stdout), fixture, run);
    } finally {
      await client.close();
    }
    assert.equal(hashTree(fixture), during);
    verify();
    log(`${bin}: version ok, doctor findings=${findings}, fail-on exit 1, MCP tools=${tools.length}`);
    results[edition].mcpTools = tools.length;
    results[edition].findings = findings;
  }
  log('Network guard control detected. No Node network calls during installed CLI and MCP checks.');
  const after = hashTree(fixture);
  if (before !== after) throw new Error('Analyzed workspace was modified!');
  log('analyzed workspace unchanged (sha256 tree hash identical)');
} finally {
  rmSync(work, { recursive: true, force: true });
}
console.log(JSON.stringify({ ok: true, results }, (k, v) => (k === 'tarball' ? relative(ROOT, v) : v), 2));
