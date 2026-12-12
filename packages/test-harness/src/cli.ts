import { spawnSync } from 'node:child_process';
import { BINS, NODE_TS, REPO_ROOT } from './mcp.js';

export interface CliRun {
  code: number;
  stdout: string;
  stderr: string;
}

/** Runs an NgLaunch CLI as a child process with a minimal environment. */
export function runCliProcess(
  edition: keyof typeof BINS,
  args: string[],
  env: Record<string, string> = {},
): CliRun {
  const r = spawnSync(NODE_TS[0], [...NODE_TS.slice(1), BINS[edition], ...args], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    env: {
      PATH: process.env.PATH ?? '',
      NO_COLOR: '1',
      NGLAUNCH_NOW: '2026-12-11T00:00:00Z',
      ...(process.env.SYSTEMROOT ? { SYSTEMROOT: process.env.SYSTEMROOT } : {}),
      ...env,
    },
    timeout: 60_000,
  });
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}
