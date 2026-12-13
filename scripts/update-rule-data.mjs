#!/usr/bin/env node
// Regenerates packages/rule-data/data/rule-data.json from reviewed curated inputs.
//
//   node scripts/update-rule-data.mjs            # offline: rebuild from curated + existing registry facts
//   node scripts/update-rule-data.mjs --online   # also refresh npm registry facts (explicit network opt-in)
//   node scripts/update-rule-data.mjs --check    # CI: fail if output would change or data is stale
//
// The script never writes outside packages/rule-data/data and never auto-commits. Review the diff.
import { createHash } from 'node:crypto';
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const curatedDir = join(root, 'packages/rule-data/curated');
const outFile = join(root, 'packages/rule-data/data/rule-data.json');
const args = new Set(process.argv.slice(2));
const online = args.has('--online');
const check = args.has('--check');
if (online && check) throw new Error('Offline checks cannot refresh data');
const STALE_DAYS = Number(process.env.NGLAUNCH_RULE_DATA_STALE_DAYS ?? 120);

const readJson = (p) => JSON.parse(readFileSync(p, 'utf8'));
const canonical = (v) =>
  Array.isArray(v)
    ? `[${v.map(canonical).join(',')}]`
    : v && typeof v === 'object'
      ? `{${Object.keys(v)
          .sort()
          .map((k) => `${JSON.stringify(k)}:${canonical(v[k])}`)
          .join(',')}}`
      : JSON.stringify(v);

const angularVersions = readJson(join(curatedDir, 'angular-dev-versions.json'));
const angularReleases = readJson(join(curatedDir, 'angular-releases.json'));
const nxMatrix = readJson(join(curatedDir, 'nx-angular-matrix.json'));
const legacyBuilders = readJson(join(curatedDir, 'legacy-builders.json'));

let existing;
try {
  existing = readJson(outFile);
} catch {
  existing = undefined;
}

async function fetchJson(url) {
  if (
    ![
      'https://registry.npmjs.org/@angular/core',
      'https://registry.npmjs.org/@angular/compiler-cli',
    ].includes(url)
  )
    throw new Error('Unapproved registry endpoint');
  const res = await fetch(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
    headers: { accept: 'application/vnd.npm.install-v1+json; q=1.0, application/json' },
  });
  if (!res.ok) throw new Error(`GET ${url} -> ${res.status}`);
  return res.json();
}

async function registryFacts() {
  const core = await fetchJson('https://registry.npmjs.org/@angular/core');
  const cc = await fetchJson('https://registry.npmjs.org/@angular/compiler-cli');
  const minors = new Map();
  for (const v of Object.keys(core.versions)) {
    const m = /^(\d+)\.(\d+)\.0$/.exec(v);
    if (!m || Number(m[1]) < 16) continue;
    minors.set(`${m[1]}.${m[2]}`, v);
  }
  const rows = [];
  for (const [minor, v] of [...minors].sort((a, b) => {
    const [a1, a2] = a[0].split('.').map(Number);
    const [b1, b2] = b[0].split('.').map(Number);
    return a1 - b1 || a2 - b2;
  })) {
    const meta = core.versions[v];
    const ccMeta = cc.versions[v] ?? {};
    rows.push({
      minor,
      version: v,
      node: meta.engines?.node ?? null,
      rxjs: meta.peerDependencies?.rxjs ?? null,
      zoneJs: meta.peerDependencies?.['zone.js'] ?? null,
      typescript: ccMeta.peerDependencies?.typescript ?? null,
    });
  }
  const latest = core['dist-tags']?.latest ?? null;
  return {
    source: 'https://registry.npmjs.org/@angular/core ; https://registry.npmjs.org/@angular/compiler-cli',
    retrieved: new Date().toISOString().slice(0, 10),
    note: 'Peer/engine ranges declared in published package metadata for each x.y.0 release. Secondary to angular.dev where they differ.',
    latestAngular: latest,
    minors: rows,
  };
}

const registry = online ? await registryFacts() : existing?.registry;
if (!registry) {
  console.error('No registry facts available. Run once with --online (network opt-in).');
  process.exit(2);
}

const body = {
  schemaVersion: '1.0.0',
  license:
    'Facts (version ranges) compiled from official Angular, Nx and npm registry sources; see each source URL. No upstream documentation text is reproduced.',
  angularVersions,
  angularReleases,
  nxMatrix,
  legacyBuilders,
  registry,
};
const revision = createHash('sha256').update(canonical(body)).digest('hex').slice(0, 16);
const dates = [angularVersions, angularReleases, nxMatrix, legacyBuilders, registry]
  .map((s) => s.retrieved)
  .sort();
const out = { revision, oldestSourceRetrieved: dates[0], newestSourceRetrieved: dates.at(-1), ...body };
const text = `${JSON.stringify(out, null, 2)}\n`;

if (check) {
  const current = existing ? `${JSON.stringify(existing, null, 2)}\n` : '';
  let failed = false;
  if (current !== text) {
    console.error(
      'rule-data.json is out of date with curated inputs. Run: node scripts/update-rule-data.mjs',
    );
    failed = true;
  }
  const ageDays = (Date.now() - Date.parse(out.oldestSourceRetrieved)) / 86400000;
  if (ageDays > STALE_DAYS) {
    console.error(
      `Rule data source retrieved ${Math.floor(ageDays)} days ago (> ${STALE_DAYS}). Re-verify sources and refresh.`,
    );
    failed = true;
  }
  if (failed) process.exit(1);
  console.log(`rule-data OK (revision ${revision}, oldest source ${out.oldestSourceRetrieved})`);
} else {
  const tmp = `${outFile}.tmp`;
  writeFileSync(tmp, text);
  renameSync(tmp, outFile);
  console.log(`Wrote ${outFile} (revision ${revision}). Review with: git diff packages/rule-data/data`);
}
