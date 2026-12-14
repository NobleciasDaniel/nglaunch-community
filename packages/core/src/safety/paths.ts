import { lstat, realpath, stat } from 'node:fs/promises';
import path from 'node:path';
import { NgLaunchError } from '../errors.js';

const WINDOWS_DEVICE = /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;

/**
 * Validates a user/agent supplied relative path and returns its normalized POSIX form.
 * Rejects absolute paths, traversal, NUL bytes, drive letters, UNC/device paths, NTFS alternate
 * data streams and reserved Windows device names. This is a lexical check; callers must also
 * enforce realpath containment for symlinks (see `resolveContained`).
 */
export function normalizeRelative(input: string): string {
  if (typeof input !== 'string' || input.length === 0)
    throw new NgLaunchError('E_USAGE', 'Path must be a non-empty string');
  if (input.length > 4096) throw new NgLaunchError('E_INPUT_TOO_LARGE', 'Path is too long');
  if (/\p{Cc}/u.test(input)) throw new NgLaunchError('E_PATH_ESCAPE', 'Path contains control characters');
  const p = input.replace(/\\/g, '/');
  if (p.startsWith('/') || /^[a-zA-Z]:/.test(p) || p.startsWith('//')) {
    throw new NgLaunchError('E_PATH_ESCAPE', 'Absolute paths are not allowed here');
  }
  const parts: string[] = [];
  for (const seg of p.split('/')) {
    if (seg === '' || seg === '.') continue;
    if (seg === '..') {
      if (parts.length === 0) throw new NgLaunchError('E_PATH_ESCAPE', 'Path escapes the workspace root');
      parts.pop();
      continue;
    }
    if (seg.includes(':'))
      throw new NgLaunchError('E_PATH_ESCAPE', 'Path segment contains ":" (drive or alternate data stream)');
    if (WINDOWS_DEVICE.test(seg))
      throw new NgLaunchError('E_PATH_ESCAPE', `Reserved device name in path: ${seg}`);
    if (/[. ]$/.test(seg) && seg !== '.' && seg !== '..') {
      throw new NgLaunchError(
        'E_PATH_ESCAPE',
        'Path segment ends with a dot or space (ambiguous on Windows)',
      );
    }
    parts.push(seg);
  }
  return parts.join('/');
}

export function isWithin(rootReal: string, candidateReal: string): boolean {
  // Compare native canonical forms exactly, including on case-sensitive Windows directories.
  const prefix = rootReal.endsWith(path.sep) ? rootReal : rootReal + path.sep;
  return rootReal === candidateReal || candidateReal.startsWith(prefix);
}

/** Resolves a workspace root given on the command line: must exist and be a directory. Returns its realpath. */
export async function resolveWorkspaceRoot(input: string, cwd: string = process.cwd()): Promise<string> {
  if (!input || input.includes('\0')) throw new NgLaunchError('E_USAGE', 'Invalid --workspace value');
  if (/^[\\/]{2}|^[a-z]:(?![\\/])/i.test(input) || (process.platform !== 'win32' && /^[a-z]:/i.test(input)))
    throw new NgLaunchError('E_PATH_ESCAPE', 'Choose a local workspace directory');
  const abs = path.resolve(cwd, input);
  assertReadablePath(abs);
  let real: string;
  try {
    real = await realpath(abs);
  } catch {
    throw new NgLaunchError('E_NOT_FOUND', 'Workspace directory not found');
  }
  assertReadablePath(real);
  const st = await stat(real);
  if (!st.isDirectory()) throw new NgLaunchError('E_USAGE', 'Workspace path is not a directory');
  return real;
}

const rootCache = new Map<string, string>();
async function canonicalRoot(rootReal: string): Promise<string> {
  const hit = rootCache.get(rootReal);
  if (hit) return hit;
  let r = rootReal;
  try {
    r = await realpath(rootReal);
  } catch {
    // keep as given; missing roots are reported elsewhere
  }
  if (rootCache.size > 64) rootCache.clear();
  rootCache.set(rootReal, r);
  return r;
}

/**
 * Resolves `rel` inside `rootReal`, following symlinks, and throws if the final target escapes the root.
 * Returns undefined when the path does not exist.
 */
export async function resolveContained(rootReal: string, rel: string): Promise<string | undefined> {
  const normalized = normalizeRelative(rel);
  // Canonicalize the root with the native realpath so both sides use the same form (on Windows the
  // JS realpath may keep 8.3 short names such as RUNNER~1 while the native one expands them).
  const root = await canonicalRoot(rootReal);
  const candidate = path.join(root, ...normalized.split('/'));
  try {
    await lstat(candidate);
  } catch {
    return undefined;
  }
  let real: string;
  try {
    real = await realpath(candidate);
  } catch {
    // Dangling symlink: treat as missing, never follow.
    return undefined;
  }
  if (!isWithin(root, real)) {
    throw new NgLaunchError(
      'E_PATH_ESCAPE',
      `Path resolves outside the workspace root (symlink or junction): ${normalized}`,
    );
  }
  return real;
}

/** Converts an absolute path inside root to a workspace-relative POSIX path. */
export function toWorkspaceRelative(rootReal: string, abs: string): string {
  return path.relative(rootReal, abs).split(path.sep).join('/');
}

/**
 * Files NgLaunch never reads, even when inside the workspace: credentials, auth config and
 * environment files. Matching is on the final path segment, case-insensitive.
 */
const DENIED_BASENAMES = [
  /^\.env/i,
  /^\.?(?:auth|tokens?|secrets?|service[-_]?account(?:[-_].*)?|application_default_credentials)\.(?:json|ya?ml|toml)$/i,
  /^\.?(?:gitconfig|git-credentials|pypirc|netrc|keychain|keychain-db|boto)$/i,
  /\.(?:keychain(?:-db)?|kdbx|ppk|der)$/i,
  /^\.npmrc$/i,
  /^\.yarnrc(\.yml)?$/i,
  /^\.pnpmrc$/i,
  /^\.netrc$/i,
  /^\.git-credentials$/i,
  /^id_(rsa|dsa|ecdsa|ed25519)(\.pub)?$/i,
  /\.(pem|key|p12|pfx|keystore|jks)$/i,
  /^credentials(\.json)?$/i,
  /^\.pnp\.c?js$/i,
  /^\.pnp\.loader\.mjs$/i,
];
const DENIED_DIRS = new Set([
  '.git',
  '.ssh',
  '.aws',
  '.gcloud',
  '.credentials',
  '.secrets',
  '.password-store',
  '.kube-config',
  '.gnupg',
  '.docker',
  '.kube',
  '.azure',
  '.config',
]);

export function isDeniedPath(rel: string): boolean {
  const segs = rel.split(/[\\/]/).map((s) => s.split(':')[0]!.replace(/[. ]+$/, ''));
  const base = segs.at(-1) ?? '';
  if (segs.some((s) => DENIED_DIRS.has(s.toLowerCase()))) return true;
  return DENIED_BASENAMES.some((re) => re.test(base));
}

/** Check both the supplied name and the actual destination, including directory aliases. */
export function assertReadablePath(name: string): void {
  if (isDeniedPath(name.split(path.sep).join('/')))
    throw new NgLaunchError('E_PATH_DENIED', 'Refusing to read a sensitive file or directory');
}

/** Existence checks (e.g. PnP detection) deliberately do not read file contents. */
export async function resolveReadable(
  root: string,
  rel: string,
  direct = false,
): Promise<string | undefined> {
  const normalized = normalizeRelative(rel);
  assertReadablePath(normalized);
  const resolved = await resolveContained(root, normalized);
  if (!resolved) return undefined;
  // Compare native paths on both sides. Windows may expand a short workspace root (8.3).
  const base = await canonicalRoot(root);
  assertReadablePath(toWorkspaceRelative(base, resolved));
  if (direct && resolved !== path.join(base, ...normalized.split('/')))
    throw new NgLaunchError('E_PATH_DENIED', 'Observation files cannot be symbolic links');
  return resolved;
}
