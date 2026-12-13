#!/usr/bin/env node
/**
 * After build + pack: writes CycloneDX SBOMs (from the packages actually bundled), SHA256SUMS and
 * release notes into release/. Deterministic: no timestamps unless SOURCE_DATE_EPOCH is set.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const ROOT = resolve(import.meta.dirname, '..');
const RELEASE = join(ROOT, 'release');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'packages/core/package.json'), 'utf8')).version;
const ts = process.env.SOURCE_DATE_EPOCH
  ? new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString()
  : undefined;

const notice = 'NOTICE-1.0.0.md';
writeFileSync(join(RELEASE, notice), readFileSync(join(ROOT, notice)));
const files = ['RELEASE-NOTES-' + VERSION + '.md', notice];
const purl = (name, version) => `pkg:npm/${name.startsWith('@') ? `%40${name.slice(1)}` : name}@${version}`;
for (const [edition, name] of [['community', '@nglaunch/cli']]) {
  if (!existsSync(join(ROOT, 'dist', edition, 'meta.json'))) continue;
  const stem = (edition === 'community' ? 'nglaunch-cli-' : 'nglaunch-pro-') + VERSION;
  files.push(stem + '.tgz', stem + '.cdx.json');
  const meta = JSON.parse(readFileSync(join(ROOT, 'dist', edition, 'meta.json'), 'utf8'));
  const comps = new Map();
  for (const input of Object.keys(meta.inputs)) {
    const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (!m) continue;
    const dir = input.slice(0, m.index + m[0].length - 1).replace(/^\//, '');
    if (comps.has(dir)) continue;
    const pj = JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8'));
    comps.set(dir, {
      type: 'library',
      'bom-ref': purl(pj.name, pj.version),
      name: pj.name,
      version: pj.version,
      purl: purl(pj.name, pj.version),
      licenses: [{ license: { id: pj.license } }],
    });
  }
  const bom = {
    bomFormat: 'CycloneDX',
    specVersion: '1.6',
    version: 1,
    metadata: {
      ...(ts ? { timestamp: ts } : {}),
      component: {
        type: 'application',
        'bom-ref': purl(name, VERSION),
        name,
        version: VERSION,
        licenses:
          edition === 'community'
            ? [{ license: { id: 'MIT' } }]
            : [{ license: { name: 'NgLaunch Pro Commercial License' } }],
      },
      tools: {
        components: [{ type: 'application', name: 'nglaunch release-artifacts script', version: VERSION }],
      },
    },
    components: [...comps.values()].sort((a, b) => a.name.localeCompare(b.name)),
  };
  writeFileSync(
    join(RELEASE, `${edition === 'community' ? 'nglaunch-cli' : 'nglaunch-pro'}-${VERSION}.cdx.json`),
    `${JSON.stringify(bom, null, 2)}\n`,
  );
}

const changelog = readFileSync(join(ROOT, 'CHANGELOG.md'), 'utf8');
const section = changelog.split(/^## /m).find((s) => s.startsWith(`[${VERSION}]`) || s.startsWith(VERSION));
writeFileSync(
  join(RELEASE, `RELEASE-NOTES-${VERSION}.md`),
  `# NgLaunch ${VERSION}\n\n${section ? section.split('\n').slice(1).join('\n').trim() : 'See CHANGELOG.md'}\n`,
);

function checksums(dir, names) {
  const digest = (file) =>
    createHash('sha256')
      .update(readFileSync(join(dir, file)))
      .digest('hex');
  const lines = names.sort().map((f) => digest(f) + '  ' + f + '\n');
  writeFileSync(join(dir, 'SHA256SUMS'), lines.join(''));
  for (const line of readFileSync(join(dir, 'SHA256SUMS'), 'utf8').trim().split('\n')) {
    const [expected, file] = line.split('  ');
    if (digest(file) !== expected) throw new Error('Checksum mismatch: ' + file);
  }
}
checksums(RELEASE, files);
console.log('release artifacts: ' + files.length + ' files hashed and verified');
