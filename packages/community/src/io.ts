import { constants } from 'node:fs';
import { lstat, open, realpath, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { assertReadablePath, NgLaunchError } from '@nglaunch/core';

export interface Io {
  stdout: (s: string) => void;
  stderr: (s: string) => void;
  isTTY: boolean;
  env: NodeJS.ProcessEnv;
  cwd: string;
  now: () => Date;
}

export const processIo = (): Io => ({
  stdout: (s) => {
    process.stdout.write(s);
  },
  stderr: (s) => {
    process.stderr.write(s);
  },
  isTTY: !!process.stdout.isTTY,
  env: process.env,
  cwd: process.cwd(),
  now: () => (process.env.NGLAUNCH_NOW ? new Date(process.env.NGLAUNCH_NOW) : new Date()),
});

const FORBIDDEN_SEGMENTS = new Set(['.git', 'node_modules']);

/**
 * Deliberate, atomic, path-safe output write: only the explicit --output path; refuses symlinks,
 * directories, .git and node_modules; writes a temp file in the same directory and renames it.
 */
export async function writeOutputFile(cwd: string, target: string, content: string): Promise<string> {
  if (!target || target.includes('\0')) throw new NgLaunchError('E_USAGE', 'Invalid --output path');
  const abs = path.resolve(cwd, target);
  const segs = abs.split(/[\\/]+/);
  if (segs.some((s) => FORBIDDEN_SEGMENTS.has(s)))
    throw new NgLaunchError('E_PATH_DENIED', 'Refusing to write inside .git or node_modules');
  const dir = path.dirname(abs);
  try {
    const d = await stat(dir);
    if (!d.isDirectory()) throw new Error('not a dir');
  } catch {
    throw new NgLaunchError(
      'E_NOT_FOUND',
      `Output directory does not exist: ${path.relative(cwd, dir) || '.'}`,
    );
  }
  try {
    const st = await lstat(abs);
    if (st.isSymbolicLink())
      throw new NgLaunchError('E_PATH_DENIED', 'Refusing to overwrite a symbolic link');
    if (!st.isFile())
      throw new NgLaunchError('E_PATH_DENIED', 'Output path exists and is not a regular file');
  } catch (e) {
    if (e instanceof NgLaunchError) throw e;
  }
  const tmp = path.join(dir, `.${path.basename(abs)}.${process.pid}.${Date.now()}.tmp`);
  const fh = await open(tmp, 'wx', 0o644);
  try {
    await fh.writeFile(content, 'utf8');
    await fh.sync();
  } finally {
    await fh.close();
  }
  try {
    await rename(tmp, abs);
  } catch (e) {
    await unlink(tmp).catch(() => undefined);
    throw new NgLaunchError('E_INTERNAL', `Could not write output: ${(e as Error).message}`);
  }
  return abs;
}

/** Reads an explicit user-provided input file with a size limit. */
export async function readInputFile(
  cwd: string,
  p: string,
  maxBytes = 64 * 1024 * 1024,
): Promise<{ text: string; mtime: Date; abs: string }> {
  if (!p || p.includes('\0')) throw new NgLaunchError('E_USAGE', 'Invalid input path');
  const abs = path.resolve(cwd, p);
  assertReadablePath(abs);
  let resolved: string;
  try {
    resolved = await realpath(abs);
  } catch {
    throw new NgLaunchError('E_NOT_FOUND', `Input file not found: ${p}`);
  }
  assertReadablePath(resolved);
  const st = await stat(resolved);
  if (!st.isFile()) throw new NgLaunchError('E_USAGE', `Input is not a file: ${p}`);
  if (st.size > maxBytes)
    throw new NgLaunchError('E_INPUT_TOO_LARGE', `Input file ${p} exceeds ${maxBytes} bytes`);
  const fh = await open(resolved, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const current = await fh.stat();
    if (current.dev !== st.dev || current.ino !== st.ino || current.size !== st.size)
      throw new NgLaunchError('E_PATH_DENIED', 'Input changed during validation');
    return { text: await fh.readFile('utf8'), mtime: st.mtime, abs };
  } finally {
    await fh.close();
  }
}
