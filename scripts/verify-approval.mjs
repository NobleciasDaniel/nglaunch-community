// Validate manual dispatch and the exact artifact from its prerequisite build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const sha = (data) => createHash('sha256').update(data).digest('hex');
export const read = (file) => readFileSync(file, 'utf8');
export const version = JSON.parse(read('package.json')).version;
export function commit() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
  assert.equal(
    git('status', '--porcelain', '--untracked-files=all'),
    '',
    'Release needs a clean reviewed checkout',
  );
  return git('rev-parse', 'HEAD');
}
export function communityDigest() {
  return sha(readFileSync('release/nglaunch-cli-' + version + '.tgz'));
}
export function checkPublication(context, env) {
  assert.equal(env.GITHUB_EVENT_NAME, 'workflow_dispatch', 'Manual dispatch required');
  assert.equal(env.PUBLISH_COMMUNITY, 'true', 'Publication was not selected');
  assert.equal(env.GITHUB_REF_TYPE, 'branch');
  assert.ok(env.DEFAULT_BRANCH && env.GITHUB_REF === 'refs/heads/' + env.DEFAULT_BRANCH);
  assert.match(context.commit, /^[a-f0-9]{40}$/);
  assert.equal(context.commit, env.GITHUB_SHA, 'Different Git revision');
  assert.notEqual(context.version, '1.0.0', 'Already released. Prepare a new version.');
  assert.match(env.BUILT_SHA256, /^[a-f0-9]{64}$/);
  assert.equal(context.digest, env.BUILT_SHA256, 'Different package from the tested build');
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  checkPublication({ version, commit: commit(), digest: communityDigest() }, process.env);
}
