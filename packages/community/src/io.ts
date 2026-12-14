import { constants } from 'node:fs';
import { lstat, open, realpath, rename, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { assertReadablePath, NgLaunchError, normalizeRelative } from '@nglaunch/core';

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
  if (/^[\\/]{2}|^[a-z]:(?![\\/])/i.test(target) || target.split(/[\\/]/).includes('..'))
    throw new NgLaunchError('E_PATH_ESCAPE', 'Choose a direct local output path without traversal');
  const abs = path.resolve(cwd, target);
  const root = path.parse(abs).root;
  normalizeRelative(abs.slice(root.length));
  assertReadablePath(abs);
  if (abs.split(/[\\/]/).some((s) => FORBIDDEN_SEGMENTS.has(s.toLowerCase())))
    throw new NgLaunchError('E_PATH_DENIED', 'Refusing to write inside .git or node_modules');
  let dir = root;
  // Walk every parent, including junctions. macOS provides system aliases for /var and /tmp.
  for (const part of path.dirname(abs).slice(root.length).split(path.sep).filter(Boolean)) {
    dir = path.join(dir, part);
    const entry = await lstat(dir).catch(() => undefined);
    if (entry?.isSymbolicLink()) {
      if (
        process.platform !== 'darwin' ||
        !['/tmp', '/var'].includes(dir) ||
        (await realpath(dir)) !== '/private' + dir
      )
        throw new NgLaunchError('E_PATH_DENIED', 'Choose an output directory without symbolic links');
    } else if (!entry?.isDirectory())
      throw new NgLaunchError('E_NOT_FOUND', 'Output directory does not exist');
  }
  const parent = await realpath(dir);
  assertReadablePath(parent);
  if (parent.split(path.sep).some((s) => FORBIDDEN_SEGMENTS.has(s.toLowerCase())))
    throw new NgLaunchError('E_PATH_DENIED', 'Reserved output directory');
  const dest = path.join(parent, path.basename(abs));
  const previous = await lstat(dest).catch((err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw new NgLaunchError('E_PATH_DENIED', 'Cannot inspect output path');
    return undefined;
  });
  if (previous && (!previous.isFile() || previous.isSymbolicLink()))
    throw new NgLaunchError('E_PATH_DENIED', 'Output must be a regular file, never a symbolic link');
  const before = await stat(parent);
  const tmp = path.join(parent, `.nglaunch-${process.pid}-${Date.now()}.tmp`);
  const fh = await open(tmp, 'wx', 0o600);
  try {
    try {
      const current = await stat(parent);
      if (before.dev !== current.dev || before.ino !== current.ino || (await realpath(parent)) !== parent)
        throw new NgLaunchError('E_PATH_DENIED', 'Output directory changed');
      await fh.writeFile(content, 'utf8');
      await fh.sync();
    } finally {
      await fh.close();
    }
    const current = await stat(parent);
    if (before.dev !== current.dev || before.ino !== current.ino || (await realpath(parent)) !== parent)
      throw new NgLaunchError('E_PATH_DENIED', 'Output directory changed');
    await rename(tmp, dest);
  } catch {
    if ((await realpath(parent).catch(() => undefined)) === parent) await unlink(tmp).catch(() => undefined);
    throw new NgLaunchError('E_INTERNAL', 'Could not safely write output');
  }
  return abs;
}

/** Reads an explicit user-provided input file with a size limit. */
export async function readInputFile(
  cwd: string,
  p: string,
  maxBytes = 64 * 1024 * 1024,
  directJson = false,
): Promise<{ text: string; mtime: Date; abs: string }> {
  if (!p || p.includes('\0')) throw new NgLaunchError('E_USAGE', 'Invalid input path');
  if (/^[\\/]{2}/.test(p)) throw new NgLaunchError('E_PATH_DENIED', 'Network input paths are unsupported');
  const abs = path.resolve(cwd, p);
  normalizeRelative(abs.slice(path.parse(abs).root.length));
  assertReadablePath(abs);
  let resolved: string;
  try {
    resolved = await realpath(abs);
  } catch {
    throw new NgLaunchError('E_NOT_FOUND', 'Input file not found');
  }
  assertReadablePath(resolved);
  if (
    directJson &&
    (resolved !== path.join(await realpath(path.dirname(abs)), path.basename(abs)) ||
      !/\.json$/i.test(resolved))
  )
    throw new NgLaunchError('E_PATH_DENIED', 'Use a regular JSON document without a symbolic link');
  const st = await stat(resolved);
  if (!st.isFile() || st.nlink !== 1)
    throw new NgLaunchError('E_USAGE', 'Input must be a single regular file');
  if (st.size > maxBytes)
    throw new NgLaunchError('E_INPUT_TOO_LARGE', `Input file exceeds ${maxBytes} bytes`);
  const fh = await open(
    resolved,
    constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
  );
  try {
    const current = await fh.stat();
    if (current.dev !== st.dev || current.ino !== st.ino || current.size !== st.size)
      throw new NgLaunchError('E_PATH_DENIED', 'Input changed during validation');
    if ((await realpath(resolved)) !== resolved)
      throw new NgLaunchError('E_PATH_DENIED', 'Input changed during validation');
    const bytes = Buffer.alloc(st.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await fh.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw new NgLaunchError('E_PATH_DENIED', 'Input changed while reading');
      offset += bytesRead;
    }
    return { text: bytes.toString('utf8'), mtime: st.mtime, abs };
  } finally {
    await fh.close();
  }
}
