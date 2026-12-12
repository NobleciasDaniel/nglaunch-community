import { asString, asStringRecord, isRecord, NgLaunchError, parseYamlSafe, sanitize } from '@nglaunch/core';
import { parseSyml } from '@yarnpkg/parsers';
import type { PackageManifest } from '../manifest.js';
import { GraphBuilder, importerId, type LockfileParseResult } from './types.js';

export function isYarnBerryLock(text: string): boolean {
  return /^__metadata:/m.test(text);
}

/** Splits a lock entry key "a@^1, a@~1.2" into descriptors. */
function descriptors(key: string): string[] {
  return key
    .split(',')
    .map((s) => s.trim().replace(/^"|"$/g, ''))
    .filter(Boolean);
}

function descriptorName(d: string): string {
  const at = d.indexOf('@', d.startsWith('@') ? 1 : 0);
  return at === -1 ? d : d.slice(0, at);
}

/**
 * Parses yarn.lock for Yarn Classic (v1) and Yarn Berry (v2+, __metadata). Classic records no peer
 * dependency metadata, so peer analysis is unavailable there. `.pnp.cjs` is never evaluated.
 */
export function parseYarnLockfile(
  text: string,
  source: string,
  maxNodes: number,
  manifests: PackageManifest[],
  workspaceDirs: Map<string, string>,
): LockfileParseResult {
  const berry = isYarnBerryLock(text);
  let raw: unknown;
  if (berry) raw = parseYamlSafe(text, 64, source);
  else {
    try {
      raw = sanitize(parseSyml(text), 64);
    } catch (e) {
      throw new NgLaunchError(
        'E_PARSE',
        `Invalid yarn.lock ${source}: ${(e as Error).message.split('\n')[0]}`,
      );
    }
  }
  if (!isRecord(raw)) throw new NgLaunchError('E_PARSE', `${source} is not a mapping`);
  const meta = isRecord(raw.__metadata) ? raw.__metadata : undefined;
  const g = new GraphBuilder(
    source,
    berry ? `yarn-berry-v${String(meta?.version ?? '?')}` : 'yarn-classic-v1',
    maxNodes,
  );
  if (!berry) g.limit('Yarn Classic lockfiles record no peerDependencies; peer analysis is unavailable.');

  const byDescriptor = new Map<string, string>();
  const workspaceByDescriptor = new Map<string, string>();
  const entries: [string, Record<string, unknown>, string][] = [];
  for (const [key, entry] of Object.entries(raw)) {
    if (key === '__metadata' || !isRecord(entry)) continue;
    const descs = descriptors(key);
    const first = descs[0];
    if (!first) continue;
    const resolution = asString(entry.resolution) ?? '';
    const version = asString(entry.version);
    const name = berry && resolution ? descriptorName(resolution) : descriptorName(first);
    if (berry && /@workspace:/.test(resolution)) {
      const wsPath = resolution.slice(resolution.indexOf('@workspace:') + '@workspace:'.length);
      for (const d of descs) workspaceByDescriptor.set(d, wsPath === '.' ? '' : wsPath);
      continue;
    }
    if (!version) continue;
    const peerMeta = isRecord(entry.peerDependenciesMeta) ? entry.peerDependenciesMeta : {};
    const id = g.addNode({
      name,
      version,
      path: key.length > 200 ? `${key.slice(0, 197)}...` : key,
      peerDependencies: berry ? asStringRecord(entry.peerDependencies) : {},
      peerOptional: Object.entries(peerMeta)
        .filter(([, m]) => isRecord(m) && m.optional === true)
        .map(([n]) => n),
    });
    for (const d of descs) byDescriptor.set(d, id);
    entries.push([key, entry, id]);
  }

  const lookup = (dep: string, range: string): string | undefined => {
    const candidates = berry ? [`${dep}@${range}`, `${dep}@npm:${range}`] : [`${dep}@${range}`];
    for (const c of candidates) {
      const ws = workspaceByDescriptor.get(c);
      if (ws !== undefined) return importerId(ws);
      const id = byDescriptor.get(c);
      if (id) return id;
    }
    if (range.startsWith('workspace:')) {
      const dir = workspaceDirs.get(dep);
      if (dir !== undefined) return importerId(dir);
    }
    if (berry) {
      // patch: protocol keys, e.g. typescript@patch:typescript@npm%3A~5.4.2#...
      for (const [d, id] of byDescriptor)
        if (d.startsWith(`${dep}@patch:${dep}@`) && decodeURIComponent(d).includes(`npm:${range}`)) return id;
    }
    return undefined;
  };

  for (const [, entry, id] of entries) {
    for (const [field, type] of [
      ['dependencies', 'prod'],
      ['optionalDependencies', 'optional'],
    ] as const) {
      for (const [dep, range] of Object.entries(asStringRecord(entry[field]))) {
        const to = lookup(dep, range.replace(/^npm:/, ''));
        if (to) g.addEdge(id, to, range, type);
        else g.limit(`Could not resolve ${dep}@${range} within the lockfile.`);
      }
    }
  }

  // Importers come from manifests (yarn.lock records no importer section in Classic).
  for (const m of manifests) {
    const dir = m.path === 'package.json' ? '' : m.path.replace(/\/package\.json$/, '');
    const dependencies: Record<string, { range: string; resolved?: string }> = {};
    for (const [field, type] of [
      ['dependencies', 'prod'],
      ['devDependencies', 'dev'],
      ['optionalDependencies', 'optional'],
    ] as const) {
      for (const [dep, range] of Object.entries(m[field])) {
        const to = lookup(dep, range);
        const entry: { range: string; resolved?: string } = { range };
        if (to?.startsWith('<importer>')) entry.resolved = 'workspace';
        else if (to) entry.resolved = to.slice(to.lastIndexOf('@') + 1);
        dependencies[dep] = entry;
        if (to) g.addEdge(importerId(dir), to, range, type);
      }
    }
    const imp: (typeof g.importers)[number] = { path: dir === '' ? '.' : dir, dependencies };
    if (m.name) imp.name = m.name;
    g.importers.push(imp);
  }
  return { graph: g.build(), peerMetadata: berry ? 'pass' : 'unknown' };
}
