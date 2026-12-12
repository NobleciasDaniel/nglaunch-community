// High-signal checks for accidental credential inclusion. Never print matching material.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { gunzipSync } from 'node:zlib';

const root = resolve(import.meta.dirname, '..');
const patterns = [
  /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY-----/,
  /\b(?:npm_|gh[pousr]_)[A-Za-z0-9]{36,}\b/,
  /\bgithub_pat_[a-zA-Z0-9_]{65,}\b/,
  /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/,
  /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}/,
  /(?:_authToken|_auth)\s*=\s*[A-Za-z0-9+/=_-]{20,}/i,
  /https?:\/\/[^/\s:@]+:[^/\s@]{8,}@/i,
];
const matches = (s) => patterns.some((r) => r.test(s));
assert.ok(matches(['npm', 'A'.repeat(36)].join('_')));
const failures = [];
let count = 0;
function walk(dir, source) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (
        source &&
        ['.git', 'node_modules', '.nx', 'coverage', 'tmp', 'dist', 'release'].includes(entry.name)
      )
        continue;
      if (source && relative(root, p).replaceAll('\\', '/') === 'apps/website/out') continue;
      if (!source && p === join(root, 'release/community-export')) continue;
      walk(p, source);
    } else if (entry.isFile()) {
      const raw = readFileSync(p);
      const data = entry.name.endsWith('.tgz') ? gunzipSync(raw) : raw;
      if (matches(data.toString('utf8'))) failures.push(relative(root, p));
      count++;
    } else throw new Error('Unexpected special file in ' + relative(root, p));
  }
}
const assets = process.argv.includes('--release');
const dir = assets ? join(root, 'release') : root;
assert.ok(existsSync(dir));
walk(dir, !assets);
if (failures.length) throw new Error('Potential credentials in ' + failures.join(', '));
console.log(
  'Secret patterns checked in ' +
    count +
    ' files (' +
    (assets ? 'release' : 'source') +
    '), control detected',
);
