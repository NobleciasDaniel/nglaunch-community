import { constants } from 'node:fs';
import { lstat, open, readdir, realpath } from 'node:fs/promises';
import path from 'node:path';
import { NgLaunchError } from '../errors.js';
import { DEFAULT_LIMITS, type Limits } from './limits.js';
import { normalizeRelative, resolveContained, resolveReadable } from './paths.js';

export interface DirEntry {
  name: string;
  type: 'file' | 'dir';
}

/**
 * Read-only view over a workspace tree. Implemented for the real filesystem (containment-enforced)
 * and for Git trees (adapters). All paths are workspace-relative POSIX strings.
 */
export interface FileSource {
  readonly kind: 'fs' | 'git';
  /** Human/agent safe label (never an absolute path). */
  readonly label: string;
  /** Git object id for git sources. */
  readonly ref?: string;
  readText(rel: string, maxBytes?: number): Promise<string | undefined>;
  exists(rel: string): Promise<boolean>;
  list(dirRel: string): Promise<DirEntry[]>;
  /** Lists files (not dirs) under the tree with bounded depth/entries, skipping ignored directories. */
  walk(opts?: { maxDepth?: number; filter?: (rel: string) => boolean }): Promise<string[]>;
}

export const IGNORED_DIRS = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'dist',
  'out-tsc',
  'coverage',
  '.angular',
  '.nx',
  '.cache',
  'tmp',
  '.yarn',
  '.pnpm-store',
  'bower_components',
]);

export class FsFileSource implements FileSource {
  readonly kind = 'fs' as const;
  readonly label = '<workspace>';
  readonly root: string;
  readonly limits: Limits;
  /** Paths actually read, for evidence/audit (relative). */
  readonly accessed = new Set<string>();

  /** `rootReal` must already be a realpath (see resolveWorkspaceRoot). */
  constructor(rootReal: string, limits: Partial<Limits> = {}) {
    this.root = rootReal;
    this.limits = { ...DEFAULT_LIMITS, ...limits };
  }

  async readText(
    rel: string,
    maxBytes = this.limits.maxFileBytes,
    direct = false,
  ): Promise<string | undefined> {
    const normalized = normalizeRelative(rel);
    const real = await resolveReadable(this.root, normalized);
    if (!real) return undefined;
    if (direct && real !== path.join(this.root, ...normalized.split('/')))
      throw new NgLaunchError('E_PATH_DENIED', 'Observation files cannot be symbolic links');
    const before = await lstat(real);
    if (!before.isFile()) return undefined;
    if (before.nlink !== 1) throw new NgLaunchError('E_PATH_DENIED', 'Refusing a hard-linked input');
    const fh = await open(
      real,
      constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0),
    );
    try {
      const st = await fh.stat();
      if (
        !st.isFile() ||
        st.ino !== before.ino ||
        st.dev !== before.dev ||
        st.nlink !== 1 ||
        (await realpath(real)) !== real
      )
        throw new NgLaunchError('E_PATH_DENIED', 'File changed during validation');
      if (st.size > maxBytes) {
        throw new NgLaunchError(
          'E_INPUT_TOO_LARGE',
          `${normalized} is ${st.size} bytes (limit ${maxBytes})`,
          {
            hint: 'Use --max-file-mb to raise the limit for trusted inputs.',
          },
        );
      }
      const buf = Buffer.alloc(st.size);
      let off = 0;
      while (off < st.size) {
        const { bytesRead } = await fh.read(buf, off, st.size - off, off);
        if (bytesRead === 0) break;
        off += bytesRead;
      }
      this.accessed.add(normalized);
      return buf.subarray(0, off).toString('utf8');
    } finally {
      await fh.close();
    }
  }

  async exists(rel: string): Promise<boolean> {
    try {
      return (await resolveContained(this.root, rel)) !== undefined;
    } catch (e) {
      if (e instanceof NgLaunchError && e.code === 'E_PATH_ESCAPE') return false;
      throw e;
    }
  }

  async list(dirRel: string): Promise<DirEntry[]> {
    const normalized = dirRel === '' || dirRel === '.' ? '' : normalizeRelative(dirRel);
    const real = normalized === '' ? this.root : await resolveReadable(this.root, normalized);
    if (!real) return [];
    let entries: import('node:fs').Dirent[];
    try {
      entries = await readdir(real, { withFileTypes: true });
    } catch {
      return [];
    }
    const out: DirEntry[] = [];
    for (const e of entries) {
      // Symlinked directories are not traversed during listing to avoid loops and escapes.
      if (e.isDirectory()) out.push({ name: e.name, type: 'dir' });
      else if (e.isFile() || e.isSymbolicLink()) out.push({ name: e.name, type: 'file' });
    }
    return out.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  }

  async walk(opts: { maxDepth?: number; filter?: (rel: string) => boolean } = {}): Promise<string[]> {
    const maxDepth = opts.maxDepth ?? this.limits.maxWalkDepth;
    const out: string[] = [];
    let seen = 0;
    const visit = async (dir: string, depth: number): Promise<void> => {
      if (depth > maxDepth) return;
      for (const e of await this.list(dir)) {
        if (++seen > this.limits.maxWalkEntries) {
          throw new NgLaunchError(
            'E_INPUT_TOO_LARGE',
            `Workspace walk exceeded ${this.limits.maxWalkEntries} entries`,
            {
              hint: 'Narrow the scope with --project or raise --max-walk-entries.',
            },
          );
        }
        const rel = dir ? `${dir}/${e.name}` : e.name;
        if (e.type === 'dir') {
          if (IGNORED_DIRS.has(e.name) || e.name.startsWith('.')) continue;
          await visit(rel, depth + 1);
        } else if (!opts.filter || opts.filter(rel)) {
          out.push(rel);
        }
      }
    };
    await visit('', 0);
    return out.sort();
  }

  absolute(rel: string): string {
    return path.join(this.root, ...normalizeRelative(rel).split('/'));
  }
}
