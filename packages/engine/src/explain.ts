import { formatPath, type WorkspaceModel } from '@nglaunch/adapters';
import { type Edition, NgLaunchError, type RuleMeta } from '@nglaunch/core';
import { A001, A002 } from './audit.js';
import { communityRules } from './scan.js';

export interface PackageExplanation {
  package: string;
  declared: { source: string; field: string; spec: string }[];
  instances: {
    id: string;
    version: string;
    dev?: boolean;
    paths: string[];
    totalPaths: number;
    lockfileLocations: string[];
  }[];
  peerRequirements: { requiredBy: string; range: string }[];
  graphSource?: string;
  limitations: string[];
}

/** Why is a package installed? Community: one path per instance; Pro: up to `maxPaths`. */
export function explainPackage(
  model: WorkspaceModel,
  name: string,
  edition: Edition,
  maxPaths?: number,
  maxDepth?: number,
): PackageExplanation {
  if (!/^(@[a-z0-9][\w.-]*\/)?[a-z0-9][\w.-]*$/i.test(name) || name.length > 214) {
    throw new NgLaunchError('E_USAGE', `Invalid package name: ${JSON.stringify(name)}`);
  }
  const limit = maxPaths ?? (edition === 'pro' ? 10 : 1);
  const declared = model.manifests.flatMap((m) =>
    (['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'] as const)
      .filter((f) => m[f][name])
      .map((f) => ({ source: m.path, field: f, spec: m[f][name]! })),
  );
  const idx = model.graph;
  const out: PackageExplanation = {
    package: name,
    declared,
    instances: [],
    peerRequirements: [],
    limitations: [],
  };
  if (!idx) {
    out.limitations.push('No parsed lockfile: only declared specifiers are available.');
    return out;
  }
  out.graphSource = idx.graph.source;
  if (maxDepth !== undefined)
    out.limitations.push(`Dependency paths and counts include at most ${maxDepth} hops from the importer.`);
  for (const n of idx.byName.get(name) ?? []) {
    const all = idx.pathsTo(n.id, Math.max(limit, 50), undefined, maxDepth);
    const inst: PackageExplanation['instances'][number] = {
      id: n.id,
      version: n.version,
      paths: all.slice(0, limit).map(formatPath),
      totalPaths: all.length,
      lockfileLocations: n.paths.slice(0, 20),
    };
    if (n.dev !== undefined) inst.dev = n.dev;
    out.instances.push(inst);
  }
  for (const n of idx.graph.nodes) {
    const r = n.peerDependencies?.[name];
    if (r) out.peerRequirements.push({ requiredBy: n.id, range: r });
  }
  if (edition === 'community' && out.instances.some((i) => i.totalPaths > 1)) {
    out.limitations.push('Community shows one dependency path per instance; NgLaunch Pro shows all paths.');
  }
  if (!out.instances.length) out.limitations.push(`${name} is not present in ${idx.graph.source}.`);
  return out;
}

export function allRuleMeta(extra: RuleMeta[] = []): RuleMeta[] {
  return [...communityRules, A001, A002, ...extra]
    .map(({ id, category, title, defaultSeverity, edition, revision, docs }) => ({
      id,
      category,
      title,
      defaultSeverity,
      edition,
      revision,
      docs,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

export function explainRule(id: string, extra: RuleMeta[] = []): RuleMeta {
  const r = allRuleMeta(extra).find((x) => x.id === id.toUpperCase());
  if (!r)
    throw new NgLaunchError('E_USAGE', `Unknown rule id: ${id}`, {
      hint: 'List rules with `nglaunch rules`.',
    });
  return r;
}
