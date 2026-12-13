import { spawn } from 'node:child_process';
import {
  DEFAULT_LIMITS,
  type DirEntry,
  type FileSource,
  IGNORED_DIRS,
  isDeniedPath,
  type Limits,
  NgLaunchError,
  normalizeRelative,
} from '@nglaunch/core';

/**
 * Read-only Git access. Invariants:
 * - fixed executable + argument array, never a shell;
 * - refs validated lexically and resolved with `rev-parse --verify --end-of-options`;
 * - config keys that can execute programs are overridden (fsmonitor, pager, external diff, textconv);
 * - GIT_OPTIONAL_LOCKS=0 so status/diff never refresh or lock the index;
 * - no checkout, reset, stash, fetch or any history mutation.
 */
const SAFE_CONFIG = [
  '-c',
  'core.fsmonitor=false',
  '-c',
  'core.pager=cat',
  '-c',
  'core.quotepath=off',
  '-c',
  'diff.external=',
  '-c',
  'core.hooksPath=/dev/null',
  '-c',
  'protocol.allow=never',
  '-c',
  'credential.helper=',
  '-c',
  'core.untrackedCache=false',
];

function gitEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = {};
  for (const k of [
    'PATH',
    'Path',
    'PATHEXT',
    'SYSTEMROOT',
    'SystemRoot',
    'HOME',
    'USERPROFILE',
    'HOMEDRIVE',
    'HOMEPATH',
    'TMPDIR',
    'TEMP',
    'TMP',
  ]) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  env.GIT_TERMINAL_PROMPT = '0';
  env.GIT_OPTIONAL_LOCKS = '0';
  env.GIT_PAGER = 'cat';
  env.LC_ALL = 'C';
  env.GIT_CONFIG_NOSYSTEM = '1';
  env.GIT_CONFIG_GLOBAL = process.platform === 'win32' ? 'NUL' : '/dev/null';
  env.GIT_ALLOW_PROTOCOL = '';
  env.GIT_NO_LAZY_FETCH = '1';
  env.GIT_NO_REPLACE_OBJECTS = '1';
  return env;
}

export interface GitRunOptions {
  timeoutMs?: number;
  maxBytes?: number;
  signal?: AbortSignal;
  allowFail?: boolean;
}

export async function runGit(
  cwd: string,
  args: string[],
  opts: GitRunOptions = {},
): Promise<{ code: number; stdout: Buffer; stderr: string }> {
  const timeoutMs = opts.timeoutMs ?? DEFAULT_LIMITS.gitTimeoutMs;
  const maxBytes = opts.maxBytes ?? DEFAULT_LIMITS.maxGitOutputBytes;
  return new Promise((resolve, reject) => {
    const child = spawn('git', [...SAFE_CONFIG, ...args], {
      cwd,
      env: gitEnv(),
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const chunks: Buffer[] = [];
    let size = 0;
    let stderr = '';
    let settled = false;
    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      opts.signal?.removeEventListener('abort', onAbort);
      fn();
    };
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      finish(() => reject(new NgLaunchError('E_TIMEOUT', `git ${args[0]} timed out after ${timeoutMs} ms`)));
    }, timeoutMs);
    const onAbort = () => {
      child.kill('SIGKILL');
      finish(() => reject(new NgLaunchError('E_CANCELLED', 'Git operation cancelled')));
    };
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    child.stdout.on('data', (c: Buffer) => {
      size += c.length;
      if (size > maxBytes) {
        child.kill('SIGKILL');
        finish(() =>
          reject(new NgLaunchError('E_INPUT_TOO_LARGE', `git ${args[0]} output exceeded ${maxBytes} bytes`)),
        );
        return;
      }
      chunks.push(c);
    });
    child.stderr.on('data', (c: Buffer) => {
      if (stderr.length < 8192) stderr += c.toString('utf8');
    });
    child.on('error', (e) =>
      finish(() =>
        reject(
          new NgLaunchError('E_GIT', `Unable to run git: ${(e as NodeJS.ErrnoException).code ?? e.message}`, {
            hint: 'Install Git and ensure it is on PATH.',
          }),
        ),
      ),
    );
    child.on('close', (code) =>
      finish(() => {
        const result = { code: code ?? -1, stdout: Buffer.concat(chunks), stderr };
        if (code !== 0 && !opts.allowFail) {
          reject(new NgLaunchError('E_GIT', `git ${args[0]} failed (${code})`));
        } else resolve(result);
      }),
    );
  });
}

const REF_RE = /^[A-Za-z0-9._/~^@{}+-]+$/;

/** Lexical validation of a user-supplied ref. Blocks option injection, ranges, pathspecs and control chars. */
export function validateRefSyntax(ref: string): string {
  if (typeof ref !== 'string' || ref.length === 0 || ref.length > 255)
    throw new NgLaunchError('E_GIT_REF', 'Invalid Git reference');
  if (ref.startsWith('-'))
    throw new NgLaunchError('E_GIT_REF', `Git reference may not start with "-": ${JSON.stringify(ref)}`);
  if (!REF_RE.test(ref))
    throw new NgLaunchError(
      'E_GIT_REF',
      `Git reference contains unsupported characters: ${JSON.stringify(ref)}`,
    );
  if (
    ref.includes('..') ||
    ref.includes('@{-') ||
    ref.endsWith('.lock') ||
    ref.includes('//') ||
    ref.endsWith('/')
  ) {
    throw new NgLaunchError('E_GIT_REF', `Unsupported Git reference form: ${JSON.stringify(ref)}`);
  }
  return ref;
}

export class GitRepo {
  private constructor(
    /** Directory of the analyzed workspace (realpath). */
    readonly cwd: string,
    /** Repository top-level (realpath). */
    readonly top: string,
    /** Workspace path relative to the repository top-level ('' when equal). */
    readonly prefix: string,
    private readonly opts: GitRunOptions,
  ) {}

  static async open(workspaceRoot: string, opts: GitRunOptions = {}): Promise<GitRepo> {
    const r = await runGit(workspaceRoot, ['rev-parse', '--show-toplevel', '--show-prefix'], {
      ...opts,
      allowFail: true,
    });
    if (r.code !== 0) {
      throw new NgLaunchError('E_GIT', 'Workspace is not inside a Git repository', {
        hint: 'Run compare/impact inside a Git working tree.',
      });
    }
    const [top = '', prefix = ''] = r.stdout.toString('utf8').split('\n');
    const filters = await runGit(
      workspaceRoot,
      ['config', '--name-only', '--get-regexp', '^filter\\..*\\.(process|clean|smudge)$'],
      { ...opts, allowFail: true },
    );
    if (filters.code !== 1)
      throw new NgLaunchError('E_GIT', 'Git analysis requires a repository without external file filters');
    return new GitRepo(workspaceRoot, top, prefix.replace(/\/$/, ''), opts);
  }

  private git(args: string[], extra: GitRunOptions = {}) {
    return runGit(this.cwd, args, { ...this.opts, ...extra });
  }

  /** Resolves a ref to a full commit object id. */
  async resolveCommit(ref: string): Promise<string> {
    validateRefSyntax(ref);
    const r = await this.git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], {
      allowFail: true,
    });
    const oid = r.stdout.toString('utf8').trim();
    if (r.code !== 0 || !/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(oid)) {
      throw new NgLaunchError(
        'E_GIT_REF',
        `Git reference not found or not a commit: ${JSON.stringify(ref)}`,
        {
          hint: 'Fetch the reference yourself first (NgLaunch never fetches); shallow clones may lack history.',
        },
      );
    }
    return oid;
  }

  async isShallow(): Promise<boolean> {
    const r = await this.git(['rev-parse', '--is-shallow-repository'], { allowFail: true });
    return r.stdout.toString('utf8').trim() === 'true';
  }

  async mergeBase(a: string, b: string): Promise<string | undefined> {
    const r = await this.git(['merge-base', '--end-of-options', a, b], { allowFail: true });
    const oid = r.stdout.toString('utf8').trim();
    return r.code === 0 && oid ? oid : undefined;
  }

  /** Files with uncommitted changes inside the workspace (tracked modifications + untracked). */
  async dirtyFiles(): Promise<string[]> {
    const r = await this.git(['status', '--porcelain=v1', '-z', '--untracked-files=normal', '--', '.']);
    const out: string[] = [];
    const parts = r.stdout.toString('utf8').split('\0');
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (!p || p.length < 4) continue;
      const status = p.slice(0, 2);
      out.push(this.toWorkspaceRel(p.slice(3), true));
      if (status.includes('R') || status.includes('C')) i++;
    }
    return out.filter(Boolean).sort();
  }

  private toWorkspaceRel(repoRel: string, fromCwd = false): string {
    // status output with "-- ." is relative to the repository root regardless of cwd under -z.
    void fromCwd;
    if (!this.prefix) return repoRel;
    return repoRel.startsWith(`${this.prefix}/`) ? repoRel.slice(this.prefix.length + 1) : '';
  }

  /** Changed files between two commits, or between a commit and the working tree when `head` is undefined. */
  async changedFiles(
    base: string,
    head?: string,
  ): Promise<{ path: string; status: string; oldPath?: string }[]> {
    const args = ['diff', '--name-status', '-z', '-M', '--no-ext-diff', '--no-textconv', '--relative', base];
    if (head) args.push(head);
    args.push('--', '.');
    const r = await this.git(args);
    const parts = r.stdout.toString('utf8').split('\0');
    const out: { path: string; status: string; oldPath?: string }[] = [];
    for (let i = 0; i < parts.length; ) {
      const st = parts[i++];
      if (!st) continue;
      if (st.startsWith('R') || st.startsWith('C')) {
        const from = parts[i++] ?? '';
        const to = parts[i++] ?? '';
        out.push({ path: to, status: st[0]!, oldPath: from });
      } else {
        out.push({ path: parts[i++] ?? '', status: st[0]! });
      }
    }
    if (!head) {
      const u = await this.git(['ls-files', '--others', '--exclude-standard', '-z', '--', '.']);
      for (const p of u.stdout.toString('utf8').split('\0')) if (p) out.push({ path: p, status: 'A' });
    }
    return out.filter((c) => c.path).sort((a, b) => a.path.localeCompare(b.path));
  }

  /** A read-only FileSource over the tree of `oid`, scoped to the workspace prefix. */
  async treeSource(oid: string, label: string, limits: Partial<Limits> = {}): Promise<GitTreeSource> {
    const r = await this.git(['ls-tree', '-r', '-z', '-l', '--full-name', oid, '--', '.']);
    const files = new Map<string, { oid: string; size: number }>();
    for (const line of r.stdout.toString('utf8').split('\0')) {
      if (!line) continue;
      const tab = line.indexOf('\t');
      const [mode, type, blob, size] = line.slice(0, tab).split(/\s+/);
      const p = line.slice(tab + 1);
      if (mode === '120000' || type !== 'blob' || !blob) continue;
      const rel = this.prefix
        ? p.startsWith(`${this.prefix}/`)
          ? p.slice(this.prefix.length + 1)
          : undefined
        : p;
      if (rel === undefined) continue;
      files.set(rel, { oid: blob, size: Number(size) || 0 });
    }
    return new GitTreeSource(this, oid, label, files, { ...DEFAULT_LIMITS, ...limits });
  }

  async readBlob(blobOid: string, maxBytes: number): Promise<string> {
    if (!/^[0-9a-f]{40,64}$/.test(blobOid)) throw new NgLaunchError('E_GIT', 'Invalid blob id');
    const r = await this.git(['cat-file', 'blob', blobOid], { maxBytes: maxBytes + 1 });
    return r.stdout.toString('utf8');
  }
}

export class GitTreeSource implements FileSource {
  readonly kind = 'git' as const;
  constructor(
    private readonly repo: GitRepo,
    readonly ref: string,
    readonly label: string,
    private readonly files: Map<string, { oid: string; size: number }>,
    private readonly limits: Limits,
  ) {}

  async readText(rel: string, maxBytes = this.limits.maxFileBytes): Promise<string | undefined> {
    const n = normalizeRelative(rel);
    if (isDeniedPath(n)) throw new NgLaunchError('E_PATH_DENIED', `Refusing to read sensitive file: ${n}`);
    const f = this.files.get(n);
    if (!f) return undefined;
    if (f.size > maxBytes)
      throw new NgLaunchError(
        'E_INPUT_TOO_LARGE',
        `${n}@${this.label} is ${f.size} bytes (limit ${maxBytes})`,
      );
    return this.repo.readBlob(f.oid, maxBytes);
  }

  async exists(rel: string): Promise<boolean> {
    try {
      return this.files.has(normalizeRelative(rel));
    } catch {
      return false;
    }
  }

  async list(dirRel: string): Promise<DirEntry[]> {
    const prefix = dirRel === '' || dirRel === '.' ? '' : `${normalizeRelative(dirRel)}/`;
    const seen = new Map<string, DirEntry['type']>();
    for (const p of this.files.keys()) {
      if (!p.startsWith(prefix)) continue;
      const rest = p.slice(prefix.length);
      const slash = rest.indexOf('/');
      if (slash === -1) seen.set(rest, 'file');
      else seen.set(rest.slice(0, slash), 'dir');
    }
    return [...seen.entries()]
      .map(([name, type]) => ({ name, type }))
      .sort((a, b) => (a.name < b.name ? -1 : 1));
  }

  async walk(opts: { maxDepth?: number; filter?: (rel: string) => boolean } = {}): Promise<string[]> {
    const maxDepth = opts.maxDepth ?? this.limits.maxWalkDepth;
    const out: string[] = [];
    for (const p of this.files.keys()) {
      const segs = p.split('/');
      if (segs.length - 1 > maxDepth) continue;
      if (segs.slice(0, -1).some((s) => IGNORED_DIRS.has(s) || s.startsWith('.'))) continue;
      if (!opts.filter || opts.filter(p)) out.push(p);
    }
    if (out.length > this.limits.maxWalkEntries)
      throw new NgLaunchError('E_INPUT_TOO_LARGE', 'Git tree exceeds walk limit');
    return out.sort();
  }
}
