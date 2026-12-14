#!/usr/bin/env node
/**
 * Builds self-contained distributables:
 *   dist/community  -> Community package (MIT), bin `nglaunch`
 * Every runtime dependency is bundled so tarballs install offline with zero dependencies and never
 * need a private registry. Builds are reproducible from the lockfile (no timestamps, no absolute paths).
 */
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { build } from 'esbuild';

const ROOT = resolve(import.meta.dirname, '..');
const DIST = join(ROOT, 'dist');
const root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));
const VERSION = JSON.parse(readFileSync(join(ROOT, 'packages/core/package.json'), 'utf8')).version;

const EDITIONS = {
  community: {
    name: '@nglaunch/cli',
    bin: 'nglaunch',
    entry: 'packages/community/src/bin.ts',
    license: 'MIT',
    licenseFiles: ['LICENSE'],
    description:
      'Offline, read-only diagnostics for Angular and Nx workspaces: compatibility, dependency conflicts and configuration health. CLI + MCP server.',
  },
};

/** Builds THIRD_PARTY_NOTICES.md from the packages actually bundled (esbuild metafile inputs). */
function thirdPartyNotices(metafile, productName) {
  const pkgs = new Map();
  for (const input of Object.keys(metafile.inputs)) {
    const m = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
    if (!m) continue;
    const dir = input.slice(0, m.index + m[0].length - 1).replace(/^\//, '');
    if (pkgs.has(dir)) continue;
    const pj = JSON.parse(readFileSync(join(ROOT, dir, 'package.json'), 'utf8'));
    let text = '';
    for (const f of readdirSync(join(ROOT, dir))) {
      if (/^(licen[cs]e|copying|notice)(\.|$)/i.test(f))
        text += `${readFileSync(join(ROOT, dir, f), 'utf8').trim()}\n\n`;
    }
    if (!text.trim()) {
      // Pinned upstream copies for packages that omit their license text from npm.
      const id = `${pj.name.replace(/^@/, '').replace('/', '-')}-${pj.version}`;
      const expected = {
        'yarnpkg-parsers-3.1.0': '238d933f5c226cc197bd1dae2ad0c468e157b4cba8ed844f81549ba6db777dc4',
      }[id];
      if (!expected) throw new Error('Missing bundled license: ' + id);
      text = readFileSync(join(ROOT, 'licenses', id + '.txt'), 'utf8');
      if (createHash('sha256').update(text).digest('hex') !== expected)
        throw new Error('Changed bundled license: ' + id);
    }
    pkgs.set(dir, {
      name: pj.name,
      version: pj.version,
      license: pj.license ?? 'UNKNOWN',
      text: text.trim(),
    });
  }
  const list = [...pkgs.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
  const unknown = list.filter(
    (p) =>
      !/^(MIT|ISC|Apache-2\.0|BSD-2-Clause|BSD-3-Clause|0BSD|BlueOak-1\.0\.0|Python-2\.0)$/.test(p.license),
  );
  if (unknown.length)
    throw new Error(
      `License review needed for bundled packages: ${unknown.map((p) => `${p.name}@${p.version} (${p.license})`).join(', ')}`,
    );
  let md = `# Third-party notices for ${productName}\n\nThis distribution bundles the following open-source packages. Their licenses are reproduced below.\n\n| Package | Version | License |\n| --- | --- | --- |\n`;
  for (const p of list) md += `| ${p.name} | ${p.version} | ${p.license} |\n`;
  for (const p of list) md += `\n## ${p.name}@${p.version} (${p.license})\n\n\`\`\`text\n${p.text}\n\`\`\`\n`;
  if (productName !== '@nglaunch/cli') {
    md +=
      '\n## Shared NgLaunch Community components\n\n' +
      readFileSync(join(ROOT, 'LICENSE'), 'utf8').split('\n---\n')[0].trim() +
      '\n';
  }
  return md;
}

const only = process.argv.slice(2).filter((a) => a in EDITIONS);
for (const [edition, cfg] of Object.entries(EDITIONS)) {
  if (only.length && !only.includes(edition)) continue;
  if (!existsSync(join(ROOT, cfg.entry))) {
    console.log(`skipping ${edition}: ${cfg.entry} not present (public Community export)`);
    continue;
  }
  const out = join(DIST, edition);
  rmSync(out, { recursive: true, force: true });
  mkdirSync(join(out, 'bin'), { recursive: true });
  const result = await build({
    entryPoints: [join(ROOT, cfg.entry)],
    outfile: join(out, 'bin', `${cfg.bin}.mjs`),
    bundle: true,
    platform: 'node',
    mainFields: ['module', 'main'],
    target: 'node22.12',
    format: 'esm',
    minify: true,
    keepNames: true,
    sourcemap: false,
    legalComments: 'inline',
    metafile: true,
    absWorkingDir: ROOT,
    banner: {
      js: [
        `// ${cfg.name} ${VERSION} — NgLaunch Community, MIT license. Third-party notices: THIRD_PARTY_NOTICES.md`,
        "import { createRequire as __nglCreateRequire } from 'node:module';",
        'const require = __nglCreateRequire(import.meta.url);',
      ].join('\n'),
    },
    logLevel: 'warning',
  });
  writeFileSync(join(out, 'meta.json'), JSON.stringify(result.metafile));
  const pkg = {
    name: cfg.name,
    version: VERSION,
    description: cfg.description,
    license: cfg.license,
    type: 'module',
    bin: { [cfg.bin]: `bin/${cfg.bin}.mjs` },
    files: ['bin/', 'schemas/', 'README.md', 'THIRD_PARTY_NOTICES.md', ...cfg.licenseFiles],
    engines: { node: root.engines.node },
    keywords: ['angular', 'nx', 'monorepo', 'dependencies', 'compatibility', 'mcp', 'cli', 'diagnostics'],
    ...(edition === 'pro' ? { private: true } : {}),
    ...(edition === 'community' && root.communityRepository
      ? { repository: { type: 'git', url: 'git+https://github.com/' + root.communityRepository + '.git' } }
      : {}),
    nglaunch: {
      edition,
      provisionalName: edition !== 'community' || !root.communityRepository,
      schemaVersion: '1.0.0',
    },
  };
  writeFileSync(join(out, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);
  cpSync(join(ROOT, 'schemas'), join(out, 'schemas'), { recursive: true });
  for (const f of cfg.licenseFiles) {
    if (edition === 'community' && f === 'LICENSE') {
      // The monorepo appends a scope note. The standalone MIT text ships with Community.
      const [mit] = readFileSync(join(ROOT, f), 'utf8').split(
        '\n---\nThis license covers NgLaunch Community',
      );
      if (!mit.startsWith('MIT License\n') || !mit.trimEnd().endsWith('SOFTWARE.'))
        throw new Error('Unexpected Community license text');
      writeFileSync(join(out, f), mit.trimEnd() + '\n');
    } else cpSync(join(ROOT, f), join(out, f));
  }
  writeFileSync(join(out, 'THIRD_PARTY_NOTICES.md'), thirdPartyNotices(result.metafile, cfg.name));
  const guide = (f) => readFileSync(join(ROOT, f), 'utf8').trim();
  const samples = (pkg) =>
    Object.entries(JSON.parse(guide(`packages/${pkg}/test/observation-samples.json`)))
      .map(([ruleId, sample]) =>
        ['### ' + ruleId, '\n```json', JSON.stringify(sample, null, 2), '```'].join('\n'),
      )
      .join('\n\n');
  const manual = [
    guide(`packages/${edition}/README.dist.md`),
    guide('docs/guides/observations.md').replace(
      '[sample data](../../packages/engine/test/observation-samples.json)',
      'sample data below',
    ),
    samples('engine'),
  ];
  writeFileSync(join(out, 'README.md'), manual.join('\n\n') + '\n');
  const size = readFileSync(join(out, 'bin', `${cfg.bin}.mjs`)).length;
  console.log(`built ${cfg.name}@${VERSION} -> dist/${edition} (bin ${(size / 1024).toFixed(0)} KiB)`);
}
