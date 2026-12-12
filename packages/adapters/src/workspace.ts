import {
  asString,
  type Capability,
  DEFAULT_LIMITS,
  type FileSource,
  isRecord,
  type Limits,
  NgLaunchError,
  type PackageManagerInfo,
  type ProjectInfo,
  parseJsoncSafe,
  parseYamlSafe,
  SCHEMA_VERSION,
  type ScanError,
  sha256Hex,
  toErrorMessage,
  type VersionFact,
  type WorkspaceSnapshot,
} from '@nglaunch/core';
import { matchWorkspaceDirs } from './glob.js';
import { GraphIndex } from './graph.js';
import { parseNpmLockfile } from './lockfiles/npm.js';
import { parsePnpmLockfile } from './lockfiles/pnpm.js';
import type { LockfileParseResult } from './lockfiles/types.js';
import { isYarnBerryLock, parseYarnLockfile } from './lockfiles/yarn.js';
import { type PackageManifest, parseManifest } from './manifest.js';

export const LOCKFILES = [
  'package-lock.json',
  'npm-shrinkwrap.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'bun.lock',
  'bun.lockb',
] as const;

/** Packages whose versions are always reported as facts. */
export const KEY_PACKAGES = [
  '@angular/core',
  '@angular/cli',
  '@angular/compiler-cli',
  '@angular-devkit/build-angular',
  '@angular/build',
  'typescript',
  'rxjs',
  'zone.js',
  'tslib',
  'nx',
] as const;

export const isKeyPackage = (n: string): boolean =>
  (KEY_PACKAGES as readonly string[]).includes(n) ||
  n.startsWith('@angular/') ||
  n.startsWith('@angular-devkit/') ||
  n.startsWith('@nx/') ||
  n.startsWith('@nrwl/') ||
  n.startsWith('@schematics/angular');

export interface JsonDoc {
  path: string;
  data: Record<string, unknown>;
}

export interface LockfileInfo {
  path: string;
  manager: PackageManagerInfo['name'] | 'bun';
  result?: LockfileParseResult;
  error?: string;
}

export interface CiNodeVersion {
  path: string;
  value: string;
  pointer: string;
}

export interface WorkspaceModel {
  source: FileSource;
  rootManifest: PackageManifest | undefined;
  manifests: PackageManifest[];
  /** package name -> workspace dir ('' for root) */
  workspaceDirs: Map<string, string>;
  angularJson: JsonDoc | undefined;
  nxJson: JsonDoc | undefined;
  projectJsons: JsonDoc[];
  tsconfigs: Map<string, { data?: Record<string, unknown>; error?: string }>;
  lockfiles: LockfileInfo[];
  primaryLockfile: LockfileInfo | undefined;
  graph: GraphIndex | undefined;
  nodeDecls: { source: string; value: string }[];
  ciNode: CiNodeVersion[];
  ciFiles: string[];
  pnp: boolean;
  installed: Map<string, { version: string; path: string }>;
  installedRequested: boolean;
  errors: ScanError[];
  snapshot: WorkspaceSnapshot;
}

export interface BuildOptions {
  limits?: Partial<Limits>;
  readInstalled?: boolean;
  signal?: AbortSignal;
}

function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new NgLaunchError('E_CANCELLED', 'Operation cancelled');
}

/**
 * Builds the in-memory workspace model from explicit metadata files only. Never executes customer
 * code, never evaluates JS/TS configs, never reads denied files (.env, .npmrc, keys...).
 */
export async function buildWorkspaceModel(
  source: FileSource,
  opts: BuildOptions = {},
): Promise<WorkspaceModel> {
  const limits = { ...DEFAULT_LIMITS, ...opts.limits };
  const errors: ScanError[] = [];
  const hashes = new Map<string, string>();
  const coverage: Capability[] = [];

  const read = async (rel: string, maxBytes?: number): Promise<string | undefined> => {
    try {
      const t = await source.readText(rel, maxBytes ?? limits.maxFileBytes);
      if (t !== undefined) hashes.set(rel, sha256Hex(t).slice(0, 16));
      return t;
    } catch (e) {
      const code = e instanceof NgLaunchError ? e.code : 'E_INTERNAL';
      errors.push({ code, message: toErrorMessage(e), path: rel });
      return undefined;
    }
  };
  const readJsonDoc = async (rel: string): Promise<JsonDoc | undefined> => {
    const t = await read(rel);
    if (t === undefined) return undefined;
    try {
      const data = parseJsoncSafe(t, limits.maxJsonDepth, rel);
      if (!isRecord(data)) throw new NgLaunchError('E_PARSE', `${rel} is not a JSON object`);
      return { path: rel, data };
    } catch (e) {
      errors.push({ code: 'E_PARSE', message: toErrorMessage(e), path: rel });
      return undefined;
    }
  };

  // Single bounded walk to discover metadata files.
  const interesting = (rel: string): boolean => {
    const base = rel.slice(rel.lastIndexOf('/') + 1);
    return (
      base === 'package.json' ||
      base === 'project.json' ||
      /^tsconfig[^/]*\.json$/.test(base) ||
      rel.startsWith('.github/workflows/') ||
      rel === '.gitlab-ci.yml'
    );
  };
  let files: string[] = [];
  try {
    files = await source.walk({ filter: interesting });
  } catch (e) {
    errors.push({
      code: e instanceof NgLaunchError ? e.code : 'E_INTERNAL',
      message: toErrorMessage(e),
      analysis: 'walk',
    });
  }
  // .github is a dot-directory skipped by walk; list it explicitly.
  for (const e of await source.list('.github/workflows')) {
    if (e.type === 'file' && /\.ya?ml$/.test(e.name)) files.push(`.github/workflows/${e.name}`);
  }
  files = [...new Set(files)].sort();
  checkAbort(opts.signal);

  // Manifests
  const manifests: PackageManifest[] = [];
  const rootText = await read('package.json');
  let rootManifest: PackageManifest | undefined;
  if (rootText !== undefined) {
    try {
      rootManifest = parseManifest(rootText, 'package.json');
      manifests.push(rootManifest);
    } catch (e) {
      errors.push({ code: 'E_PARSE', message: toErrorMessage(e), path: 'package.json' });
    }
  }
  let pnpmWorkspace: string[] = [];
  const pnpmWsText = await read('pnpm-workspace.yaml');
  if (pnpmWsText !== undefined) {
    try {
      const y = parseYamlSafe(pnpmWsText, 32, 'pnpm-workspace.yaml');
      if (isRecord(y) && Array.isArray(y.packages))
        pnpmWorkspace = y.packages.filter((p): p is string => typeof p === 'string');
    } catch (e) {
      errors.push({ code: 'E_PARSE', message: toErrorMessage(e), path: 'pnpm-workspace.yaml' });
    }
  }
  const wsPatterns = [...(rootManifest?.workspaces ?? []), ...pnpmWorkspace];
  const pkgDirs = files
    .filter((f) => f.endsWith('/package.json'))
    .map((f) => f.slice(0, -'/package.json'.length));
  const wsDirs = wsPatterns.length ? matchWorkspaceDirs(wsPatterns, pkgDirs) : [];
  const workspaceDirs = new Map<string, string>();
  if (rootManifest?.name) workspaceDirs.set(rootManifest.name, '');
  for (const dir of wsDirs) {
    const rel = `${dir}/package.json`;
    const t = await read(rel);
    if (t === undefined) continue;
    try {
      const m = parseManifest(t, rel);
      manifests.push(m);
      if (m.name) workspaceDirs.set(m.name, dir);
    } catch (e) {
      errors.push({ code: 'E_PARSE', message: toErrorMessage(e), path: rel });
    }
  }
  coverage.push({
    analysis: 'manifests',
    status: rootManifest ? 'pass' : rootText === undefined ? 'unknown' : 'fail',
    detail: rootManifest ? `${manifests.length} manifest(s)` : 'No readable root package.json',
  });
  checkAbort(opts.signal);

  // Angular / Nx configuration
  const angularJson = (await source.exists('angular.json')) ? await readJsonDoc('angular.json') : undefined;
  const nxJson = (await source.exists('nx.json')) ? await readJsonDoc('nx.json') : undefined;
  const projectJsons: JsonDoc[] = [];
  for (const f of files.filter((x) => x === 'project.json' || x.endsWith('/project.json'))) {
    const doc = await readJsonDoc(f);
    if (doc) projectJsons.push(doc);
  }
  coverage.push({
    analysis: 'angular-config',
    status: angularJson ? 'pass' : (await source.exists('angular.json')) ? 'fail' : 'not_applicable',
  });
  coverage.push({
    analysis: 'nx-config',
    status: nxJson ? 'pass' : (await source.exists('nx.json')) ? 'fail' : 'not_applicable',
    detail: nxJson ? `${projectJsons.length} project.json file(s)` : undefined,
  });
  for (const f of ['angular.json', 'nx.json', 'workspace.json']) {
    // Detect JS/TS config variants we deliberately do not evaluate.
    void f;
  }

  // tsconfig files
  const tsconfigs = new Map<string, { data?: Record<string, unknown>; error?: string }>();
  for (const f of files.filter((x) => /(^|\/)tsconfig[^/]*\.json$/.test(x))) {
    const t = await read(f);
    if (t === undefined) {
      tsconfigs.set(f, { error: 'unreadable' });
      continue;
    }
    try {
      const data = parseJsoncSafe(t, limits.maxJsonDepth, f);
      tsconfigs.set(f, isRecord(data) ? { data } : { error: 'not an object' });
    } catch (e) {
      tsconfigs.set(f, { error: toErrorMessage(e) });
      errors.push({ code: 'E_PARSE', message: toErrorMessage(e), path: f });
    }
  }
  const badTs = [...tsconfigs.values()].filter((t) => t.error).length;
  coverage.push({
    analysis: 'tsconfig',
    status: !tsconfigs.size ? 'not_applicable' : badTs ? 'partial' : 'pass',
    detail: `${tsconfigs.size} file(s)`,
  });
  checkAbort(opts.signal);

  // Lockfiles
  const lockfiles: LockfileInfo[] = [];
  for (const lf of LOCKFILES) {
    if (!(await source.exists(lf))) continue;
    const info: LockfileInfo = { path: lf, manager: lf.startsWith('bun') ? 'bun' : 'npm' };
    if (lf === 'bun.lock' || lf === 'bun.lockb') {
      info.error = 'Bun lockfiles are not supported in v1.0';
      lockfiles.push(info);
      continue;
    }
    const t = await read(lf, limits.maxLockfileBytes);
    if (t === undefined) {
      info.error = errors.find((e) => e.path === lf)?.message ?? 'unreadable';
      lockfiles.push(info);
      continue;
    }
    try {
      if (lf === 'pnpm-lock.yaml') {
        info.manager = 'pnpm';
        info.result = parsePnpmLockfile(t, lf, limits.maxGraphNodes);
      } else if (lf === 'yarn.lock') {
        info.manager = isYarnBerryLock(t) ? 'yarn-berry' : 'yarn-classic';
        info.result = parseYarnLockfile(t, lf, limits.maxGraphNodes, manifests, workspaceDirs);
      } else {
        info.manager = 'npm';
        info.result = parseNpmLockfile(t, lf, limits.maxGraphNodes);
      }
    } catch (e) {
      info.error = toErrorMessage(e);
      errors.push({ code: e instanceof NgLaunchError ? e.code : 'E_PARSE', message: info.error, path: lf });
    }
    lockfiles.push(info);
  }
  checkAbort(opts.signal);

  // Package manager
  const declared = rootManifest?.packageManager;
  const declaredName = declared?.split('@')[0];
  const pnp =
    (await source.exists('.pnp.cjs').catch(() => false)) ||
    (await source.exists('.pnp.js').catch(() => false));
  const parsedLocks = lockfiles.filter((l) => l.result);
  let primary: LockfileInfo | undefined;
  if (declaredName) primary = parsedLocks.find((l) => l.manager.startsWith(declaredName));
  primary ??= parsedLocks[0];
  const pmName: PackageManagerInfo['name'] = primary
    ? (primary.manager as PackageManagerInfo['name'])
    : declaredName === 'yarn'
      ? declared && /^yarn@1\./.test(declared)
        ? 'yarn-classic'
        : 'yarn-berry'
      : declaredName === 'npm' || declaredName === 'pnpm'
        ? declaredName
        : 'unknown';
  const packageManager: PackageManagerInfo = { name: pmName, lockfiles: lockfiles.map((l) => l.path), pnp };
  if (declared) packageManager.declared = declared;
  if (primary?.result) packageManager.lockfileFormat = primary.result.graph.format;
  const graph = primary?.result ? new GraphIndex(primary.result.graph) : undefined;
  coverage.push({
    analysis: 'lockfile-graph',
    status: graph ? primary!.result!.graph.status : lockfiles.length ? 'unknown' : 'partial',
    detail: graph
      ? `${primary!.path} (${primary!.result!.graph.format}, ${graph.graph.nodes.length} packages)`
      : lockfiles.length
        ? 'Lockfile present but unsupported or unreadable'
        : 'No lockfile found: resolved versions and dependency paths are unknown',
  });
  coverage.push({
    analysis: 'peer-metadata',
    status: primary?.result?.peerMetadata ?? (lockfiles.length ? 'unknown' : 'skipped'),
    detail:
      primary?.result?.peerMetadata === 'pass'
        ? undefined
        : 'Peer dependency metadata not available from the lockfile format',
  });
  if (pnp) {
    coverage.push({
      analysis: 'installed-packages',
      status: 'partial',
      detail:
        "Yarn Plug'n'Play detected: .pnp.cjs is never evaluated; installed metadata is read from the lockfile only.",
    });
  }

  // Node declarations
  const nodeDecls: { source: string; value: string }[] = [];
  if (rootManifest?.engines.node)
    nodeDecls.push({ source: 'package.json#engines.node', value: rootManifest.engines.node });
  if (rootManifest?.volta.node)
    nodeDecls.push({ source: 'package.json#volta.node', value: rootManifest.volta.node });
  for (const f of ['.nvmrc', '.node-version']) {
    const t = await read(f, 4096);
    const v = t?.split(/\r?\n/)[0]?.trim();
    if (v) nodeDecls.push({ source: f, value: v.replace(/^v/, '') });
  }
  const tv = await read('.tool-versions', 16_384);
  const tvNode = tv?.split(/\r?\n/).find((l) => /^nodejs\s+/.test(l));
  if (tvNode) nodeDecls.push({ source: '.tool-versions', value: tvNode.split(/\s+/)[1]!.replace(/^v/, '') });

  // CI files
  const ciFiles = files.filter((f) => f.startsWith('.github/workflows/') || f === '.gitlab-ci.yml');
  const ciNode: CiNodeVersion[] = [];
  for (const f of ciFiles) {
    const t = await read(f);
    if (t === undefined) continue;
    try {
      const y = parseYamlSafe(t, 64, f);
      ciNode.push(...(f === '.gitlab-ci.yml' ? gitlabNodeVersions(f, y) : githubNodeVersions(f, y)));
    } catch (e) {
      errors.push({ code: 'E_PARSE', message: toErrorMessage(e), path: f });
    }
  }
  coverage.push({
    analysis: 'ci-config',
    status: ciFiles.length ? 'pass' : 'not_applicable',
    detail: `${ciFiles.length} file(s)`,
  });

  // Installed manifests (explicit opt-in)
  const installed = new Map<string, { version: string; path: string }>();
  if (opts.readInstalled) {
    const names = new Set<string>();
    for (const m of manifests)
      for (const n of [...Object.keys(m.dependencies), ...Object.keys(m.devDependencies)])
        if (isKeyPackage(n)) names.add(n);
    for (const n of [...names].sort()) {
      const rel = `node_modules/${n}/package.json`;
      const t = await read(rel, 1024 * 1024);
      if (!t) continue;
      try {
        const m = parseManifest(t, rel);
        if (m.version) installed.set(n, { version: m.version, path: rel });
      } catch {
        // ignored: malformed installed manifest is reported via errors already
      }
    }
    coverage.push({
      analysis: 'installed-packages',
      status: pnp ? 'partial' : installed.size ? 'pass' : 'unknown',
      detail: `${installed.size} installed key package manifest(s) read`,
    });
  } else if (!pnp) {
    coverage.push({
      analysis: 'installed-packages',
      status: 'skipped',
      detail: 'Not requested (use --installed)',
    });
  }

  const projects = collectProjects(angularJson, projectJsons, manifests, workspaceDirs, nxJson);
  const versions = collectVersions(manifests, graph, installed);
  const kind = detectKind(angularJson, nxJson, projectJsons, manifests, rootManifest, pnpmWorkspace, pmName);

  const inputFingerprint = sha256Hex(
    [...hashes.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([p, h]) => `${p}:${h}`)
      .join('\n'),
  ).slice(0, 16);

  const snapshot: WorkspaceSnapshot = {
    schemaVersion: SCHEMA_VERSION,
    kind,
    manifests: manifests.map((m) => m.path),
    configFiles: [
      ...(angularJson ? ['angular.json'] : []),
      ...(nxJson ? ['nx.json'] : []),
      ...projectJsons.map((p) => p.path),
      ...[...tsconfigs.keys()],
      ...ciFiles,
    ].sort(),
    packageManager,
    projects,
    versions,
    nodeDeclarations: nodeDecls,
    coverage: coverage.sort((a, b) => a.analysis.localeCompare(b.analysis)),
    inputFingerprint,
  };

  return {
    source,
    rootManifest,
    manifests,
    workspaceDirs,
    angularJson,
    nxJson,
    projectJsons,
    tsconfigs,
    lockfiles,
    primaryLockfile: primary,
    graph,
    nodeDecls,
    ciNode,
    ciFiles,
    pnp,
    installed,
    installedRequested: !!opts.readInstalled,
    errors: errors.sort(
      (a, b) => (a.path ?? '').localeCompare(b.path ?? '') || a.message.localeCompare(b.message),
    ),
    snapshot,
  };
}

function detectKind(
  angularJson: JsonDoc | undefined,
  nxJson: JsonDoc | undefined,
  projectJsons: JsonDoc[],
  manifests: PackageManifest[],
  root: PackageManifest | undefined,
  pnpmWs: string[],
  pm: string,
): WorkspaceSnapshot['kind'] {
  const kind: WorkspaceSnapshot['kind'] = [];
  if (angularJson) kind.push('angular-cli');
  if (nxJson && projectJsons.length) kind.push('nx-integrated');
  else if (nxJson && manifests.length > 1) kind.push('nx-package-based');
  if (pnpmWs.length) kind.push('pnpm-workspaces');
  else if (root?.workspaces.length) kind.push(pm.startsWith('yarn') ? 'yarn-workspaces' : 'npm-workspaces');
  if (!kind.length) kind.push('plain');
  return kind;
}

function targetsOf(v: unknown, key: 'builder' | 'executor'): ProjectInfo['targets'] {
  if (!isRecord(v)) return [];
  return Object.entries(v)
    .map(([name, t]) => {
      const exec = isRecord(t)
        ? (asString(t[key]) ?? asString(t.builder) ?? asString(t.executor))
        : undefined;
      return exec ? { name, executor: exec } : { name };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

function collectProjects(
  angularJson: JsonDoc | undefined,
  projectJsons: JsonDoc[],
  manifests: PackageManifest[],
  workspaceDirs: Map<string, string>,
  nxJson: JsonDoc | undefined,
): ProjectInfo[] {
  const byName = new Map<string, ProjectInfo>();
  const typeOf = (v: unknown): ProjectInfo['type'] =>
    v === 'application' ? 'application' : v === 'library' ? 'library' : 'unknown';
  const projects = angularJson && isRecord(angularJson.data.projects) ? angularJson.data.projects : {};
  for (const [name, p] of Object.entries(projects)) {
    if (!isRecord(p)) continue;
    const info: ProjectInfo = {
      name,
      root: asString(p.root) ?? '',
      type: typeOf(p.projectType),
      origin: 'angular.json',
      targets: targetsOf(p.architect ?? p.targets, 'builder'),
      dependsOn: [],
      tags: [],
    };
    const sr = asString(p.sourceRoot);
    if (sr) info.sourceRoot = sr;
    byName.set(name, info);
  }
  for (const doc of projectJsons) {
    const dir = doc.path === 'project.json' ? '' : doc.path.slice(0, -'/project.json'.length);
    const name = asString(doc.data.name) ?? (dir.split('/').at(-1) || 'root');
    const info: ProjectInfo = {
      name,
      root: dir,
      type: typeOf(doc.data.projectType),
      origin: 'project.json',
      targets: targetsOf(doc.data.targets, 'executor'),
      dependsOn: Array.isArray(doc.data.implicitDependencies)
        ? doc.data.implicitDependencies.filter(
            (d): d is string => typeof d === 'string' && !d.startsWith('!'),
          )
        : [],
      tags: Array.isArray(doc.data.tags)
        ? doc.data.tags.filter((t): t is string => typeof t === 'string')
        : [],
    };
    const sr = asString(doc.data.sourceRoot);
    if (sr) info.sourceRoot = sr;
    if (!byName.has(name)) byName.set(name, info);
  }
  // Package-based projects (workspace packages without project.json/angular.json entry)
  const dirToProject = new Map([...byName.values()].map((p) => [p.root, p.name]));
  const pkgNameToProject = new Map<string, string>();
  for (const m of manifests) {
    const dir = m.path === 'package.json' ? '' : m.path.slice(0, -'/package.json'.length);
    if (!m.name) continue;
    const existing = dirToProject.get(dir);
    if (existing) {
      pkgNameToProject.set(m.name, existing);
      continue;
    }
    if (dir === '' && (byName.size > 0 || manifests.length > 1)) continue;
    const nxTargets = isRecord(m.nx) && isRecord(m.nx.targets) ? targetsOf(m.nx.targets, 'executor') : [];
    byName.set(m.name, {
      name: m.name,
      root: dir,
      type: 'unknown',
      origin: 'package.json',
      targets: nxTargets,
      dependsOn: [],
      tags: [],
    });
    pkgNameToProject.set(m.name, m.name);
  }
  // Declared workspace dependencies -> project edges
  for (const m of manifests) {
    const dir = m.path === 'package.json' ? '' : m.path.slice(0, -'/package.json'.length);
    const owner = [...byName.values()].find((p) => p.root === dir);
    if (!owner) continue;
    for (const dep of [
      ...Object.keys(m.dependencies),
      ...Object.keys(m.devDependencies),
      ...Object.keys(m.peerDependencies),
    ]) {
      const target = pkgNameToProject.get(dep);
      if (target && target !== owner.name && workspaceDirs.has(dep) && !owner.dependsOn.includes(target))
        owner.dependsOn.push(target);
    }
  }
  void nxJson;
  return [...byName.values()]
    .map((p) => ({ ...p, dependsOn: [...new Set(p.dependsOn)].sort() }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function collectVersions(
  manifests: PackageManifest[],
  graph: GraphIndex | undefined,
  installed: Map<string, { version: string; path: string }>,
): VersionFact[] {
  const facts: VersionFact[] = [];
  const names = new Set<string>();
  for (const m of manifests) {
    for (const field of ['dependencies', 'devDependencies', 'optionalDependencies'] as const) {
      for (const [name, spec] of Object.entries(m[field])) {
        if (!isKeyPackage(name)) continue;
        names.add(name);
        facts.push({ name, kind: 'declared', value: spec, source: m.path });
      }
    }
  }
  if (graph) {
    for (const imp of graph.graph.importers) {
      for (const [name, d] of Object.entries(imp.dependencies)) {
        if (!isKeyPackage(name) || !d.resolved || d.resolved === 'workspace') continue;
        facts.push({
          name,
          kind: 'resolved',
          value: d.resolved,
          source: graph.graph.source,
          importer: imp.path,
        });
      }
    }
    for (const name of [...KEY_PACKAGES, ...names]) {
      for (const v of graph.versionsOf(name)) {
        if (!facts.some((f) => f.kind === 'resolved' && f.name === name && f.value === v)) {
          facts.push({ name, kind: 'resolved', value: v, source: graph.graph.source });
        }
      }
    }
  }
  for (const [name, i] of installed)
    facts.push({ name, kind: 'installed', value: i.version, source: i.path });
  const seen = new Set<string>();
  return facts
    .filter((f) => {
      const k = `${f.name}|${f.kind}|${f.value}|${f.source}|${f.importer ?? ''}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort(
      (a, b) =>
        a.name.localeCompare(b.name) ||
        a.kind.localeCompare(b.kind) ||
        a.source.localeCompare(b.source) ||
        (a.importer ?? '').localeCompare(b.importer ?? '') ||
        a.value.localeCompare(b.value),
    );
}

function githubNodeVersions(path: string, y: unknown): CiNodeVersion[] {
  const out: CiNodeVersion[] = [];
  if (!isRecord(y) || !isRecord(y.jobs)) return out;
  for (const [jobName, job] of Object.entries(y.jobs)) {
    if (!isRecord(job) || !Array.isArray(job.steps)) continue;
    const matrix = isRecord(job.strategy) && isRecord(job.strategy.matrix) ? job.strategy.matrix : {};
    job.steps.forEach((step, i) => {
      if (!isRecord(step) || typeof step.uses !== 'string' || !step.uses.startsWith('actions/setup-node'))
        return;
      const w = isRecord(step.with) ? step.with : {};
      const raw = w['node-version'];
      const pointer = `/jobs/${jobName}/steps/${i}/with/node-version`;
      if (typeof raw === 'number' || typeof raw === 'string') {
        const s = String(raw);
        const m = /^\$\{\{\s*matrix\.([\w-]+)\s*\}\}$/.exec(s);
        if (m) {
          const vals = matrix[m[1]!];
          if (Array.isArray(vals))
            for (const v of vals)
              if (typeof v === 'string' || typeof v === 'number')
                out.push({ path, value: String(v), pointer });
        } else if (!s.includes('${{')) out.push({ path, value: s, pointer });
      }
      const file = w['node-version-file'];
      if (typeof file === 'string')
        out.push({
          path,
          value: `file:${file}`,
          pointer: `/jobs/${jobName}/steps/${i}/with/node-version-file`,
        });
    });
  }
  return out;
}

function gitlabNodeVersions(path: string, y: unknown): CiNodeVersion[] {
  const out: CiNodeVersion[] = [];
  if (!isRecord(y)) return out;
  const visit = (key: string, v: unknown) => {
    const img = isRecord(v)
      ? typeof v.image === 'string'
        ? v.image
        : isRecord(v.image)
          ? asString(v.image.name)
          : undefined
      : undefined;
    const m = img ? /^(?:[\w./-]+\/)?node:([\w.-]+)/.exec(img) : null;
    if (m) out.push({ path, value: m[1]!.split('-')[0]!, pointer: `/${key}/image` });
  };
  visit('', y);
  for (const [k, v] of Object.entries(y)) if (isRecord(v)) visit(k, v);
  return out;
}
