import { execFileSync } from 'node:child_process';
import { cpSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const GIT_ENV = {
  PATH: process.env.PATH ?? '',
  GIT_AUTHOR_NAME: 'fixture',
  GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
  GIT_COMMITTER_NAME: 'fixture',
  GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  GIT_AUTHOR_DATE: '2026-01-01T00:00:00Z',
  GIT_COMMITTER_DATE: '2026-01-01T00:00:00Z',
  GIT_CONFIG_NOSYSTEM: '1',
  HOME: tmpdir(),
};

export function git(dir: string, ...args: string[]): string {
  return execFileSync('git', ['-c', 'init.defaultBranch=main', '-c', 'commit.gpgsign=false', ...args], {
    cwd: dir,
    env: GIT_ENV,
    encoding: 'utf8',
  });
}

/** Creates a temporary git repository seeded from a fixture directory. */
export function tempRepoFrom(fixtureDir: string): { dir: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'nglaunch-git-'));
  cpSync(fixtureDir, dir, { recursive: true });
  git(dir, 'init', '-q');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'base');
  return { dir, cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

export function commitFile(dir: string, rel: string, content: string, message = 'change'): void {
  writeFileSync(join(dir, rel), content);
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', message);
}
