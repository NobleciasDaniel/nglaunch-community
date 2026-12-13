import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { NgLaunchError } from '@nglaunch/core';
import { commitFile, git, REPO_ROOT, tempRepoFrom } from '@nglaunch/test-harness';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildWorkspaceModel, GitRepo, runGit, validateRefSyntax } from '../src/index.js';

describe('validateRefSyntax', () => {
  it('accepts normal refs', () => {
    for (const r of [
      'main',
      'HEAD',
      'HEAD~1',
      'HEAD^',
      'origin/main',
      'v1.2.3',
      'a1b2c3d',
      'feature/x-y_z',
      'HEAD@{1}',
    ])
      expect(validateRefSyntax(r)).toBe(r);
  });
  it('rejects injection and ambiguous forms', () => {
    for (const r of [
      '',
      '-x',
      '--upload-pack=evil',
      'a..b',
      'a...b',
      'main;rm',
      'a b',
      'a\nb',
      '@{-1}',
      'x.lock',
      'a//b',
      'a/',
      '$(id)',
      'a'.repeat(300),
    ])
      expect(() => validateRefSyntax(r), r).toThrow(NgLaunchError);
  });
});

describe('GitRepo on a real temporary repository', () => {
  let repo: { dir: string; cleanup: () => void };
  beforeAll(() => {
    repo = tempRepoFrom(resolve(REPO_ROOT, 'fixtures/synthetic/ng17-healthy'));
    mkdirSync(join(repo.dir, 'sub'));
    writeFileSync(join(repo.dir, 'sub', 'a.txt'), 'a');
    commitFile(repo.dir, 'sub/b.txt', 'b', 'second');
    git(repo.dir, 'mv', 'sub/a.txt', 'sub/renamed.txt');
    git(repo.dir, 'commit', '-qm', 'rename');
    writeFileSync(join(repo.dir, 'untracked.txt'), 'u');
    writeFileSync(join(repo.dir, '.env'), 'SECRET=1');
  });
  afterAll(() => repo.cleanup());

  it('opens, resolves refs and detects shallow state', async () => {
    const g = await GitRepo.open(repo.dir);
    expect(g.prefix).toBe('');
    const head = await g.resolveCommit('HEAD');
    expect(head).toMatch(/^[0-9a-f]{40}$/);
    await expect(g.resolveCommit('does-not-exist')).rejects.toThrow(/not found/);
    await expect(g.resolveCommit('--all')).rejects.toThrow(NgLaunchError);
    expect(await g.isShallow()).toBe(false);
    expect(await g.mergeBase('HEAD', 'HEAD~1')).toBe(await g.resolveCommit('HEAD~1'));
    expect(await g.mergeBase('HEAD', '0000000000000000000000000000000000000000')).toBeUndefined();
  });

  it('lists dirty and changed files including renames and untracked', async () => {
    const g = await GitRepo.open(repo.dir);
    const dirty = await g.dirtyFiles();
    expect(dirty).toContain('untracked.txt');
    const changed = await g.changedFiles('HEAD~1', 'HEAD');
    expect(changed).toEqual([{ path: 'sub/renamed.txt', status: 'R', oldPath: 'sub/a.txt' }]);
    const wt = await g.changedFiles('HEAD');
    expect(wt.map((c) => c.path)).toContain('untracked.txt');
  });

  it('reads historical trees without touching the working tree and refuses denied files', async () => {
    const g = await GitRepo.open(repo.dir);
    const base = await g.resolveCommit('HEAD~2');
    const src = await g.treeSource(base, 'HEAD~2');
    expect(await src.exists('package.json')).toBe(true);
    expect(await src.exists('sub/b.txt')).toBe(false);
    expect(await src.exists('../x')).toBe(false);
    expect((await src.list('.')).map((e) => e.name)).toContain('package.json');
    expect(await src.walk({ filter: (p) => p.endsWith('.json') })).toContain('package.json');
    expect(await src.readText('missing.json')).toBeUndefined();
    await expect(src.readText('.env')).rejects.toThrow(/sensitive/);
    await expect(src.readText('package.json', 5)).rejects.toThrow(/limit/);
    await expect(g.readBlob('not-an-oid', 10)).rejects.toThrow(/Invalid blob/);
    const model = await buildWorkspaceModel(src);
    expect(model.manifests.length).toBeGreaterThan(0);
  });

  it('scopes to a workspace prefix inside the repository', async () => {
    const g = await GitRepo.open(join(repo.dir, 'sub'));
    expect(g.prefix).toBe('sub');
    const src = await g.treeSource(await g.resolveCommit('HEAD'), 'HEAD');
    expect((await src.list('')).map((e) => e.name).sort()).toEqual(['b.txt', 'renamed.txt']);
    writeFileSync(join(repo.dir, 'sub', 'new.txt'), 'n');
    expect(await g.dirtyFiles()).toContain('new.txt');
  });

  it('fails cleanly outside a repository, on timeout, output limits and cancellation', async () => {
    await expect(GitRepo.open('/')).rejects.toThrow(/not inside a Git repository/);
    await expect(runGit(repo.dir, ['log'], { maxBytes: 10 })).rejects.toThrow(/exceeded/);
    const ac = new AbortController();
    const p = runGit(repo.dir, ['log'], { signal: ac.signal });
    ac.abort();
    await expect(p).rejects.toThrow(/cancelled/);
    await expect(runGit(repo.dir, ['not-a-command'])).rejects.toThrow(/failed/);
    const r = await runGit(repo.dir, ['not-a-command'], { allowFail: true });
    expect(r.code).not.toBe(0);
  });
});

it('rejects repository-specific file filters before workspace comparisons', async () => {
  const tmp = tempRepoFrom(resolve(REPO_ROOT, 'fixtures/synthetic/ng17-healthy'));
  try {
    git(tmp.dir, 'config', 'filter.synthetic.clean', 'disabled');
    await expect(GitRepo.open(tmp.dir)).rejects.toThrow(/filters/);
  } finally {
    tmp.cleanup();
  }
});
