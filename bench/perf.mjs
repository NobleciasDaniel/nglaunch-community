#!/usr/bin/env node
/**
 * Performance harness (spec §7): synthetic 50-project / 1,000-dependency npm workspace, offline scan
 * with the built Community and Pro bundles. Reports cold-process wall time (median/p95) and peak RSS.
 * Targets: < 10 s and < 512 MiB peak RSS. Writes tmp/bench/perf-<timestamp>.json.
 * Usage: node bench/perf.mjs [--runs 10] [--projects 50] [--deps 1000]
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const ROOT = resolve(import.meta.dirname, '..');
const arg = (n, d) => {
  const i = process.argv.indexOf(`--${n}`);
  return i > -1 ? Number(process.argv[i + 1]) : d;
};
const RUNS = arg('runs', 10);
const PROJECTS = arg('projects', 50);
const DEPS = arg('deps', 1000);

/** Deterministic PRNG so the fixture is identical across runs and machines. */
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 2 ** 32;
  };
}

export function generateWorkspace(dir, projects, deps) {
  const r = rng(42);
  const ng = '19.2.14';
  const framework = {
    '@angular/core': ng,
    '@angular/common': ng,
    '@angular/compiler': ng,
    '@angular/router': ng,
    '@angular/forms': ng,
    rxjs: '7.8.2',
    'zone.js': '0.15.1',
    tslib: '2.8.1',
  };
  const tooling = {
    nx: '20.8.2',
    '@nx/angular': '20.8.2',
    typescript: '5.7.3',
    '@angular/cli': '19.2.15',
    '@angular/build': '19.2.15',
    '@angular/compiler-cli': ng,
  };
  const synthetic = [];
  for (let i = 0; i < deps - Object.keys(framework).length - Object.keys(tooling).length; i++) {
    synthetic.push({
      name: i % 7 === 0 ? `@bench/pkg-${i}` : `bench-pkg-${i}`,
      version: `${1 + (i % 5)}.${i % 10}.${i % 3}`,
    });
  }
  const directCount = 60;
  const rootDeps = { ...framework };
  for (const p of synthetic.slice(0, directCount)) rootDeps[p.name] = `^${p.version}`;
  const workspaces = [];
  const packages = {
    '': {
      name: 'bench-workspace',
      version: '0.0.0',
      workspaces: ['apps/*', 'libs/*'],
      dependencies: rootDeps,
      devDependencies: tooling,
    },
  };
  const write = (rel, content) => {
    mkdirSync(join(dir, rel, '..'), { recursive: true });
    writeFileSync(join(dir, rel), typeof content === 'string' ? content : JSON.stringify(content, null, 2));
  };
  for (let p = 0; p < projects; p++) {
    const isApp = p < 5;
    const root = `${isApp ? 'apps' : 'libs'}/p${p}`;
    workspaces.push(root);
    const libDeps = {};
    for (let k = 0; k < 3; k++) {
      const d = synthetic[Math.floor(r() * directCount)];
      libDeps[d.name] = `^${d.version}`;
    }
    write(`${root}/package.json`, {
      name: `@bench/p${p}`,
      version: '0.0.0',
      private: true,
      dependencies: libDeps,
      peerDependencies: { '@angular/core': '^19.0.0' },
    });
    write(`${root}/project.json`, {
      name: `p${p}`,
      projectType: isApp ? 'application' : 'library',
      sourceRoot: `${root}/src`,
      implicitDependencies: p > 5 ? [`p${p - 1}`] : [],
      targets: isApp
        ? {
            build: {
              executor: '@angular/build:application',
              options: { tsConfig: `${root}/tsconfig.app.json`, browser: `${root}/src/main.ts` },
            },
          }
        : {},
    });
    write(`${root}/tsconfig.json`, { extends: '../../tsconfig.base.json' });
    if (isApp) write(`${root}/tsconfig.app.json`, { extends: './tsconfig.json' });
    write(`${root}/src/${isApp ? 'main' : 'index'}.ts`, 'export {};\n');
    packages[root] = {
      name: `@bench/p${p}`,
      version: '0.0.0',
      dependencies: libDeps,
      peerDependencies: { '@angular/core': '^19.0.0' },
    };
    packages[`node_modules/@bench/p${p}`] = { resolved: root, link: true };
  }
  const all = [
    ...Object.entries(framework).map(([name, version]) => ({ name, version })),
    ...Object.entries(tooling).map(([name, version]) => ({ name, version, dev: true })),
    ...synthetic,
  ];
  all.forEach((p, idx) => {
    const d = {};
    const n = Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const t =
        synthetic[
          Math.min(synthetic.length - 1, directCount + Math.floor(r() * (synthetic.length - directCount)))
        ];
      if (t.name !== p.name) d[t.name] = `^${t.version}`;
    }
    if (idx % 50 === 0) d.tslib = '^2.3.0';
    const entry = {
      version: p.version,
      resolved: `https://registry.npmjs.org/${p.name}/-/x-${p.version}.tgz`,
      integrity: 'sha512-AAAA',
      dependencies: d,
    };
    if (p.dev) entry.dev = true;
    if (idx % 25 === 0 && !(p.name in framework))
      entry.peerDependencies = { '@angular/core': idx % 100 === 0 ? '^17.0.0' : '^19.0.0' };
    packages[`node_modules/${p.name}`] = entry;
  });
  write('package.json', {
    name: 'bench-workspace',
    private: true,
    workspaces: ['apps/*', 'libs/*'],
    engines: { node: '^20.19.0 || ^22.12.0' },
    dependencies: rootDeps,
    devDependencies: tooling,
  });
  write('package-lock.json', {
    name: 'bench-workspace',
    version: '0.0.0',
    lockfileVersion: 3,
    requires: true,
    packages,
  });
  write('nx.json', {
    plugins: [{ plugin: '@nx/angular/plugin' }],
    targetDefaults: { build: { dependsOn: ['^build'] } },
  });
  write('tsconfig.base.json', { compilerOptions: { strict: true, target: 'ES2022' } });
  write('.nvmrc', '22.12.0\n');
  return {
    packages: Object.keys(packages).filter((k) => k.startsWith('node_modules/')).length - projects,
    projects,
  };
}

const pct = (xs, p) => {
  const s = [...xs].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)];
};
const RSS_HOOK = `data:text/javascript,process.on('exit',()=>process.stderr.write('\\nNGL_MAXRSS_KB='+process.resourceUsage().maxRSS+'\\n'))`;

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const work = mkdtempSync(join(os.tmpdir(), 'nglaunch-bench-'));
  try {
    const shape = generateWorkspace(work, PROJECTS, DEPS);
    const results = {
      date: new Date().toISOString().slice(0, 10),
      machine: {
        platform: `${os.platform()} ${os.release()}`,
        arch: os.arch(),
        cpus: `${os.cpus().length} x ${os.cpus()[0]?.model ?? 'unknown'}`,
        memGiB: +(os.totalmem() / 2 ** 30).toFixed(1),
        node: process.version,
      },
      fixture: { ...shape, generator: 'bench/perf.mjs seed 42' },
      runs: RUNS,
      targets: { wallMs: 10000, rssMiB: 512 },
      scenarios: [],
    };
    for (const [label, bin, args] of [
      [
        'community doctor (json)',
        'dist/community/bin/nglaunch.mjs',
        ['doctor', '-w', work, '--format', 'json'],
      ],
      ['pro doctor (json)', 'dist/pro/bin/nglaunch-pro.mjs', ['doctor', '-w', work, '--format', 'json']],
      [
        'pro migrate to 21 (json)',
        'dist/pro/bin/nglaunch-pro.mjs',
        ['migrate', '-w', work, '--target-angular', '21', '--format', 'json'],
      ],
    ]) {
      if (bin.startsWith('dist/pro/') && !existsSync(join(ROOT, 'packages/pro/package.json'))) continue;
      const wall = [];
      const rss = [];
      let findings;
      for (let i = 0; i < RUNS; i++) {
        const t0 = process.hrtime.bigint();
        const p = spawnSync(process.execPath, ['--import', RSS_HOOK, join(ROOT, bin), ...args], {
          encoding: 'utf8',
          maxBuffer: 256 * 1024 * 1024,
          env: { PATH: process.env.PATH, NO_COLOR: '1' },
        });
        const ms = Number(process.hrtime.bigint() - t0) / 1e6;
        if (p.status !== 0) throw new Error(`${label} failed (${p.status}): ${p.stderr.slice(0, 500)}`);
        const m = /NGL_MAXRSS_KB=(\d+)/.exec(p.stderr);
        wall.push(ms);
        rss.push(m ? Number(m[1]) / 1024 : Number.NaN);
        findings ??= JSON.parse(p.stdout).findings?.length;
      }
      const s = {
        label,
        samples: RUNS,
        wallMs: {
          median: +pct(wall, 50).toFixed(0),
          p95: +pct(wall, 95).toFixed(0),
          first: +wall[0].toFixed(0),
        },
        peakRssMiB: { median: +pct(rss, 50).toFixed(0), max: +Math.max(...rss).toFixed(0) },
        findings,
      };
      s.pass = s.wallMs.p95 < 10000 && s.peakRssMiB.max < 512;
      results.scenarios.push(s);
      console.log(
        `${label}: median ${s.wallMs.median} ms, p95 ${s.wallMs.p95} ms, peak RSS ${s.peakRssMiB.max} MiB, findings ${findings} -> ${s.pass ? 'PASS' : 'FAIL'}`,
      );
    }
    mkdirSync(join(ROOT, 'tmp/bench'), { recursive: true });
    writeFileSync(
      join(ROOT, `tmp/bench/perf-${new Date().toISOString().replaceAll(':', '-')}.json`),
      `${JSON.stringify(results, null, 2)}\n`,
    );
    if (!results.scenarios.every((s) => s.pass)) process.exitCode = 1;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
